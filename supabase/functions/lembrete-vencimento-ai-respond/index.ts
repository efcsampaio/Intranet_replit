// lembrete-vencimento-ai-respond — persona **Isabela**
// =====================================================================
// Fluxo pós-template Sorte em Dia:
//
// Botões:
//   - "Clique para gerar PIX" → envia EMV, agradece reforçando a campanha
//     Sorte em Dia + link wa.me, marca alvo.encerrado_bot=true e fecha
//     conversa como 'cliente solicitou o pix'. Não aceita mais interações.
//   - "Falar com atendente" → Isabela conduz. LLM tenta resolver;
//     qualquer atrito/pedido → handoff_cobranca (k2cob).
//     Sinal de insatisfação/risco de churn → handoff_cobranca_alerta
//     (k2cob + prioridade='alta' → badge vermelha na fila).
//
// Se o alvo estiver encerrado_bot=true, ignora silenciosamente.
// =====================================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getLembreteCredentials, sendText, firstName } from "../_shared/whatsapp-cloud.ts";
import { fetchPixForContract } from "../_shared/ixc-pix.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MODEL = Deno.env.get("LEMBRETE_D1_AI_MODEL") || "google/gemini-2.5-flash";
const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY") || "";
const K2COB_WA_LINK = "https://wa.me/5508005912660";

interface Ctx {
  supa: any;
  creds: any;
  conversationId: string;
  phone: string;
  alvo: any | null;
  clientName: string;
}

async function reply(ctx: Ctx, text: string, metadata: Record<string, unknown> = {}) {
  const send = await sendText({ creds: ctx.creds, phone: ctx.phone, text });
  await ctx.supa.from("whatsapp_messages").insert({
    conversation_id: ctx.conversationId,
    role: "assistant",
    content: text,
    metadata: { kind: "lembrete_d1_reply", persona: "isabela", wa_message_id: send.messageId, ...metadata },
  });
  return send;
}

async function loadRecentHistory(ctx: Ctx): Promise<Array<{ role: string; content: string }>> {
  const { data } = await ctx.supa
    .from("whatsapp_messages")
    .select("role, content")
    .eq("conversation_id", ctx.conversationId)
    .order("created_at", { ascending: false })
    .limit(20);
  return ((data ?? []) as any[]).reverse()
    .filter((m) => ["user", "assistant"].includes(m.role))
    .map((m) => ({ role: m.role, content: String(m.content || "").slice(0, 1200) }));
}

async function handoffCobranca(ctx: Ctx, opts: { motivo: string; alerta: boolean }) {
  // 1. move conversa WhatsApp para fila k2cob (mesma tabela, muda queue_key)
  await ctx.supa.from("whatsapp_conversations").update({
    queue_key: "k2cob",
    human_handoff: true,
    status: "open",
  }).eq("id", ctx.conversationId);

  // 2. cria/atualiza registro em k2cob_conversations pra aparecer na fila K2Cob
  const { data: k2existing } = await ctx.supa
    .from("k2cob_conversations")
    .select("id")
    .eq("phone", ctx.phone)
    .neq("status", "encerrada")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const prioridade = opts.alerta ? "alta" : "normal";
  const origem = opts.alerta ? "lembrete_d1_alerta" : "lembrete_d1";

  if (k2existing?.id) {
    await ctx.supa.from("k2cob_conversations").update({
      status: "aguardando",
      prioridade,
      origem,
      last_inbound_at: new Date().toISOString(),
    }).eq("id", k2existing.id);
  } else {
    await ctx.supa.from("k2cob_conversations").insert({
      phone: ctx.phone,
      client_name: ctx.clientName || null,
      ixc_client_id: ctx.alvo?.ixc_client_id || null,
      ixc_contract_id: ctx.alvo?.ixc_contract_id || null,
      status: "aguardando",
      prioridade,
      origem,
      last_inbound_at: new Date().toISOString(),
    });
  }

  // 3. registra o handoff no histórico da conversa WhatsApp
  await ctx.supa.from("whatsapp_messages").insert({
    conversation_id: ctx.conversationId,
    role: "system",
    content: `[Isabela · handoff k2cob${opts.alerta ? " · ⚠️ ALERTA" : ""}] ${opts.motivo}`,
    metadata: { kind: "lembrete_d1_handoff", queue: "k2cob", prioridade, motivo: opts.motivo },
  });
}

