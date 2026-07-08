// dispatch-calendar-day-report
// Retorna métricas do dia por campanha, agregando das tabelas de outreach existentes.
// Nunca consulta o IXC — usa apenas o estado que a própria fila já rastreia.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type CampaignKey =
  | "renov_ia" | "lembrete_d1" | "k2cob_d1_d7"
  | "sorte_ultima_chamada" | "retencao_final" | "winback";

const KEYS: CampaignKey[] = [
  "renov_ia", "lembrete_d1", "k2cob_d1_d7", "sorte_ultima_chamada", "retencao_final", "winback",
];

function dayRange(dateISO: string) {
  // Interpreta a data como dia em America/Sao_Paulo (UTC-3).
  const start = new Date(`${dateISO}T00:00:00-03:00`).toISOString();
  const end = new Date(`${dateISO}T23:59:59.999-03:00`).toISOString();
  return { start, end };
}

async function countRenovIA(admin: any, dateISO: string) {
  const { start, end } = dayRange(dateISO);
  const base = admin.from("renovacao_outreach").select("id", { count: "exact", head: true }).gte("sent_at", start).lte("sent_at", end);
  const [{ count: sent = 0 }, failed, interagiu, success] = await Promise.all([
    base,
    admin.from("renovacao_outreach").select("id", { count: "exact", head: true }).gte("sent_at", start).lte("sent_at", end).eq("status", "failed"),
    admin.from("renovacao_outreach").select("id", { count: "exact", head: true }).gte("sent_at", start).lte("sent_at", end).not("replied_at", "is", null),
    admin.from("renovacao_outreach").select("id", { count: "exact", head: true }).gte("sent_at", start).lte("sent_at", end).eq("button_clicked", "renovou"),
  ]);
  return { sent: sent ?? 0, failed: failed.count ?? 0, interagiu: interagiu.count ?? 0, success: success.count ?? 0 };
}

async function countLembreteD1(admin: any, dateISO: string) {
  const { start, end } = dayRange(dateISO);
  const [sent, failed] = await Promise.all([
    admin.from("lembrete_vencimento_outreach").select("id", { count: "exact", head: true }).gte("created_at", start).lte("created_at", end),
    admin.from("lembrete_vencimento_outreach").select("id", { count: "exact", head: true }).gte("created_at", start).lte("created_at", end).in("wa_status", ["failed", "error"]),
  ]);
  return { sent: sent.count ?? 0, failed: failed.count ?? 0, interagiu: 0, success: 0 };
}

async function countK2Cob(admin: any, dateISO: string) {
  const { start, end } = dayRange(dateISO);
  const [sent, replied] = await Promise.all([
    admin.from("k2cob_outreach").select("id", { count: "exact", head: true }).gte("sent_at", start).lte("sent_at", end),
    admin.from("k2cob_outreach").select("id", { count: "exact", head: true }).gte("sent_at", start).lte("sent_at", end).not("replied_at", "is", null),
  ]);
  // sucesso = pagamento confirmado no mesmo dia — best effort via k2cob_payment_checks
  let success = 0;
  try {
    const { count } = await admin.from("k2cob_payment_checks").select("id", { count: "exact", head: true }).gte("checked_at", start).lte("checked_at", end).eq("paid", true);
    success = count ?? 0;
  } catch {/* tabela pode não ter coluna paid — ignora */}
  return { sent: sent.count ?? 0, failed: 0, interagiu: replied.count ?? 0, success };
}

async function countSorte(admin: any, dateISO: string) {
  const { start, end } = dayRange(dateISO);
  const [sent, failed] = await Promise.all([
    admin.from("lembrete_sorte_ultima_chamada_outreach").select("id", { count: "exact", head: true }).gte("created_at", start).lte("created_at", end),
    admin.from("lembrete_sorte_ultima_chamada_outreach").select("id", { count: "exact", head: true }).gte("created_at", start).lte("created_at", end).in("wa_status", ["failed", "error"]),
  ]);
  return { sent: sent.count ?? 0, failed: failed.count ?? 0, interagiu: 0, success: 0 };
}

async function countGeneric(_admin: any, _dateISO: string) {
  return { sent: 0, failed: 0, interagiu: 0, success: 0 };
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
      let counts;
      try {
        if (key === "renov_ia") counts = await countRenovIA(admin, date);
        else if (key === "lembrete_d1") counts = await countLembreteD1(admin, date);
        else if (key === "k2cob_d1_d7") counts = await countK2Cob(admin, date);
        else if (key === "sorte_ultima_chamada") counts = await countSorte(admin, date);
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
