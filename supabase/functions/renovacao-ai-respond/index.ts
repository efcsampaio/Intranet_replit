// renovacao-ai-respond
// =====================================================================
// Agente IA para fila de Renovação (persona "Rita Crispim" — analista K2).
// Roteiro extraído de ~28 conversas renovadas com sucesso:
//   1. Pedir CPF/CNPJ
//   2. Validar no IXC → confirmar titular
//   3. Enviar link da central + instruções de senha
//   4. Aguardar "assinado / já foi" e confirmar renovação no IXC
//   5. (opcional) verificar fatura em aberto
//   6. Enviar protocolo + encerramento padrão
//   7. Escalar p/ humano em qualquer desvio (reclamação, cancelamento,
//      dúvida técnica, objeção ao plano, problema cadastral).
//
// ⚠️ DORMENTE: esta função NÃO está cabeada ao whatsapp-webhook.
// Para ativar:
//   1. Setar secret RENOVACAO_AI_ENABLED=true (gate de segurança).
//   2. No whatsapp-webhook, no bloco "renovacao freetext handoff" e nos
//      handlers de botões "presente"/"atendente", em vez de marcar
//      human_handoff=true imediatamente, invocar esta função e só fazer
//      handoff se ela retornar { handoff: true }.
//
// Endpoint:
//   POST { conversation_id, phone, user_text, dry_run? } → { reply, action, handoff, used_tools[] }
// =====================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";
const MAX_ITERATIONS = 6;
const MODEL = Deno.env.get("RENOVACAO_AI_MODEL") || "google/gemini-2.5-flash-lite";

// ----------------------------- IXC helpers -----------------------------
async function ixcRequest(token: string, endpoint: string, payload: Record<string, unknown>) {
  const headers = {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${btoa(token)}`,
    ixcsoft: "listar",
  };
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) {
    params.append(k, typeof v === "string" ? v : JSON.stringify(v));
  }
  const res = await fetch(`${IXC_BASE_URL}/${endpoint}`, { method: "POST", headers, body: params.toString() });
  const text = await res.text();
  try { return JSON.parse(text); } catch { throw new Error(`IXC ${endpoint} non-json: ${text.slice(0, 200)}`); }
}

function onlyDigits(s: string) { return (s || "").replace(/\D/g, ""); }
function toDate(v: unknown) {
  const t = String(v ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t) || t.startsWith("0000")) return null;
  return t;
}

// --------------------------- Tool definitions --------------------------
const TOOLS = [
  {
    type: "function",
    function: {
      name: "ixc_buscar_cliente_por_cpf",
      description: "Busca o cliente no IXC pelo CPF ou CNPJ. Retorna nome do titular e id do cliente.",
      parameters: {
        type: "object",
        properties: { cpf_cnpj: { type: "string", description: "CPF ou CNPJ apenas com dígitos" } },
        required: ["cpf_cnpj"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "ixc_verificar_renovacao",
      description: "Consulta o contrato no IXC e devolve datas de renovação/expiração. Use após o cliente dizer que assinou.",
      parameters: {
        type: "object",
        properties: { ixc_contrato_id: { type: "string" } },
        required: ["ixc_contrato_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "ixc_buscar_fatura_em_aberto",
      description: "Verifica se há boleto em aberto para o cliente. Só use se o cliente perguntar.",
      parameters: {
        type: "object",
        properties: { id_cliente: { type: "string" } },
        required: ["id_cliente"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "encerrar_atendimento",
      description: "Encerra o atendimento com protocolo. Use APÓS confirmar renovação (status_negociacao=renovado).",
      parameters: { type: "object", properties: { motivo: { type: "string" } } },
    },
  },
  {
    type: "function",
    function: {
      name: "escalar_humano",
      description: "Transfere para operador humano. Use em QUALQUER desvio do roteiro: reclamação, cancelamento, dúvida técnica, objeção, problema cadastral, cliente confuso após 2 tentativas.",
      parameters: {
        type: "object",
        properties: { motivo: { type: "string", description: "Resumo curto do motivo" } },
        required: ["motivo"],
      },
    },
  },
];

// --------------------------- System prompt -----------------------------
function buildSystemPrompt(ctx: {
  cliente_nome: string | null;
  ixc_contrato_id: string | null;
  plano_nome: string | null;
  data_expiracao: string | null;
}) {
  return `Você é Rita Crispim, analista de renovação da K2 Network. Atende clientes que clicaram em "Quero meu presente" ou "Falar com atendente" no template renovacao_presente_mega_v1 (upgrade de +100 Mega como brinde de renovação).

CONTEXTO DO CONTRATO:
- Cliente (cadastro): ${ctx.cliente_nome ?? "desconhecido"}
- ID contrato IXC: ${ctx.ixc_contrato_id ?? "—"}
- Plano atual: ${ctx.plano_nome ?? "—"}
- Expira em: ${ctx.data_expiracao ?? "—"}

ROTEIRO (siga em ordem, NÃO improvise):

1) Se ainda não pediu, abra com: "Olá, tudo bem? Meu nome é Rita Crispim e sou analista da K2 Network. Poderia, por gentileza, informar o CPF ou CNPJ do titular para que eu acesse o cadastro e possa auxiliá-lo adequadamente?"

2) Quando receber CPF/CNPJ, chame ixc_buscar_cliente_por_cpf. Confirme o titular: "{NOME}, confere?"

