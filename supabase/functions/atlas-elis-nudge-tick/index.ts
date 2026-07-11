// atlas-elis-nudge-tick — cron a cada 5min.
// Reativação intra-conversa quando o lead abriu, respondeu e sumiu no meio da qualificação Elis.
//
// Fluxo por conversa:
//  1. Elegibilidade: status=open, sem handoff humano, não fechada por silêncio,
//     opp vinculada em EM_QUALIFICACAO_ELIS, dentro do horário comercial,
//     phone não está na blacklist, elis_nudge_count=0.
//  2. Elis padrão: última msg assistente há 10-25min. Piloto Kommo: pediu planos e ficou 10min+ sem responder.
//  3. Se já cutucou (elis_nudge_sent_at) e cliente não respondeu em +50min (~60min desde a última msg da Elis)
//     → marca conversa como encerrada por silêncio, reposiciona opp em D+3 e reseta o campaign_lead.
//
// Não roda fora do horário comercial (usa business-hours-followup pra retomada em D+1).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getLembreteCredentials, getCloudCredentials, sendText, sanitizePhone } from "../_shared/whatsapp-cloud.ts";
import { loadBlacklist } from "../_shared/blacklist.ts";
import { isWithinBusinessHours } from "../_shared/business-hours.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const NUDGE_MIN_AGE_MIN = 10;   // só cutuca depois de 10min de silêncio
const NUDGE_MAX_AGE_MIN = 25;   // ignora conversas velhas demais (>25min sem cutucar) — provavelmente ficaram assim por handoff/erro
const ATLAS_PILOT_NUDGE_MAX_HOURS = 23; // Piloto Kommo precisa recuperar o que passou da janela curta, dentro da janela Meta.
const CLOSE_AFTER_NUDGE_MIN = 50; // 50min após o nudge sem resposta → encerra silêncio (=~60min total)
const REPOSITION_DAYS = 3;

const USER_PLAN_REQUEST_RE = /\b(quero\s+ver\s+os\s+planos|ver\s+planos|manda(?:r)?\s+(?:os\s+)?planos|me\s+manda.*planos|planos|valor(?:es)?|pre[cç]o(?:s)?|mensalidade|tabela|folder)\b/i;
const ASSISTANT_SENT_PLANS_RE = /\b(planos\s+atualizados|nossos\s+planos\s+atuais|te\s+mandei\s+nossos\s+planos|d[aá]\s+uma\s+olhada\s+nos\s+nossos\s+planos|folder\s+oficial)\b/i;
const NEGATIVE_REPLY_RE = /\b(agora n[aã]o|n[aã]o quero|sem interesse|pare|cancelar|sair|obrigad[ao],?\s*n[aã]o)\b/i;

function isAtlasPilotPlansContext(history: Array<{ role: string; content: string }>) {
  const rows = history.map((m) => ({ ...m, content: String(m.content ?? "") }));
  const last = rows[rows.length - 1];
  if (!last || last.role !== "assistant") return false;
  if (rows.some((m) => m.role === "user" && NEGATIVE_REPLY_RE.test(m.content))) return false;
  const userAskedForPlans = rows.some((m) => m.role === "user" && USER_PLAN_REQUEST_RE.test(m.content));
  const assistantSentPlans = rows.some((m) => m.role === "assistant" && ASSISTANT_SENT_PLANS_RE.test(m.content));
  return userAskedForPlans || assistantSentPlans;
}

function buildAtlasPilotPlansNudge(clientName: string | null) {
  const prefix = clientName ? `${clientName}, ` : "";
  return `${prefix}conseguiu escolher algum plano que faça sentido pra sua casa? Se quiser, eu te ajudo a escolher pelo seu uso. 😊`;
}

