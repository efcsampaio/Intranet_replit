// atlas-pilot-reengajar-24h
// ============================================================================
// Reengajamento D+1 (janela 24h Meta) para leads do Piloto Atlas que
// abriram conversa com a Elis (queue_key='atlas_pilot'), pediram informação
// (ex.: "Quero conhecer" → Elis mandou planos) e SUMIRAM.
//
// Elegibilidade:
//   - whatsapp_conversations.queue_key='atlas_pilot'
//   - status != closed/encerrada, human_handoff = false
//   - existe pelo menos 1 inbound do cliente nas últimas `max_hours` horas
//     (default 23h — dentro da janela 24h Meta antes de expirar)
//   - a última mensagem foi da Elis (assistant) — cliente parou de responder
//   - conversa não teve reengajamento 24h anterior (metadata.kind != 'atlas_pilot_reengaj')
//   - phone não está na blacklist / opt-out
//   - opp vinculada em EM_QUALIFICACAO_ELIS (ou status compatível)
//   - dentro do horário comercial (seg-sáb 9h-20h SP), a menos que force:true
//
// Mensagem: gerada por LLM com contexto real (últimas 12 msgs). Sem fórmulas
// preguiçosas ("Você ainda está aí?"). Retoma o ponto da conversa (planos,
// endereço, agendamento) e faz UMA pergunta objetiva.
//
// POST { dry_run?, only_phones?, max_hours?, min_hours?, limit?, force? }
// ============================================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText, sanitizePhone } from "../_shared/whatsapp-cloud.ts";
import { loadBlacklist, loadOptouts, normalizeBlacklistPhone } from "../_shared/blacklist.ts";
import { botDispatchGuard } from "../_shared/business-hours.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