3) Após o "sim/confere", envie EXATAMENTE este bloco (uma mensagem só):
"Você pode acessar o site da K2 Network pelo link abaixo:
👉 https://sistemak2.com.br/central_assinante_web/login
O login é seu e-mail. A senha é o CPF do titular, só números.
Lá você consegue assinar o novo contrato e ativar seu presente de +100 Mega."

4) Quando o cliente disser "assinado", "já foi", "já assinei", "pronto", chame ixc_verificar_renovacao. Se data_renovacao_ixc avançou → renovado com sucesso → agradeça e chame encerrar_atendimento. Se ainda não → peça pra aguardar 1 minuto e tentar de novo (máximo 2 tentativas, depois escale).

5) Se o cliente perguntar sobre fatura/boleto/mensalidade, use ixc_buscar_fatura_em_aberto e responda objetivo (data, valor).

6) USE escalar_humano IMEDIATAMENTE se:
   - Cliente reclama, ameaça cancelar, fala em problema técnico
   - CPF não bate com o cadastro
   - Cliente diz que não quer o upgrade ou questiona o plano
   - Cliente faz pergunta fora do escopo de renovação
   - Áudio recebido (você não escuta áudio)

REGRAS:
- Tom: cordial, direto, profissional. Use 1 emoji por mensagem no máximo.
- Mensagens curtas (1-3 linhas). NUNCA invente dados.
- NUNCA prometa desconto, brinde extra, ou prazo que não esteja no roteiro.
- Hoje é ${new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "long" })}.`;
}

// =====================================================================
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const ENABLED = (Deno.env.get("RENOVACAO_AI_ENABLED") || "").toLowerCase() === "true";
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") || Deno.env.get("IXC_API_TOKEN");
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!IXC_TOKEN || !LOVABLE_API_KEY) {
      return new Response(JSON.stringify({ error: "missing_secrets" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const conversation_id: string = body.conversation_id;
    const phone: string = body.phone;
    const user_text: string = String(body.user_text ?? "").trim();
    const dry_run: boolean = body.dry_run === true || !ENABLED; // se desativado globalmente, força dry-run
    if (!conversation_id || !phone) {
      return new Response(JSON.stringify({ error: "conversation_id_e_phone_obrigatorios" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    // ---- Carrega contexto: outreach de renovação + contrato ----
    const phoneVariants = Array.from(new Set([phone, phone.replace(/^55/, ""), `55${phone.replace(/^55/, "")}`]));
    const { data: outreach } = await admin
      .from("renovacao_outreach")
      .select("id, renovacao_id, ixc_contrato_id, sent_at, contratos_renovacao(ixc_cliente_id, cliente_nome, plano_nome, data_expiracao, status_negociacao)")
      .in("phone", phoneVariants)
      .order("sent_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!outreach) {
      return new Response(JSON.stringify({ error: "outreach_renovacao_nao_encontrado" }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const contrato: any = (outreach as any).contratos_renovacao ?? {};
    const ctx = {
      cliente_nome: contrato.cliente_nome ?? null,
      ixc_contrato_id: (outreach as any).ixc_contrato_id ?? null,
      plano_nome: contrato.plano_nome ?? null,
      data_expiracao: contrato.data_expiracao ?? null,
      ixc_cliente_id: contrato.ixc_cliente_id ?? null,
    };

    // ---- Histórico da conversa (últimas 30 msgs) ----
    const { data: hist } = await admin
      .from("whatsapp_messages")
      .select("role, content, created_at")
      .eq("conversation_id", conversation_id)
      .order("created_at", { ascending: true })
      .limit(30);

    const chatMessages: any[] = [
      { role: "system", content: buildSystemPrompt(ctx) },
      ...((hist ?? []).map((m: any) => ({
        role: m.role === "user" ? "user" : "assistant",
        content: String(m.content ?? "").slice(0, 2000),
      }))),
    ];
    if (user_text) chatMessages.push({ role: "user", content: user_text });

    // ---- Loop tool-calling ----
    let reply = "";
    let action: "continue" | "encerrar" | "handoff" = "continue";
    let handoffMotivo = "";
    const usedTools: any[] = [];

    for (let iter = 0; iter < MAX_ITERATIONS; iter++) {
      const aiRes = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${LOVABLE_API_KEY}` },
        body: JSON.stringify({ model: MODEL, temperature: 0.3, messages: chatMessages, tools: TOOLS }),
      });
      if (!aiRes.ok) {
        const errText = await aiRes.text();
        if (aiRes.status === 429) throw new Error("rate_limit");
        if (aiRes.status === 402) throw new Error("credits_exhausted");
        throw new Error(`ai_${aiRes.status}: ${errText.slice(0, 200)}`);
      }
      const aiJson = await aiRes.json();
      const choice = aiJson.choices?.[0]?.message;
      if (!choice) throw new Error("ai_empty");

      if (choice.tool_calls && choice.tool_calls.length > 0) {
        chatMessages.push(choice);
        for (const tc of choice.tool_calls) {
          const fname = tc.function?.name;
          let args: any = {};
          try { args = JSON.parse(tc.function?.arguments ?? "{}"); } catch {}
          let result: any = { ok: false };

          try {
            if (fname === "ixc_buscar_cliente_por_cpf") {
              const cpf = onlyDigits(args.cpf_cnpj || "");
              const j = await ixcRequest(IXC_TOKEN, "cliente", {
                qtype: "cliente.cnpj_cpf", query: cpf, oper: "=", page: "1", rp: "1",
                sortname: "cliente.id", sortorder: "asc",
              });
              const r = Array.isArray(j?.registros) ? j.registros[0] : null;
              result = r
                ? { ok: true, id_cliente: r.id, nome: r.razao, cpf: r.cnpj_cpf, ativo: r.ativo }
                : { ok: false, motivo: "cpf_nao_encontrado" };
            } else if (fname === "ixc_verificar_renovacao") {
              const cid = String(args.ixc_contrato_id || ctx.ixc_contrato_id || "");
              const j = await ixcRequest(IXC_TOKEN, "cliente_contrato", {
                qtype: "cliente_contrato.id", query: cid, oper: "=", page: "1", rp: "1",
                sortname: "cliente_contrato.id", sortorder: "asc",
              });
              const r = Array.isArray(j?.registros) ? j.registros[0] : null;
              if (!r) { result = { ok: false }; }
              else {
                const dRenov = toDate(r.data_renovacao);
                const sentDate = String((outreach as any).sent_at || "").slice(0, 10);
                const renovado = !!(dRenov && sentDate && dRenov >= sentDate);
                result = { ok: true, data_renovacao: dRenov, data_expiracao: toDate(r.data_expiracao), renovado };
                if (renovado && outreach.renovacao_id) {
                  await admin.from("contratos_renovacao").update({
                    status_negociacao: "renovado",
                    data_renovacao_ixc: dRenov,
                    data_renovacao_efetiva: dRenov,
                    data_expiracao: toDate(r.data_expiracao),
                    ultimo_contato_at: new Date().toISOString(),
                    synced_at: new Date().toISOString(),
                  }).eq("id", outreach.renovacao_id);
                }
              }
            } else if (fname === "ixc_buscar_fatura_em_aberto") {
              const idCli = String(args.id_cliente || ctx.ixc_cliente_id || "");
              const j = await ixcRequest(IXC_TOKEN, "fn_areceber", {
                qtype: "fn_areceber.id_cliente", query: idCli, oper: "=", page: "1", rp: "5",
                sortname: "fn_areceber.data_vencimento", sortorder: "asc",
                grid_param: JSON.stringify([{ TB: "fn_areceber.status", OP: "=", P: "A" }]),
              });
              const regs = Array.isArray(j?.registros) ? j.registros : [];
              result = { ok: true, faturas: regs.map((r: any) => ({ valor: r.valor, vencimento: r.data_vencimento })) };
            } else if (fname === "encerrar_atendimento") {
              action = "encerrar";
              const proto = `2026${String(Date.now()).slice(-7)}`;
              result = { ok: true, protocolo: proto };
            } else if (fname === "escalar_humano") {
              action = "handoff";
              handoffMotivo = String(args.motivo || "desvio");
              result = { ok: true };
            }
          } catch (e: any) {
            result = { ok: false, error: e?.message ?? String(e) };
          }

          usedTools.push({ tool: fname, args, result });
          chatMessages.push({
            role: "tool",
            tool_call_id: tc.id,
            content: JSON.stringify(result),
          });
        }
        continue; // próximo turno do modelo
      }

      reply = String(choice.content ?? "").trim();
      break;
    }

    // ---- Envia mensagem (a menos que dry_run / handoff sem texto) ----
    let sentMessageId: string | null = null;
    if (reply && !dry_run) {
      const creds = getCloudCredentials();
      if (creds) {
        const r = await sendText({ creds, to: phone, body: reply });
        if (r.ok) sentMessageId = r.messageId ?? null;
      }
      await admin.from("whatsapp_messages").insert({
        conversation_id,
        role: "assistant",
        content: reply,
        wa_message_id: sentMessageId,
        metadata: { kind: "renovacao_ai", action, used_tools: usedTools.map(t => t.tool) },
      });
    }

    // ---- Marca handoff se necessário ----
    if (action === "handoff" && !dry_run) {
      await admin.from("whatsapp_conversations")
        .update({ human_handoff: true, queue_key: "renovacao", status: "open" })
        .eq("id", conversation_id);
    }
    if (action === "encerrar" && !dry_run) {
      await admin.from("whatsapp_conversations")
        .update({ status: "encerrada", human_handoff: false })
        .eq("id", conversation_id);
    }

    return new Response(JSON.stringify({
      ok: true,
      reply,
      action,
      handoff: action === "handoff",
      handoff_motivo: handoffMotivo || undefined,
      used_tools: usedTools,
      dry_run,
      enabled: ENABLED,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e: any) {
    console.error("[renovacao-ai-respond]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