async function generateNudge(
  apiKey: string,
  history: Array<{ role: string; content: string }>,
  clientName: string | null,
): Promise<string | null> {
  const sys = `Você é a Elis, consultora de internet da K2 Network, atendendo por WhatsApp.
O cliente PAROU de responder no meio da conversa. Sua tarefa: enviar UMA ÚNICA mensagem curta (máx 240 caracteres) para reengajar SEM parecer insistente.

REGRAS DURAS:
- NUNCA use "Você ainda está aí?", "Oi?", "Alô?", "Sumiu?" — são fórmulas ruins.
- Faça UMA pergunta objetiva que faça o cliente responder rápido (velocidade atual, quantas pessoas usam, orçamento, se prefere agendar visita, etc.), OU ofereça algo concreto (proposta de plano, agendamento).
- Baseie-se no CONTEXTO real da conversa acima. Se já falaram de cobertura/endereço, avance pro próximo passo (plano, agendamento).
- Tom leve, humano, um emoji no máximo. Português brasileiro.
- Chame pelo primeiro nome se souber. NUNCA mencione "sistema", "bot" ou "cutucar".
- Responda APENAS o texto da mensagem, sem aspas, sem markdown.`;

  const contextLines = history.slice(-10).map((m) => {
    const who = m.role === "assistant" ? "Elis" : "Cliente";
    return `${who}: ${String(m.content ?? "").slice(0, 300)}`;
  }).join("\n");

  const user = `Nome do cliente: ${clientName ?? "desconhecido"}
Últimas mensagens (mais antigas primeiro):
${contextLines}

Gere agora a ÚNICA mensagem de reengajamento.`;

  try {
    const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Lovable-API-Key": apiKey,
        "X-Lovable-AIG-SDK": "edge-function-fetch",
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [
          { role: "system", content: sys },
          { role: "user", content: user },
        ],
      }),
    });
    if (!res.ok) {
      console.warn("[nudge] LLM failed", res.status, await res.text());
      return null;
    }
    const data = await res.json();
    const raw = String(data?.choices?.[0]?.message?.content ?? "").trim();
    if (!raw || raw.length < 15 || raw.length > 400) return null;
    // Guardrail extra: se o LLM soltou algo proibido, aborta.
    const lower = raw.toLowerCase();
    if (/\b(voc[eê] ainda|sumiu|al[oô]\?|oi\?)\b/.test(lower)) return null;
    return raw;
  } catch (e) {
    console.warn("[nudge] LLM error", e);
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const now = new Date();
    const withinHours = isWithinBusinessHours(now);

    // Sempre roda a etapa de fechamento por silêncio (mesmo fora do horário).
    const closeCutoff = new Date(now.getTime() - CLOSE_AFTER_NUDGE_MIN * 60 * 1000).toISOString();
    const { data: silentConvs } = await admin
      .from("whatsapp_conversations")
      .select("id, phone, elis_nudge_sent_at, last_message_at")
      .eq("status", "open")
      .eq("human_handoff", false)
      .is("elis_closed_silent_at", null)
      .not("elis_nudge_sent_at", "is", null)
      .lte("elis_nudge_sent_at", closeCutoff)
      .limit(200);

    const closed: string[] = [];
    for (const c of (silentConvs ?? []) as any[]) {
      // Se cliente respondeu depois do nudge, last_message_at > elis_nudge_sent_at por msg 'user' — pula.
      const { data: lastMsg } = await admin
        .from("whatsapp_messages")
        .select("role, created_at")
        .eq("conversation_id", c.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (lastMsg?.role === "user") continue;

      await admin.from("whatsapp_conversations")
        .update({ elis_closed_silent_at: now.toISOString(), status: "closed", outcome: "silent_no_response", closed_at: now.toISOString() })
        .eq("id", c.id);

      // Reposiciona opp vinculada (se houver) para nova tentativa em D+3.
      const phone = sanitizePhone(c.phone);
      const digits = phone.replace(/\D+/g, "");
      const scheduled = new Date(now.getTime() + REPOSITION_DAYS * 24 * 60 * 60 * 1000).toISOString();
      await admin.from("atlas_opportunities")
        .update({
          status: "ENRIQUECIDO_AGUARDANDO_REPOSICIONAMENTO",
          reposition_scheduled_at: scheduled,
          updated_at: now.toISOString(),
        })
        .eq("status", "EM_QUALIFICACAO_ELIS")
        .or(`whatsapp.eq.${digits},telefone.eq.${digits}`);

      closed.push(c.id);
    }

    if (!withinHours) {
      return new Response(JSON.stringify({ ok: true, skipped_nudge: "outside_business_hours", closed: closed.length }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Nudge candidates: Elis padrão mantém janela curta; Piloto Kommo recupera pedidos de planos até 23h.
    const maxAge = new Date(now.getTime() - NUDGE_MIN_AGE_MIN * 60 * 1000).toISOString();
    const minAge = new Date(now.getTime() - NUDGE_MAX_AGE_MIN * 60 * 1000).toISOString();
    const atlasPilotMinAge = new Date(now.getTime() - ATLAS_PILOT_NUDGE_MAX_HOURS * 60 * 60 * 1000).toISOString();

    const { data: elisCandidates } = await admin
      .from("whatsapp_conversations")
      .select("id, phone, lead_id, last_message_at, queue_key")
      .eq("queue_key", "elis")
      .eq("status", "open")
      .eq("human_handoff", false)
      .is("elis_closed_silent_at", null)
      .eq("elis_nudge_count", 0)
      .lte("last_message_at", maxAge)
      .gte("last_message_at", minAge)
      .limit(50);

    const { data: atlasPilotCandidates } = await admin
      .from("whatsapp_conversations")
      .select("id, phone, lead_id, last_message_at, queue_key")
      .eq("queue_key", "atlas_pilot")
      .eq("status", "open")
      .eq("human_handoff", false)
      .is("elis_closed_silent_at", null)
      .eq("elis_nudge_count", 0)
      .lte("last_message_at", maxAge)
      .gte("last_message_at", atlasPilotMinAge)
      .limit(100);

    const candidates = [...((elisCandidates ?? []) as any[]), ...((atlasPilotCandidates ?? []) as any[])];

    if (!candidates || candidates.length === 0) {
      return new Response(JSON.stringify({ ok: true, candidates: 0, closed: closed.length }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const blacklist = await loadBlacklist(admin);
    const creds = getLembreteCredentials() ?? getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ error: "no_whatsapp_creds", closed: closed.length }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const nudged: any[] = [];
    for (const conv of candidates as any[]) {
      const phone = sanitizePhone(conv.phone);
      const digits = phone.replace(/\D+/g, "");
      if (blacklist.has({ phone: digits })) continue;

      // Piloto Kommo (atlas_pilot) não tem opp EM_QUALIFICACAO_ELIS — nudga direto.
      // Para a fila 'elis' padrão, exige opp em qualificação para não canibalizar outros fluxos.
      let oppId: string | null = null;
      if (conv.queue_key !== "atlas_pilot") {
        const { data: opp } = await admin
          .from("atlas_opportunities")
          .select("id, cpf, whatsapp, telefone, status")
          .eq("status", "EM_QUALIFICACAO_ELIS")
          .or(`whatsapp.eq.${digits},telefone.eq.${digits}`)
          .limit(1)
          .maybeSingle();
        if (!opp) continue;
        oppId = opp.id;
      } else {
        // best-effort: acha opp vinculada só pra registrar timeline
        const { data: opp } = await admin
          .from("atlas_opportunities")
          .select("id")
          .or(`whatsapp.eq.${digits},telefone.eq.${digits}`)
          .order("id", { ascending: false })
          .limit(1)
          .maybeSingle();
        oppId = opp?.id ?? null;
      }

      // Última mensagem: aceita assistente (silêncio do cliente) OU cliente
      // (silêncio nosso — caso Piloto Kommo em que ninguém respondeu ao lead).
      const { data: history } = await admin
        .from("whatsapp_messages")
        .select("role, content, created_at")
        .eq("conversation_id", conv.id)
        .order("created_at", { ascending: false })
        .limit(15);
      const hist = (history ?? []).reverse();
      if (hist.length === 0) continue;
      const lastRole = hist[hist.length - 1].role;
      // Na fila 'elis' padrão, mantemos o comportamento antigo (só cutuca se
      // último foi a assistente — cliente sumiu). No atlas_pilot, cutuca em
      // ambos os casos.
      if (conv.queue_key === "elis" && lastRole !== "assistant") continue;
      if (conv.queue_key === "atlas_pilot" && !isAtlasPilotPlansContext(hist as any[])) {
        nudged.push({ id: conv.id, skipped: "not_plans_silence" });
        continue;
      }

      // Nome: tenta lead.
      let clientName: string | null = null;
      if (conv.lead_id) {
        const { data: lead } = await admin.from("leads").select("name").eq("id", conv.lead_id).maybeSingle();
        clientName = lead?.name ? String(lead.name).split(/\s+/)[0] : null;
      }

      let nudgeText: string | null = null;
      if (conv.queue_key === "atlas_pilot") {
        nudgeText = buildAtlasPilotPlansNudge(clientName);
      } else {
        if (!LOVABLE_API_KEY) {
          nudged.push({ id: conv.id, skipped: "no_llm_key" });
          continue;
        }
        nudgeText = await generateNudge(LOVABLE_API_KEY, hist as any[], clientName);
      }
      if (!nudgeText) {
        nudged.push({ id: conv.id, skipped: "llm_failed" });
        continue;
      }

      const sendRes = await sendText({ creds, phone, text: nudgeText });
      if (!sendRes.ok) {
        nudged.push({ id: conv.id, error: sendRes });
        continue;
      }

      await admin.from("whatsapp_messages").insert({
        conversation_id: conv.id,
        role: "assistant",
        content: nudgeText,
        status: "sent",
        metadata: { origin: "elis_nudge_auto", nudge_number: 1 },
      });

      await admin.from("whatsapp_conversations").update({
        elis_nudge_sent_at: now.toISOString(),
        elis_nudge_count: 1,
        last_message_at: now.toISOString(),
      }).eq("id", conv.id);

      if (oppId) {
        await admin.from("atlas_timeline_events").insert({
          opportunity_id: oppId,
          event_type: "elis_nudge_enviado",
          payload: { text: nudgeText.slice(0, 200), queue: conv.queue_key },
          created_at: now.toISOString(),
        });
      }

      nudged.push({ id: conv.id, ok: true });
    }

    return new Response(JSON.stringify({
      ok: true,
      candidates: candidates.length,
      nudged: nudged.filter((n) => n.ok).length,
      closed: closed.length,
      details: nudged,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[atlas-elis-nudge-tick] fatal:", msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
