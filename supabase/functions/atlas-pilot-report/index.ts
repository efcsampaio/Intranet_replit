// atlas-pilot-report
// Relatório operacional do Piloto Atlas via WhatsApp.
// Agrega todas as campanhas com pilot_mode=true e status IN (running, paused, ready).
// Janela: últimos 60min + acumulado do dia (America/Sao_Paulo).
// Modo avulso: POST {date:"YYYY-MM-DD", phones?:["..."], force?:true}
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const DESTINATARIOS_DEFAULT = [
  { nome: "Edson",   phone: "5511981969605" },
  { nome: "Cleyton", phone: "5511992497924" },
  { nome: "Danilo",  phone: "5511953571064" },
];

function daySPRange(dateStr?: string): { startISO: string; endISO: string; label: string; dateISO: string } {
  let y: number, m: number, d: number;
  if (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    [y, m, d] = dateStr.split("-").map(Number);
    m -= 1;
  } else {
    const sp = new Date(Date.now() - 3 * 3600_000);
    y = sp.getUTCFullYear(); m = sp.getUTCMonth(); d = sp.getUTCDate();
  }
  const start = new Date(Date.UTC(y, m, d, 3, 0, 0));
  const end   = new Date(start.getTime() + 24 * 3600_000);
  const label = `${String(d).padStart(2,"0")}/${String(m+1).padStart(2,"0")}/${y}`;
  const dateISO = `${y}-${String(m+1).padStart(2,"0")}-${String(d).padStart(2,"0")}`;
  return { startISO: start.toISOString(), endISO: end.toISOString(), label, dateISO };
}

interface Metrics {
  disparados: number;
  falhas: number;
  respostas: number;
  handoffs: number;
  conversoes: number;
  opt_out: number;
  recebeu_sem_interagir: number;
}

async function windowMetrics(
  admin: ReturnType<typeof createClient>,
  campaignIds: string[],
  sinceISO: string,
  untilISO: string,
): Promise<Metrics> {
  if (!campaignIds.length) {
    return { disparados: 0, falhas: 0, respostas: 0, handoffs: 0, conversoes: 0, opt_out: 0, recebeu_sem_interagir: 0 };
  }
  const { data: events } = await admin
    .from("atlas_campaign_events")
    .select("event_type, campaign_lead_id")
    .in("campaign_id", campaignIds)
    .gte("created_at", sinceISO)
    .lt("created_at", untilISO);
  const E = (events ?? []) as Array<{ event_type: string; campaign_lead_id: string | null }>;
  const disparados = E.filter((e) => e.event_type === "pilot_sent").length;
  const falhas = E.filter((e) => e.event_type === "pilot_failed").length;
  const opt_out = E.filter((e) => e.event_type === "pilot_opt_out").length;
  const repliedLeads = new Set<string>();
  const handoffLeads = new Set<string>();
  const convLeads = new Set<string>();
  for (const e of E) {
    if (!e.campaign_lead_id) continue;
    if (e.event_type === "pilot_replied") repliedLeads.add(e.campaign_lead_id);
    if (e.event_type === "pilot_confirmed" || e.event_type === "handoff") handoffLeads.add(e.campaign_lead_id);
    if (e.event_type === "pilot_finished" || e.event_type === "converted") convLeads.add(e.campaign_lead_id);
  }
  return {
    disparados,
    falhas,
    respostas: repliedLeads.size,
    handoffs: handoffLeads.size,
    conversoes: convLeads.size,
    opt_out,
    recebeu_sem_interagir: Math.max(0, disparados - repliedLeads.size),
  };
}

