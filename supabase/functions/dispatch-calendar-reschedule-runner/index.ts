// dispatch-calendar-reschedule-runner
// Popula dispatch_calendar_lead_carryover com base em dispatch_calendar_reschedule_rules.
// NÃO chama IXC — só lê tabelas de outreach que a própria fila já mantém.
// Uso:
//   POST { "date": "YYYY-MM-DD" }   → processa 1 dia (default: ontem SP)
//   POST { "from": "YYYY-MM-DD", "to": "YYYY-MM-DD" }  → backfill
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type Rule = {
  id: string;
  campaign_key: string;
  trigger: "sem_interacao" | "interagiu_sem_conversao" | "falha_temp";
  offset_days: number;
  max_retries: number;
  target_mailling: string | null;
  active: boolean;
};

function spDayRange(dateISO: string) {
  return {
    start: new Date(`${dateISO}T00:00:00-03:00`).toISOString(),
    end:   new Date(`${dateISO}T23:59:59.999-03:00`).toISOString(),
  };
}
function addDaysISO(dateISO: string, days: number) {
  const d = new Date(`${dateISO}T12:00:00-03:00`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function yesterdaySP() {
  const now = new Date();
  const sp = new Date(now.getTime() - 3 * 3600_000);
  sp.setUTCDate(sp.getUTCDate() - 1);
  return sp.toISOString().slice(0, 10);
}

async function runRenovIA(admin: any, rule: Rule, dateISO: string) {
  const { start, end } = spDayRange(dateISO);
  const { data, error } = await admin
    .from("renovacao_outreach")
    .select("ixc_contrato_id, ixc_cliente_id, phone, replied_at, button_clicked, attempt")
    .gte("sent_at", start).lte("sent_at", end);
  if (error) throw error;
  return (data ?? []).filter((r: any) => {
    if ((r.attempt ?? 1) >= (rule.max_retries + 1)) return false;
    if (rule.trigger === "sem_interacao") return !r.replied_at;
    if (rule.trigger === "interagiu_sem_conversao") return !!r.replied_at && r.button_clicked !== "renovou";
    return false;
  }).map((r: any) => ({ ixc_contract_id: r.ixc_contrato_id, ixc_client_id: r.ixc_cliente_id, phone: r.phone }));
}

async function runLembreteD1(admin: any, rule: Rule, dateISO: string) {
  const { start, end } = spDayRange(dateISO);
  // Alvos com outreach no dia + sem PIX pago + sem clique em PIX
  const { data: outs, error } = await admin
    .from("lembrete_vencimento_outreach")
    .select("alvo_id, ixc_contract_id, ixc_client_id, phone, wa_message_id")
    .gte("created_at", start).lte("created_at", end)
    .not("wa_message_id", "is", null);
  if (error) throw error;
  const rows = (outs ?? []) as any[];
  if (!rows.length) return [];
  const alvoIds = Array.from(new Set(rows.map(r => r.alvo_id).filter(Boolean)));
  const info = new Map<string, any>();
  const CHUNK = 300;
  for (let i = 0; i < alvoIds.length; i += CHUNK) {
    const slice = alvoIds.slice(i, i + CHUNK);
    const { data } = await admin
      .from("lembrete_vencimento_alvo")
      .select("id, motivo_encerramento, pix_pago_confirmed_at")
      .in("id", slice);
    for (const a of (data ?? []) as any[]) info.set(a.id, a);
  }
  return rows.filter((r: any) => {
    const a = info.get(r.alvo_id);
    if (!a) return true;
    if (a.pix_pago_confirmed_at) return false;
    if (a.motivo_encerramento === "cliente_solicitou_pix") return false;
    if (rule.trigger === "sem_interacao") return !a.motivo_encerramento;
    return false;
  }).map((r: any) => ({ ixc_contract_id: r.ixc_contract_id, ixc_client_id: r.ixc_client_id, phone: r.phone }));
}

async function runSorte(admin: any, rule: Rule, dateISO: string) {
  // Mesma tabela alvo (lembrete_vencimento_alvo) — reaproveita a lógica
  const { start, end } = spDayRange(dateISO);
  const { data: outs, error } = await admin
    .from("lembrete_sorte_ultima_chamada_outreach")
    .select("alvo_id, ixc_contract_id, ixc_client_id, phone, wa_message_id")
    .gte("created_at", start).lte("created_at", end)
    .not("wa_message_id", "is", null);
  if (error) throw error;
  const rows = (outs ?? []) as any[];
  if (!rows.length) return [];
  const alvoIds = Array.from(new Set(rows.map(r => r.alvo_id).filter(Boolean)));
  const info = new Map<string, any>();
  const CHUNK = 300;
  for (let i = 0; i < alvoIds.length; i += CHUNK) {
    const slice = alvoIds.slice(i, i + CHUNK);
    const { data } = await admin
      .from("lembrete_vencimento_alvo")
      .select("id, motivo_encerramento, pix_pago_confirmed_at")
      .in("id", slice);
    for (const a of (data ?? []) as any[]) info.set(a.id, a);
  }
  return rows.filter((r: any) => {
    const a = info.get(r.alvo_id);
    if (!a) return true;
    if (a.pix_pago_confirmed_at) return false;
    if (a.motivo_encerramento === "cliente_solicitou_pix") return false;
    if (rule.trigger === "sem_interacao") return !a.motivo_encerramento;
    return false;
  }).map((r: any) => ({ ixc_contract_id: r.ixc_contract_id, ixc_client_id: r.ixc_client_id, phone: r.phone }));
}

async function runK2Cob(admin: any, rule: Rule, dateISO: string) {
  const { start, end } = spDayRange(dateISO);
  const { data: outs, error } = await admin
    .from("k2cob_outreach")
    .select("ixc_contract_id, ixc_client_id, conversation_id, replied_at")
    .gte("sent_at", start).lte("sent_at", end);
  if (error) throw error;
  const rows = (outs ?? []) as any[];
  if (!rows.length) return [];
  const convIds = Array.from(new Set(rows.map(r => r.conversation_id).filter(Boolean)));
  const paidConv = new Set<string>();
  if (convIds.length) {
    const CHUNK = 300;
    for (let i = 0; i < convIds.length; i += CHUNK) {
      const slice = convIds.slice(i, i + CHUNK);
      const { data } = await admin
        .from("k2cob_conversations")
        .select("id, payment_confirmed_at")
        .in("id", slice)
        .not("payment_confirmed_at", "is", null);
      for (const c of (data ?? []) as any[]) paidConv.add(c.id);
    }
  }
  return rows.filter((r: any) => {
    if (r.conversation_id && paidConv.has(r.conversation_id)) return false;
    if (rule.trigger === "sem_interacao") return !r.replied_at;
    return false;
  }).map((r: any) => ({ ixc_contract_id: r.ixc_contract_id, ixc_client_id: r.ixc_client_id }));
}

async function processDay(admin: any, dateISO: string, rules: Rule[]) {
  const summary: any[] = [];
  for (const rule of rules) {
    if (!rule.active) continue;
    let leads: any[] = [];
    try {
      if (rule.campaign_key === "renov_ia") leads = await runRenovIA(admin, rule, dateISO);
      else if (rule.campaign_key === "lembrete_d1") leads = await runLembreteD1(admin, rule, dateISO);
      else if (rule.campaign_key === "sorte_ultima_chamada") leads = await runSorte(admin, rule, dateISO);
      else if (rule.campaign_key === "k2cob_d1_d7") leads = await runK2Cob(admin, rule, dateISO);
      else { summary.push({ campaign: rule.campaign_key, trigger: rule.trigger, skipped: "no_handler" }); continue; }
    } catch (e) {
      summary.push({ campaign: rule.campaign_key, trigger: rule.trigger, error: String((e as any)?.message ?? e) });
      continue;
    }

    const toDate = addDaysISO(dateISO, rule.offset_days);

    // Limpa carryover anterior desta origem+trigger para evitar duplicidade em reruns
    await admin
      .from("dispatch_calendar_lead_carryover")
      .delete()
      .eq("campaign_key", rule.campaign_key)
      .eq("from_date", dateISO)
      .eq("to_date", toDate)
      .eq("reason", rule.trigger);

    if (!leads.length) {
      summary.push({ campaign: rule.campaign_key, trigger: rule.trigger, from: dateISO, to: toDate, inserted: 0 });
      continue;
    }

    const payload = leads.map((l) => ({
      campaign_key: rule.campaign_key,
      from_date: dateISO,
      to_date: toDate,
      reason: rule.trigger,
      mailling: rule.target_mailling,
      lead_ref: l,
    }));

    // insere em lotes
    let inserted = 0;
    const CHUNK = 500;
    for (let i = 0; i < payload.length; i += CHUNK) {
      const slice = payload.slice(i, i + CHUNK);
      const { error } = await admin.from("dispatch_calendar_lead_carryover").insert(slice);
      if (error) { summary.push({ campaign: rule.campaign_key, trigger: rule.trigger, error: error.message, inserted }); break; }
      inserted += slice.length;
    }
    summary.push({ campaign: rule.campaign_key, trigger: rule.trigger, from: dateISO, to: toDate, inserted });
  }
  return summary;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    let body: any = {};
    try { body = await req.json(); } catch { /* opcional */ }

    let dates: string[] = [];
    if (body?.from && body?.to) {
      let cur = body.from;
      while (cur <= body.to) { dates.push(cur); cur = addDaysISO(cur, 1); }
    } else {
      dates = [body?.date ?? yesterdaySP()];
    }

    const { data: rules, error: rerr } = await admin
      .from("dispatch_calendar_reschedule_rules")
      .select("*")
      .eq("active", true);
    if (rerr) throw rerr;

    const results: any[] = [];
    for (const d of dates) {
      const items = await processDay(admin, d, (rules ?? []) as Rule[]);
      results.push({ date: d, items });
    }

    return new Response(JSON.stringify({ ok: true, results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("dispatch-calendar-reschedule-runner error:", msg);
    return new Response(JSON.stringify({ error: msg }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