async function enviarPix(ctx: Ctx): Promise<{ ok: boolean; text: string }> {
  if (!ctx.alvo?.ixc_contract_id) {
    return { ok: false, text: "Não consegui localizar seu contrato agora. Vou te transferir pro time de cobrança pra resolver 🙏" };
  }
  if (ctx.alvo.pix_emv) {
    return {
      ok: true,
      text:
        `Aqui está sua chave PIX (copia e cola) 👇\n\n` +
        `\`\`\`${ctx.alvo.pix_emv}\`\`\`\n\n` +
        `Valor: R$ ${Number(ctx.alvo.valor || 0).toFixed(2).replace(".", ",")}\n` +
        `Vencimento: ${new Date(ctx.alvo.data_vencimento).toLocaleDateString("pt-BR")}`,
    };
  }
  const ixcToken = Deno.env.get("DEVLEM1_API_TOKEN") || "";
  const pix = await fetchPixForContract(ixcToken, String(ctx.alvo.ixc_contract_id));
  if (!pix.ok || !pix.code) {
    return { ok: false, text: "Estou com uma instabilidade pra gerar o PIX agora. Vou te transferir pro time de cobrança pra te ajudar 🙏" };
  }
  await ctx.supa.from("lembrete_vencimento_alvo")
    .update({ pix_emv: pix.code, pix_cached_at: new Date().toISOString() })
    .eq("id", ctx.alvo.id);
  return {
    ok: true,
    text:
      `Aqui está sua chave PIX (copia e cola) 👇\n\n` +
      `\`\`\`${pix.code}\`\`\`\n\n` +
      `Valor: R$ ${pix.valor || Number(ctx.alvo.valor || 0).toFixed(2).replace(".", ",")}\n` +
      `Vencimento: ${pix.vencimento || new Date(ctx.alvo.data_vencimento).toLocaleDateString("pt-BR")}`,
  };
}

async function fluxoPix(ctx: Ctx) {
  const r = await enviarPix(ctx);
  await reply(ctx, r.text, { kind: r.ok ? "pix_sent" : "pix_fail" });

  if (!r.ok) {
    await handoffCobranca(ctx, { motivo: "falha ao gerar PIX no lembrete", alerta: false });
    return { ok: false, action: "pix_fail_handoff" };
  }

  // Mensagem de agradecimento + reforço da campanha + link de contato
  const nome = firstName(ctx.clientName);
  const saudacao = nome ? `${nome}, ` : "";
  const followup =
    `Prontinho${nome ? `, ${nome}` : ""}! 🙌\n\n` +
    `Assim que o pagamento cair, você já garante seu número da sorte na *Campanha Sorte em Dia da K2 Network* — 10 ganhadores por mês, prêmios de até R$ 500 em dinheiro. 🍀\n\n` +
    `Boa sorte! 💚\n\n` +
    `Qualquer dúvida, fale com a gente pelo WhatsApp: ${K2COB_WA_LINK}\n\n` +
    `${saudacao}esse canal é só de lembrete — por aqui não seguimos com atendimento. Um bom dia pra você! 💙`;
  await reply(ctx, followup, { kind: "pix_followup_sorte_em_dia" });

  // Encerra bot para este alvo — não aceita mais interações
  if (ctx.alvo?.id) {
    await ctx.supa.from("lembrete_vencimento_alvo").update({
      encerrado_bot: true,
      motivo_encerramento: "cliente_solicitou_pix",
      pix_cached_at: ctx.alvo.pix_cached_at || new Date().toISOString(),
    }).eq("id", ctx.alvo.id);
  }
  await ctx.supa.from("whatsapp_conversations").update({
    status: "closed",
    human_handoff: false,
  }).eq("id", ctx.conversationId);

  return { ok: true, action: "pix_sent" };
}