function fmtBlock(title: string, m: Metrics, opts?: { fila?: number }): string {
  const taxa = m.disparados > 0 ? Math.round((m.respostas / m.disparados) * 100) : 0;
  const filaLine = opts?.fila != null && opts.fila > 0
    ? `\n📥 Fila restante: *${opts.fila}*`
    : "";
  return (
    `${title}\n` +
    `Disparados: *${m.disparados}* | Falhas: ${m.falhas}${filaLine}\n` +
    `💬 Respostas: *${m.respostas}* (${taxa}%)\n` +
    `🤝 Handoffs: *${m.handoffs}*\n` +
    `✅ Conversões: *${m.conversoes}*\n` +
    `🚫 Opt-outs: *${m.opt_out}*\n` +
    `📭 Recebeu e não interagiu: *${m.recebeu_sem_interagir}*`
  );
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    let body: any = {};
    try { body = req.method === "POST" ? await req.json() : {}; } catch { /* ignore */ }
    const specificDate: string | undefined = body?.date;
    const overridePhones: string[] | undefined = Array.isArray(body?.phones) ? body.phones : undefined;
    const isAdhoc = !!specificDate;
    const force = !!body?.force;

    // Janela: seg-sáb 09h-19h SP (o piloto só opera 09h-18h; +1h de buffer).
    if (!isAdhoc && !force) {
      const spParts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false, weekday: "short",
      }).formatToParts(new Date());
      const horaSP = Number(spParts.find(p => p.type === "hour")?.value ?? "0") % 24;
      const wdSP = spParts.find(p => p.type === "weekday")?.value ?? "";
      if (wdSP === "Sun" || horaSP < 9 || horaSP >= 19) {
        return new Response(JSON.stringify({
          ok: true, skipped: "outside_window", horaSP, weekdaySP: wdSP,
        }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { startISO, endISO, label, dateISO } = daySPRange(specificDate);
    const now = new Date();
    const oneHourAgoISO = new Date(now.getTime() - 60 * 60_000).toISOString();
    const nowISO = now.toISOString();

    // Campanhas ativas do piloto (running, paused, ready) OU campanhas
    // que tiveram eventos dentro da janela do dia (inclui 'finished' hoje).
    const { data: activeCampaigns, error: cErr } = await admin
      .from("atlas_campaigns")
      .select("id, name, status, max_leads, auto_pause_reason, pilot_finished_at")
      .eq("pilot_mode", true)
      .in("status", ["running", "paused", "ready"]);
    if (cErr) throw cErr;

    // Descobre campanhas com movimento hoje (mesmo que já finalizadas).
    const { data: todaysEvents } = await admin
      .from("atlas_campaign_events")
      .select("campaign_id")
      .gte("created_at", startISO)
      .lt("created_at", endISO)
      .in("event_type", ["pilot_sent", "pilot_failed", "pilot_replied", "pilot_confirmed", "pilot_opt_out", "pilot_finished", "handoff", "converted"]);
    const activeIds = new Set((activeCampaigns ?? []).map((c: any) => c.id));
    const extraIds = Array.from(new Set(
      (todaysEvents ?? [])
        .map((e: any) => e.campaign_id)
        .filter((id: string | null) => id && !activeIds.has(id))
    ));
    let extraCampaigns: any[] = [];
    if (extraIds.length) {
      const { data: extras } = await admin
        .from("atlas_campaigns")
        .select("id, name, status, max_leads, auto_pause_reason, pilot_finished_at")
        .eq("pilot_mode", true)
        .in("id", extraIds);
      extraCampaigns = extras ?? [];
    }
    const campList = [...(activeCampaigns ?? []), ...extraCampaigns] as any[];
    const campaignIds = campList.map((c) => c.id);


    // Métricas globais
    const dia = await windowMetrics(admin, campaignIds, startISO, endISO);
    const janela = isAdhoc ? null : await windowMetrics(admin, campaignIds, oneHourAgoISO, nowISO);

    // Fila pendente global (leads status='pending')
    let filaPend = 0;
    if (campaignIds.length) {
      const { count } = await admin
        .from("atlas_campaign_leads")
        .select("id", { count: "exact", head: true })
        .in("campaign_id", campaignIds)
        .eq("status", "pending");
      filaPend = count ?? 0;
    }

    // Detalhamento por campanha (só as ativas com leads/movimento no dia)
    const perCampaign: string[] = [];
    for (const c of campList) {
      const cm = await windowMetrics(admin, [c.id], startISO, endISO);
      if (cm.disparados === 0 && cm.falhas === 0) continue;
      const { count: pend } = await admin
        .from("atlas_campaign_leads")
        .select("id", { count: "exact", head: true })
        .eq("campaign_id", c.id)
        .eq("status", "pending");
      const statusEmoji = c.status === "running" ? "🟢" : c.status === "paused" ? "⏸️" : c.status === "finished" ? "🏁" : "⚪";
      const pauseNote = c.status === "paused" && c.auto_pause_reason ? ` (${c.auto_pause_reason})` : "";
      perCampaign.push(
        `\n${statusEmoji} *${c.name}*${pauseNote}\n` +
        `   Enviados ${cm.disparados} · Respostas ${cm.respostas} · Handoffs ${cm.handoffs} · Falhas ${cm.falhas} · Fila ${pend ?? 0}`
      );
    }

    const hhmm = new Date(Date.now() - 3 * 3600_000).toISOString().slice(11, 16);
    let msg: string;
    if (isAdhoc) {
      msg =
        `🚀 *Piloto Atlas — Resumo ${label} (SP)*\n\n` +
        fmtBlock("📅 *Acumulado do dia*", dia, { fila: filaPend });
    } else {
      msg =
        `🚀 *Piloto Atlas — ${hhmm} (SP)*\n\n` +
        fmtBlock("⏱ *Última hora*", janela!) +
        `\n\n` +
        fmtBlock("📅 *Acumulado do dia*", dia, { fila: filaPend });
    }
    if (perCampaign.length) {
      msg += `\n\n🧭 *Por campanha*` + perCampaign.join("");
    }
    if (!campList.length) {
      msg += `\n\n_Nenhuma campanha piloto ativa no momento._`;
    }

    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ error: "meta_creds_missing", relatorio: msg }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const destinos = overridePhones && overridePhones.length
      ? overridePhones.map((p) => ({ nome: p, phone: String(p).replace(/\D/g, "") }))
      : DESTINATARIOS_DEFAULT;

    const results = await Promise.all(
      destinos.map(async (d) => {
        const r = await sendText({ creds, phone: d.phone, text: msg });
        return { nome: d.nome, phone: d.phone, ok: r.ok, error: r.ok ? null : r.error };
      })
    );

    return new Response(JSON.stringify({ ok: true, relatorio: msg, results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    console.error("[atlas-pilot-report]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
