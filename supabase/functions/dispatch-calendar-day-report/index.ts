// dispatch-calendar-day-report
// Retorna métricas do dia por campanha, agregando das tabelas de outreach existentes.
// Nunca consulta o IXC — usa apenas o estado que a própria fila já rastreia.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type CampaignKey =
  | "renov_ia" | "renovacao_72h" | "lembrete_d1" | "k2cob_d1_d7"
  | "sorte_ultima_chamada" | "retencao_final" | "winback" | "atlas_piloto";

const KEYS: CampaignKey[] = [
  "renov_ia", "renovacao_72h", "lembrete_d1", "k2cob_d1_d7", "sorte_ultima_chamada", "retencao_final", "winback", "atlas_piloto",
];

// Mapa template_name → mailling humano (para breakdown do Renov_IA)
const RENOV_IA_TEMPLATE_LABEL: Record<string, string> = {
  renovacao_presente_mega_v1: "Bulk pilot (virgens)",
  renovacao_segunda_chamada_v1: "2ª chamada",
};
// Templates que NÃO são Renov_IA "regular" (têm card próprio)
const RENOV_IA_EXCLUDE = new Set(["renov_ia_assinatura_72h"]);

function dayRange(dateISO: string) {
  // Interpreta a data como dia em America/Sao_Paulo (UTC-3).
  const start = new Date(`${dateISO}T00:00:00-03:00`).toISOString();
  const end = new Date(`${dateISO}T23:59:59.999-03:00`).toISOString();
  return { start, end };
}

async function countRenovIA(admin: any, dateISO: string) {
  const { start, end } = dayRange(dateISO);
  // Puxa todos os disparos Renov_IA do dia (exceto 72h+) e agrega em memória
  const rows: any[] = [];
  const PAGE = 1000;
  let from = 0;
  for (let i = 0; i < 20; i++) {
    const { data, error } = await admin
      .from("renovacao_outreach")
      .select("id, template_name, status, replied_at, button_clicked")
      .gte("sent_at", start).lte("sent_at", end)
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const chunk = (data ?? []) as any[];
    rows.push(...chunk);
    if (chunk.length < PAGE) break;
    from += PAGE;
  }
  const filtered = rows.filter(r => !RENOV_IA_EXCLUDE.has(String(r.template_name ?? "")));
  const sent = filtered.length;
  const failed = filtered.filter(r => r.status === "failed").length;
  const interagiu = filtered.filter(r => r.replied_at).length;
  const success = filtered.filter(r => r.button_clicked === "renovou").length;

  // Breakdown por template (mailling)
  const byTpl: Record<string, { sent: number; interagiu: number; success: number }> = {};
  for (const r of filtered) {
    const tpl = String(r.template_name ?? "outros");
    const b = byTpl[tpl] ??= { sent: 0, interagiu: 0, success: 0 };
    b.sent++;
    if (r.replied_at) b.interagiu++;
    if (r.button_clicked === "renovou") b.success++;
  }
  const breakdown = Object.entries(byTpl)
    .map(([tpl, v]) => ({ mailling: RENOV_IA_TEMPLATE_LABEL[tpl] ?? tpl, template_name: tpl, ...v }))
    .sort((a, b) => b.sent - a.sent);

  return { sent, failed, interagiu, success, breakdown };
}

async function countRenov72h(admin: any, dateISO: string) {
  const { start, end } = dayRange(dateISO);
  const [sent, failed, interagiu, success] = await Promise.all([
    admin.from("renovacao_outreach").select("id", { count: "exact", head: true }).gte("sent_at", start).lte("sent_at", end).eq("template_name", "renov_ia_assinatura_72h"),
    admin.from("renovacao_outreach").select("id", { count: "exact", head: true }).gte("sent_at", start).lte("sent_at", end).eq("template_name", "renov_ia_assinatura_72h").eq("status", "failed"),
    admin.from("renovacao_outreach").select("id", { count: "exact", head: true }).gte("sent_at", start).lte("sent_at", end).eq("template_name", "renov_ia_assinatura_72h").not("replied_at", "is", null),
    admin.from("renovacao_outreach").select("id", { count: "exact", head: true }).gte("sent_at", start).lte("sent_at", end).eq("template_name", "renov_ia_assinatura_72h").eq("button_clicked", "assinar_agora"),
  ]);
  return { sent: sent.count ?? 0, failed: failed.count ?? 0, interagiu: interagiu.count ?? 0, success: success.count ?? 0 };
}

async function countLembretePixSuccess(admin: any, table: string, dateISO: string) {
  const { start, end } = dayRange(dateISO);
  const rows: any[] = [];
  const PAGE = 1000;
  let from = 0;
  for (let i = 0; i < 20; i++) {
    const { data, error } = await admin
      .from(table)
      .select("alvo_id, wa_status, wa_message_id")
      .gte("created_at", start).lte("created_at", end)
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const chunk = (data ?? []) as any[];
    rows.push(...chunk);
    if (chunk.length < PAGE) break;
    from += PAGE;
  }
  const sent = rows.filter(r => r.wa_message_id).length;
  const failed = rows.filter(r => !r.wa_message_id || ["failed","error"].includes(String(r.wa_status ?? "").toLowerCase())).length;
  const alvoIds = Array.from(new Set(rows.map(r => r.alvo_id).filter(Boolean)));
  let interagiu = 0;
  let success = 0;
  if (alvoIds.length) {
    const CHUNK = 300;
    for (let i = 0; i < alvoIds.length; i += CHUNK) {
      const slice = alvoIds.slice(i, i + CHUNK);
      const { data } = await admin
        .from("lembrete_vencimento_alvo")
        .select("motivo_encerramento, pix_pago_confirmed_at")
        .in("id", slice);
      for (const a of (data ?? []) as any[]) {
        if (a.motivo_encerramento || a.pix_pago_confirmed_at) interagiu++;
        if (a.pix_pago_confirmed_at && a.pix_pago_confirmed_at >= start && a.pix_pago_confirmed_at <= end) success++;
      }
    }
  }
  return { sent, failed, interagiu, success };
}