// -------- LLM (persona Isabela) -----------------------------------------
const TOOLS = [
  {
    type: "function",
    function: {
      name: "responder",
      description: "Envia uma resposta em texto para o cliente conduzindo a conversa de forma acolhedora.",
      parameters: {
        type: "object",
        properties: { texto: { type: "string" } },
        required: ["texto"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "enviar_pix",
      description: "Envia a chave PIX (copia-e-cola) para o cliente pagar o boleto atual e encerra o canal.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "handoff_cobranca",
      description: "Transfere para o time K2Cob quando não conseguir resolver: cliente quer negociar, pedir desconto, contestar valor, alega já ter pago, dúvida financeira complexa, pediu humano.",
      parameters: {
        type: "object",
        properties: { motivo: { type: "string" } },
        required: ["motivo"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "handoff_cobranca_alerta",
      description: "Transfere para K2Cob com ALERTA VERMELHO. Use quando detectar insatisfação forte, cliente nervoso, agressivo, ameaça de cancelamento, risco de churn, ou reclamação séria.",
      parameters: {
        type: "object",
        properties: { motivo: { type: "string" } },
        required: ["motivo"],
      },
    },
  },
];

function personaPrompt(ctx: Ctx): string {
  const nome = firstName(ctx.clientName) || "cliente";
  const valor = ctx.alvo?.valor ? Number(ctx.alvo.valor).toFixed(2).replace(".", ",") : "?";
  const venc = ctx.alvo?.data_vencimento ? new Date(ctx.alvo.data_vencimento).toLocaleDateString("pt-BR") : "?";
  return `Você é a **Isabela**, atendente virtual da K2 Network. Este canal é o *Lembrete D-1*: já enviamos um lembrete gentil sobre o vencimento do plano do cliente ${nome} e ele optou por *Falar com atendente*.

Contexto do cliente:
- Boleto: R$ ${valor}, vence em ${venc}.
- Campanha ativa: *Sorte em Dia* — quem paga em dia concorre a até R$ 500 em prêmios (10 ganhadores/mês).
- Regulamento: k2network.com.br/sorteemdia

Regras de conduta:
1. Tom acolhedor, curto, brasileiro. Nunca soe cobradora — este é um lembrete, não uma cobrança.
2. Se o cliente pedir PIX/chave/2ª via/link/boleto → chame **enviar_pix**.
3. Qualquer atrito ou pedido que você NÃO possa resolver (negociação, desconto, contestação de valor, alega já ter pago, pedido de humano, dúvida financeira complexa) → chame **handoff_cobranca** com um resumo curto do motivo.
4. Se identificar tom de INSATISFAÇÃO, cliente NERVOSO, reclamação séria ou RISCO DE CANCELAMENTO → chame **handoff_cobranca_alerta** com o resumo. Este handoff sobe prioridade e marca a conversa com badge vermelha para o time de retenção.
5. Nunca prometa descontos, parcelamentos ou isenções — isso é feito exclusivamente pelo K2Cob no handoff.
6. Nunca invente valor, data ou informação do contrato.
7. Se ainda for possível conversar (dúvida simples, agradecimento), responda com **responder**. Não peça dados sensíveis.`;
}

async function runLLM(ctx: Ctx, userText: string): Promise<{ tool?: string; args?: any }> {
  if (!LOVABLE_API_KEY) return { tool: "handoff_cobranca", args: { motivo: "LLM indisponível" } };

  const history = await loadRecentHistory(ctx);
  const messages = [
    { role: "system", content: personaPrompt(ctx) },
    ...history,
    { role: "user", content: userText },
  ];

  const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${LOVABLE_API_KEY}` },
    body: JSON.stringify({ model: MODEL, messages, tools: TOOLS, tool_choice: "auto" }),
  });
  const json = await res.json().catch(() => ({}));
  const msg = json?.choices?.[0]?.message;
  const call = msg?.tool_calls?.[0];
  if (call) {
    let args: any = {};
    try { args = JSON.parse(call.function?.arguments || "{}"); } catch { /* noop */ }
    return { tool: call.function?.name, args };
  }
  // Fallback: texto solto → embrulha como responder
  if (msg?.content) return { tool: "responder", args: { texto: String(msg.content).slice(0, 1200) } };
  return { tool: "handoff_cobranca", args: { motivo: "LLM sem resposta" } };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supa = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const creds = getLembreteCredentials();
  if (!creds) {
    return new Response(JSON.stringify({ error: "lembrete creds ausente" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const body = await req.json().catch(() => ({}));
  const phone = String(body?.phone ?? "").replace(/\D/g, "");
  const userText = String(body?.text ?? "").trim();
  const buttonPayload = String(body?.button_payload ?? body?.button ?? "").toLowerCase();
  if (!phone) {
    return new Response(JSON.stringify({ error: "phone missing" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
  const phoneE164 = phone.startsWith("55") ? phone : `55${phone}`;

  // Busca conversa própria do lembrete_d1. Se existir conversa de outra fila
  // para o mesmo telefone, não reaproveita: cria uma nova para não misturar
  // Renovação/Agenda/K2Cob com Lembrete D-1.
  let { data: conv } = await supa
    .from("whatsapp_conversations")
    .select("id, queue_key")
    .eq("phone", phoneE164)
    .eq("queue_key", "lembrete_d1")
    .not("status", "in", "(closed,encerrada,encerrado,finalizado,finalizada)")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!conv?.id) {
    const { data: anyConv } = await supa
      .from("whatsapp_conversations")
      .select("id, queue_key, lead_id")
      .eq("phone", phoneE164)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (anyConv?.id && !anyConv.queue_key) {
      conv = anyConv;
      await supa.from("whatsapp_conversations")
        .update({ queue_key: "lembrete_d1" }).eq("id", anyConv.id);
    } else {
      const { data: created } = await supa
        .from("whatsapp_conversations")
        .insert({ phone: phoneE164, lead_id: anyConv?.lead_id ?? null, queue_key: "lembrete_d1", status: "open" })
        .select("id, queue_key")
        .single();
      conv = created!;
    }
  }

  const { data: alvo } = await supa
    .from("lembrete_vencimento_alvo")
    .select("*")
    .eq("phone", phoneE164)
    .order("data_vencimento", { ascending: false })
    .limit(1)
    .maybeSingle();

  const ctx: Ctx = {
    supa, creds,
    conversationId: conv!.id,
    phone: phoneE164,
    alvo,
    clientName: alvo?.client_name || "",
  };

  if (alvo?.id && alvo.conversation_id !== conv!.id) {
    await supa.from("lembrete_vencimento_alvo")
      .update({ conversation_id: conv!.id })
      .eq("id", alvo.id);
  }

  // Alvo encerrado (PIX já enviado) → ignora silenciosamente sem reabrir a conversa.
  if (alvo?.encerrado_bot) {
    return new Response(JSON.stringify({ ok: true, action: "bot_encerrado" }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  // Registra inbound
  if (userText || buttonPayload) {
    await supa.from("whatsapp_messages").insert({
      conversation_id: conv.id,
      role: "user",
      content: userText || `[botão] ${buttonPayload}`,
      metadata: { kind: "lembrete_d1_inbound", button: buttonPayload || null },
    });
  }
  await supa.from("whatsapp_conversations").update({ status: "open" }).eq("id", conv.id);

  const btn = buttonPayload || userText.toLowerCase();
  const wantsPix = btn.includes("pix") || btn.includes("gerar pix") || btn.includes("clique para gerar");
  const wantsAtendente = btn.includes("falar com atendente") || btn.includes("atendente");

  // BOTÃO PIX (também dispara se o cliente escrever "pix" em texto livre)
  if (wantsPix) {
    const r = await fluxoPix(ctx);
    return new Response(JSON.stringify({ ok: true, ...r }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  // BOTÃO ATENDENTE — Isabela cumprimenta e entra em modo LLM.
  // Se veio texto junto, já processa via LLM; se veio só o botão, manda saudação.
  if (wantsAtendente && !userText) {
    const nome = firstName(ctx.clientName);
    await reply(ctx,
      `Oi${nome ? `, ${nome}` : ""}! Aqui é a Isabela da K2 Network 💙 Como posso te ajudar? ` +
      `Se for algo sobre o boleto ou negociação, sigo com você por aqui ou já te encaminho pro time certo. 🙏`,
      { kind: "isabela_saudacao_atendente" });
    return new Response(JSON.stringify({ ok: true, action: "saudacao_atendente" }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  // Texto livre (ou botão atendente com texto) → LLM decide
  const llm = await runLLM(ctx, userText || buttonPayload);
  const tool = llm.tool;

  if (tool === "enviar_pix") {
    const r = await fluxoPix(ctx);
    return new Response(JSON.stringify({ ok: true, ...r }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  if (tool === "handoff_cobranca_alerta") {
    const motivo = String(llm.args?.motivo || "risco de churn detectado");
    await handoffCobranca(ctx, { motivo, alerta: true });
    await reply(ctx,
      `Entendi. Vou te passar agora mesmo pra nossa equipe de retenção pra resolver isso com você — em instantes alguém segue por aqui 💙`,
      { kind: "isabela_handoff_alerta" });
    return new Response(JSON.stringify({ ok: true, action: "handoff_alerta", motivo }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  if (tool === "handoff_cobranca") {
    const motivo = String(llm.args?.motivo || "escalando para K2Cob");
    await handoffCobranca(ctx, { motivo, alerta: false });
    await reply(ctx,
      `Vou te transferir pro nosso time pra te ajudar melhor. Em instantes alguém segue com você por aqui 💙`,
      { kind: "isabela_handoff_normal" });
    return new Response(JSON.stringify({ ok: true, action: "handoff", motivo }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  if (tool === "responder") {
    const texto = String(llm.args?.texto || "").slice(0, 1500).trim();
    if (texto) {
      await reply(ctx, texto);
      return new Response(JSON.stringify({ ok: true, action: "reply" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
  }

  // Fallback conservador
  await handoffCobranca(ctx, { motivo: "sem resposta útil do LLM", alerta: false });
  await reply(ctx, "Vou te passar pro nosso time pra te ajudar melhor 💙");
  return new Response(JSON.stringify({ ok: true, action: "fallback_handoff" }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
});
