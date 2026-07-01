// lembrete-vencimento-ai-respond — persona **Sofia**
// =====================================================================
// Responde interações do cliente no fluxo Lembrete D-1.
// - Botão "Receber PIX" → envia EMV imediato (sem passar pela LLM).
// - Botão "Não reconheço" → handoff cobrança (fila k2cob).
// - Botão "Falar com atendente" → handoff cobrança (default).
// - Texto livre → LLM decide (envia PIX, handoff cobrança/suporte, encerra).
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
    metadata: { kind: "lembrete_d1_reply", wa_message_id: send.messageId, ...metadata },
  });
  return send;
}

async function moveToQueue(ctx: Ctx, queueKey: string, note: string) {
  await ctx.supa.from("whatsapp_conversations").update({
    queue_key: queueKey,
    human_handoff: true,
    status: "open",
  }).eq("id", ctx.conversationId);
  await ctx.supa.from("whatsapp_messages").insert({
    conversation_id: ctx.conversationId,
    role: "system",
    content: `[Sofia] handoff → ${queueKey}: ${note}`,
    metadata: { kind: "lembrete_d1_handoff", queue: queueKey },
  });
}

async function enviarPix(ctx: Ctx): Promise<{ ok: boolean; text: string }> {
  if (!ctx.alvo?.ixc_contract_id) {
    return { ok: false, text: "Não consegui localizar seu contrato agora. Vou te transferir pro time de cobrança pra resolver 🙏" };
  }
  // Se já cacheado, usa direto
  if (ctx.alvo.pix_emv) {
    return {
      ok: true,
      text:
        `Aqui está sua chave PIX (copia e cola) 👇\n\n` +
        `\`\`\`${ctx.alvo.pix_emv}\`\`\`\n\n` +
        `Valor: R$ ${Number(ctx.alvo.valor || 0).toFixed(2).replace(".", ",")}\n` +
        `Vencimento: ${new Date(ctx.alvo.data_vencimento).toLocaleDateString("pt-BR")}\n\n` +
        `Assim que o pagamento cair, o sistema atualiza automaticamente. Qualquer dúvida é só me chamar 💚`,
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
      `Vencimento: ${pix.vencimento || new Date(ctx.alvo.data_vencimento).toLocaleDateString("pt-BR")}\n\n` +
      `Pagando hoje sua conexão segue ativa sem interrupção 💚`,
  };
}

// Tools JSON schema para LLM
const TOOLS = [
  {
    type: "function",
    function: {
      name: "enviar_pix",
      description: "Envia a chave PIX (copia-e-cola) para o cliente pagar o boleto atual.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "handoff_cobranca",
      description: "Transfere para o time de cobrança (K2Cob). Use quando o cliente questiona valor, alega já ter pago, quer negociar ou pediu explicitamente falar com humano.",
      parameters: { type: "object", properties: { motivo: { type: "string" } }, required: ["motivo"] },
    },
  },
  {
    type: "function",
    function: {
      name: "handoff_suporte",
      description: "Transfere para o time Suporte HD1. Use APENAS quando for problema técnico (internet caiu, lenta, sem sinal, roteador).",
      parameters: { type: "object", properties: { motivo: { type: "string" } }, required: ["motivo"] },
    },
  },
  {
    type: "function",
    function: {
      name: "encerrar",
      description: "Encerra a conversa após confirmação/agradecimento do cliente.",
      parameters: { type: "object", properties: {} },
    },
  },
];

function personaPrompt(ctx: Ctx): string {
  const nome = firstName(ctx.clientName) || "cliente";
  const valor = ctx.alvo?.valor ? Number(ctx.alvo.valor).toFixed(2).replace(".", ",") : "?";
  const venc = ctx.alvo?.data_vencimento ? new Date(ctx.alvo.data_vencimento).toLocaleDateString("pt-BR") : "?";
  return `Você é a **Sofia**, atendente virtual da K2 Network. Está fazendo um lembrete gentil do vencimento do plano de internet do cliente ${nome}.

Contexto do cliente:
- Boleto: R$ ${valor}, vence em ${venc}
- Objetivo: ajudar o cliente a pagar sem atrito. Enviar PIX quando pedirem.

Regras:
1. Tom acolhedor, curto, brasileiro. Nunca cobre; lembre.
2. Se o cliente pedir PIX/chave/2ª via/link/boleto → chame "enviar_pix".
3. Se o cliente alegar já ter pago, questionar valor, pedir desconto, negociar ou pedir humano → "handoff_cobranca".
4. Se for problema técnico (internet caiu, sem sinal, lenta, roteador) → "handoff_suporte".
5. Se o cliente agradecer ou disser que vai pagar depois sem mais dúvidas → "encerrar".
6. Nunca prometa descontos ou parcelamento — quem faz isso é o time de cobrança.
7. Nunca invente valor ou data.`;
}

async function runLLM(ctx: Ctx, userText: string): Promise<{ text?: string; tool?: string; args?: any }> {
  if (!LOVABLE_API_KEY) return { tool: "handoff_cobranca", args: { motivo: "LLM indisponível" } };

  // Carrega histórico curto
  const { data: hist } = await ctx.supa
    .from("whatsapp_messages")
    .select("role, content")
    .eq("conversation_id", ctx.conversationId)
    .order("created_at", { ascending: false })
    .limit(10);
  const history = ((hist ?? []) as any[]).reverse()
    .filter((m) => ["user", "assistant"].includes(m.role))
    .map((m) => ({ role: m.role, content: String(m.content || "").slice(0, 1000) }));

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
  const json = await res.json();
  const msg = json?.choices?.[0]?.message;
  const call = msg?.tool_calls?.[0];
  if (call) {
    let args: any = {};
    try { args = JSON.parse(call.function?.arguments || "{}"); } catch { /* noop */ }
    return { tool: call.function?.name, args };
  }
  return { text: String(msg?.content ?? "").slice(0, 1500) };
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

  // Localiza conversa lembrete_d1
  const { data: conv } = await supa
    .from("whatsapp_conversations")
    .select("id, contact_name")
    .eq("phone", phoneE164)
    .eq("queue_key", "lembrete_d1")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!conv?.id) {
    return new Response(JSON.stringify({ error: "no lembrete_d1 conversation" }),
      { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  // Alvo mais recente
  const { data: alvo } = await supa
    .from("lembrete_vencimento_alvo")
    .select("*")
    .eq("phone", phoneE164)
    .order("data_vencimento", { ascending: false })
    .limit(1)
    .maybeSingle();

  const ctx: Ctx = {
    supa, creds,
    conversationId: conv.id,
    phone: phoneE164,
    alvo,
    clientName: alvo?.client_name || conv.contact_name || "",
  };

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

  // Botões
  const btn = buttonPayload || userText.toLowerCase();
  if (btn.includes("pix") || btn.includes("receber pix")) {
    const r = await enviarPix(ctx);
    await reply(ctx, r.text, { kind: r.ok ? "pix_sent" : "pix_fail" });
    if (!r.ok) await moveToQueue(ctx, "k2cob", "falha ao gerar PIX");
    return new Response(JSON.stringify({ ok: true, action: "pix" }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
  if (btn.includes("não reconheço") || btn.includes("nao reconheco") || btn.includes("não reconheco")) {
    await moveToQueue(ctx, "k2cob", "cliente não reconhece cobrança");
    await reply(ctx, "Entendi! Vou passar seu caso pro time de cobrança verificar direitinho. Em instantes alguém te atende por aqui 💚");
    return new Response(JSON.stringify({ ok: true, action: "handoff_cobranca" }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
  if (btn.includes("falar com atendente") || btn.includes("atendente")) {
    await moveToQueue(ctx, "k2cob", "cliente pediu atendente");
    await reply(ctx, "Claro! Já estou te transferindo pro nosso time. Em instantes alguém segue com você por aqui 💚");
    return new Response(JSON.stringify({ ok: true, action: "handoff_cobranca" }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  // Texto livre → LLM
  const llm = await runLLM(ctx, userText || buttonPayload);
  if (llm.tool === "enviar_pix") {
    const r = await enviarPix(ctx);
    await reply(ctx, r.text, { kind: r.ok ? "pix_sent" : "pix_fail" });
    if (!r.ok) await moveToQueue(ctx, "k2cob", "falha ao gerar PIX");
  } else if (llm.tool === "handoff_cobranca") {
    await moveToQueue(ctx, "k2cob", llm.args?.motivo || "sofia decidiu escalar cobrança");
    await reply(ctx, "Vou te transferir pro time de cobrança pra te ajudar melhor. Em instantes alguém segue por aqui 💚");
  } else if (llm.tool === "handoff_suporte") {
    await moveToQueue(ctx, "suporte_hd1", llm.args?.motivo || "problema técnico");
    await reply(ctx, "Isso parece coisa pro time de suporte técnico. Já estou te transferindo, um momento por favor 🔧");
  } else if (llm.tool === "encerrar") {
    await reply(ctx, "Obrigada! Se precisar de qualquer coisa é só me chamar 💚");
    await supa.from("whatsapp_conversations").update({ status: "closed" }).eq("id", conv.id);
  } else if (llm.text) {
    await reply(ctx, llm.text);
  } else {
    await moveToQueue(ctx, "k2cob", "sem resposta útil do LLM");
    await reply(ctx, "Vou te transferir pro nosso time pra te ajudar melhor 💚");
  }

  return new Response(JSON.stringify({ ok: true, tool: llm.tool }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
});