async function countLembreteD1(admin: any, dateISO: string) {
  return countLembretePixSuccess(admin, "lembrete_vencimento_outreach", dateISO);
}

async function countK2Cob(admin: any, dateISO: string) {
  const { start, end } = dayRange(dateISO);
  const [sent, replied] = await Promise.all([
    admin.from("k2cob_outreach").select("id", { count: "exact", head: true }).gte("sent_at", start).lte("sent_at", end),
    admin.from("k2cob_outreach").select("id", { count: "exact", head: true }).gte("sent_at", start).lte("sent_at", end).not("replied_at", "is", null),
  ]);
  // Sucesso = pagamento confirmado no dia (mesma métrica do k2cob-daily-summary)
  let success = 0;
  try {
    const { count } = await admin
      .from("k2cob_conversations")
      .select("id", { count: "exact", head: true })
      .gte("payment_confirmed_at", start).lte("payment_confirmed_at", end);
    success = count ?? 0;
  } catch {/* ignora */}
  return { sent: sent.count ?? 0, failed: 0, interagiu: replied.count ?? 0, success };
}

async function countSorte(admin: any, dateISO: string) {
  return countLembretePixSuccess(admin, "lembrete_sorte_ultima_chamada_outreach", dateISO);
}

async function countGeneric(_admin: any, _dateISO: string) {
  return { sent: 0, failed: 0, interagiu: 0, success: 0 };
}

async function countAtlasPiloto(admin: any, dateISO: string) {
  const { start, end } = dayRange(dateISO);
  const [sent, failed, replied, won] = await Promise.all([
    admin.from("atlas_campaign_events").select("id", { count: "exact", head: true })
      .eq("event_type", "pilot_sent").gte("created_at", start).lte("created_at", end),
    admin.from("atlas_campaign_events").select("id", { count: "exact", head: true })
      .eq("event_type", "pilot_failed").gte("created_at", start).lte("created_at", end),
    admin.from("atlas_campaign_leads").select("id", { count: "exact", head: true })
      .eq("current_stage", "interagiu").gte("updated_at", start).lte("updated_at", end),
    admin.from("atlas_campaign_leads").select("id", { count: "exact", head: true })
      .eq("status", "won").gte("updated_at", start).lte("updated_at", end),
  ]);
  return {
    sent: sent.count ?? 0,
    failed: failed.count ?? 0,
    interagiu: replied.count ?? 0,
    success: won.count ?? 0,
  };
}

async function countReagendadosOut(admin: any, campaignKey: string, dateISO: string) {
  const { count } = await admin
    .from("dispatch_calendar_lead_carryover")
    .select("id", { count: "exact", head: true })
    .eq("campaign_key", campaignKey)
    .eq("from_date", dateISO);
  return count ?? 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { date } = await req.json();
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return new Response(JSON.stringify({ error: "date required (YYYY-MM-DD)" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Schedule do dia
    const { data: scheduleRows } = await admin
      .from("dispatch_calendar_schedule").select("*").eq("scheduled_date", date);
    const scheduleMap = new Map<string, any>();
    for (const r of (scheduleRows ?? [])) scheduleMap.set(r.campaign_key, r);

    // Carryover que entra hoje
    const { data: carry } = await admin
      .from("dispatch_calendar_lead_carryover").select("*").eq("to_date", date);
    const carryByCampaign = new Map<string, number>();
    for (const c of (carry ?? [])) {
      carryByCampaign.set(c.campaign_key, (carryByCampaign.get(c.campaign_key) ?? 0) + 1);
    }
    const carryDetails = (carry ?? []).reduce((acc: any[], c: any) => {
      const k = `${c.campaign_key}|${c.from_date}|${c.mailling ?? ""}|${c.reason}`;
      const found = acc.find((x) => x._k === k);
      if (found) found.count++;
      else acc.push({ _k: k, campaign_key: c.campaign_key, from_date: c.from_date, count: 1, mailling: c.mailling, reason: c.reason });
      return acc;
    }, []).map(({ _k, ...rest }: any) => rest);

    const items = await Promise.all(KEYS.map(async (key) => {
      let counts: any;
      try {
        if (key === "renov_ia") counts = await countRenovIA(admin, date);
        else if (key === "renovacao_72h") counts = await countRenov72h(admin, date);
        else if (key === "lembrete_d1") counts = await countLembreteD1(admin, date);
        else if (key === "k2cob_d1_d7") counts = await countK2Cob(admin, date);
        else if (key === "sorte_ultima_chamada") counts = await countSorte(admin, date);
        else if (key === "atlas_piloto") counts = await countAtlasPiloto(admin, date);
        else counts = await countGeneric(admin, date);
      } catch (e) {
        console.error(`count ${key} failed`, e);
        counts = { sent: 0, failed: 0, interagiu: 0, success: 0 };
      }
      const sched = scheduleMap.get(key);
      return {
        campaign_key: key,
        scheduled_cap: sched?.cap ?? 0,
        status: sched?.status ?? null,
        carryover_in: carryByCampaign.get(key) ?? 0,
        ...counts,
      };
    }));

    return new Response(JSON.stringify({ date, items, carryover_in_details: carryDetails }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("dispatch-calendar-day-report error:", msg);
    return new Response(JSON.stringify({ error: msg }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