async function generateReengaj(
  apiKey: string,
  history: Array<{ role: string; content: string }>,
  clientName: string | null,
): Promise<string | null> {
  const sys = `Você é a Elis, consultora de internet da K2 Network, atendendo por WhatsApp.
O cliente respondeu ONTEM ao seu contato, demonstrou interesse (pediu para ver os planos ou fez uma pergunta) e depois PAROU de responder. Sua tarefa: enviar UMA ÚNICA mensagem hoje, dentro da janela de 24h, para reaquecer SEM parecer robótica.

CONDIÇÃO ESPECIAL VIGENTE (mencione de forma natural, como gancho para destravar a decisão — não precisa ser em toda mensagem, mas priorize incluir quando o cliente demonstrou interesse em plano/valor):
- Contratando agora, o cliente só começa a pagar a primeira mensalidade em SETEMBRO (aprox. 60 dias de carência). Assina hoje, instala normal, e a primeira fatura cai só em setembro.
- Frase natural, sem parecer anúncio. Ex.: "fechando essa semana você só começa a pagar em setembro" ou "assina agora e a 1ª mensalidade só vem em setembro".

REGRAS DURAS:
- NUNCA use "Você ainda está aí?", "Oi?", "Sumiu?", "Alô?", "Só passando pra saber se…" — fórmulas ruins.
- Retome o CONTEXTO real da conversa (se falou de planos → pergunte qual chamou atenção e encaixe a carência de setembro; se falou de endereço → confirme cobertura; se falou de agendamento → proponha horário).
- Faça UMA pergunta objetiva e específica que faça o cliente responder rápido.
- Tom leve, humano, no máximo UM emoji. Português brasileiro.
- Chame pelo primeiro nome se souber. NUNCA mencione "sistema", "bot", "campanha", "24 horas", "janela".
- Máx 320 caracteres. Responda APENAS o texto, sem aspas, sem markdown.`;

  const contextLines = history.slice(-12).map((m) => {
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
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [
          { role: "system", content: sys },
          { role: "user", content: user },
        ],
      }),
    });
    if (!res.ok) {
      console.warn("[atlas-reengaj-24h] LLM failed", res.status, await res.text());
      return null;
    }
    const data = await res.json();
    const raw = String(data?.choices?.[0]?.message?.content ?? "").trim();
    if (!raw || raw.length < 15 || raw.length > 500) return null;
    const lower = raw.toLowerCase();
    if (/\b(voc[eê] ainda|sumiu|al[oô]\?|oi\?)\b/.test(lower)) return null;
    return raw;
  } catch (e) {
    console.warn("[atlas-reengaj-24h] LLM error", e);
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ error: "WHATSAPP creds nao configuradas" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    if (!LOVABLE_API_KEY) {
      return new Response(JSON.stringify({ error: "LOVABLE_API_KEY nao configurada" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const body = await req.json().catch(() => ({}));
    const dry_run: boolean = body.dry_run === true;
    const max_hours: number = Number(body.max_hours ?? 23);
    const min_hours: number = Number(body.min_hours ?? 0); // 0 = sem piso
    const limit: number = Math.min(Math.max(Number(body.limit ?? 60), 1), 300);
    const only_phones: string[] | null = Array.isArray(body.only_phones) ? body.only_phones : null;

    const guard = botDispatchGuard(body, corsHeaders);
    if (guard) return guard;

    const bl = await loadBlacklist(admin);
    const optouts = await loadOptouts(admin);

    const now = new Date();
    const since = new Date(now.getTime() - max_hours * 3600 * 1000).toISOString();
    const until = min_hours > 0 ? new Date(now.getTime() - min_hours * 3600 * 1000).toISOString() : null;

    // Candidatos: conversas do piloto Atlas com atividade nas últimas max_hours
    let q = admin.from("whatsapp_conversations")
      .select("id, phone, lead_id, status, human_handoff, last_message_at, elis_nudge_count")
      .eq("queue_key", "atlas_pilot")
      .eq("human_handoff", false)
      .gte("last_message_at", since)
      .not("status", "in", "(closed,encerrada,encerrado,finalizado,finalizada)")
      .order("last_message_at", { ascending: false })
      .limit(limit * 4);
    if (until) q = q.lte("last_message_at", until);
    const { data: convs, error: convErr } = await q;
    if (convErr) throw convErr;

    const results: any[] = [];
    let sent = 0, skipped = 0;

    for (const conv of (convs ?? []) as any[]) {
      if (sent >= limit) break;
      if (only_phones && !only_phones.includes(conv.phone)) continue;

      const phoneE164 = normalizeBlacklistPhone(conv.phone) || sanitizePhone(conv.phone);
      const digits = phoneE164.replace(/\D+/g, "");
      if (bl.has({ phone: phoneE164 })) { skipped++; results.push({ phone: conv.phone, skip: "blacklist" }); continue; }
      if (phoneE164 && optouts.has(phoneE164)) { skipped++; results.push({ phone: conv.phone, skip: "optout" }); continue; }

      // Verifica histórico
      const { data: msgs } = await admin
        .from("whatsapp_messages")
        .select("role, content, created_at, metadata")
        .eq("conversation_id", conv.id)
        .order("created_at", { ascending: false })
        .limit(25);
      const rows = (msgs ?? []) as any[];
      const lastIn = rows.find((m) => m.role === "user");
      const lastOut = rows.find((m) => m.role === "assistant");
      if (!lastIn) { skipped++; results.push({ phone: conv.phone, skip: "sem_inbound" }); continue; }
      if (lastIn.created_at < since) { skipped++; results.push({ phone: conv.phone, skip: "fora_24h" }); continue; }
      if (!lastOut || lastOut.created_at < lastIn.created_at) {
        skipped++; results.push({ phone: conv.phone, skip: "cliente_foi_ultimo" }); continue;
      }
      // Não repetir reengajamento na mesma conversa
      const jaReenj = rows.find((m) => (m.metadata as any)?.kind === "atlas_pilot_reengaj");
      if (jaReenj) { skipped++; results.push({ phone: conv.phone, skip: "ja_reengajado" }); continue; }

      // Opp compatível (opcional — se não achar, não bloqueia; apenas registra)
      const { data: opp } = await admin
        .from("atlas_opportunities")
        .select("id, status")
        .in("status", ["EM_QUALIFICACAO_ELIS", "NOVO"])
        .or(`whatsapp.eq.${digits.slice(2)},telefone.eq.${digits.slice(2)},whatsapp.eq.${digits},telefone.eq.${digits}`)
        .order("id", { ascending: false })
        .limit(1)
        .maybeSingle();

      // Nome (best-effort)
      let clientName: string | null = null;
      if (conv.lead_id) {
        const { data: lead } = await admin.from("leads").select("name").eq("id", conv.lead_id).maybeSingle();
        clientName = lead?.name ? String(lead.name).split(/\s+/)[0] : null;
      }

      const hist = rows.slice().reverse().map((m) => ({ role: m.role, content: m.content ?? "" }));
      const text = await generateReengaj(LOVABLE_API_KEY, hist, clientName);
      if (!text) { results.push({ phone: conv.phone, skip: "llm_failed" }); continue; }

      if (dry_run) {
        results.push({ phone: conv.phone, status: "dry_run", opp_id: opp?.id ?? null, message: text });
        sent++;
        continue;
      }

      const send = await sendText({ creds, phone: phoneE164, text });
      if (!send.ok) {
        results.push({ phone: conv.phone, ok: false, error: send.error });
        continue;
      }

      await admin.from("whatsapp_messages").insert({
        conversation_id: conv.id,
        role: "assistant",
        content: text,
        wa_message_id: send.messageId ?? null,
        status: "sent",
        metadata: { kind: "atlas_pilot_reengaj", persona: "elis", pilot: "jardim_silvina" },
      });

      await admin.from("whatsapp_conversations").update({
        elis_nudge_sent_at: now.toISOString(),
        elis_nudge_count: (conv.elis_nudge_count ?? 0) + 1,
        last_message_at: now.toISOString(),
      }).eq("id", conv.id);

      if (opp?.id) {
        await admin.from("atlas_timeline_events").insert({
          opportunity_id: opp.id,
          event_type: "atlas_pilot_reengaj_24h",
          payload: { text: text.slice(0, 200), phone: conv.phone },
          created_at: now.toISOString(),
        });
      }

      sent++;
      results.push({ phone: conv.phone, ok: true, message_id: send.messageId, opp_id: opp?.id ?? null });
    }

    return new Response(JSON.stringify({ ok: true, sent, skipped, total: results.length, results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    console.error("[atlas-pilot-reengajar-24h]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
