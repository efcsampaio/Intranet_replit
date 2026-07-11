// renov-ia-calendar-runner
// Orquestrador diário do Renov_IA baseado em dispatch_calendar_schedule.
//
// Executa a cada 30 min em horário comercial:
//   1) Lê a linha do dia para campaign_key='renov_ia'.
//   2) Faz parse do campo `notes` para extrair segmentos (plano_group + kind + qty).
//   3) Conta quantas mensagens já saíram hoje (renovacao_outreach).
//   4) Se restou espaço no cap, dispara o próximo segmento pendente:
//        - kind=1a  → renovacao-bulk-pilot   (com plano_nome[]  do grupo)
//        - kind=2a  → renovacao-ai-segunda-chamada
//   5) Cada rodada dispara no máx. 100 msgs para diluir carga; múltiplas
//      rodadas por hora somam até o cap do dia.
//
// Segurança: aceita apenas x-cron-secret. Nunca é chamado direto por UI.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BATCH_LIMIT = 100; // por rodada
const HARD_CAP_DAY = 800; // guardrail global

type Kind = "1a" | "2a";
type PlanGroup = "100_PLUS" | "100_MEGAS" | "200_PLUS" | "300" | "40_90";

interface Segment {
  plan_group: PlanGroup;
  kind: Kind;
  qty: number;
}

// Nomes exatos em contratos_renovacao.plano_nome
const PLAN_NAMES: Record<PlanGroup, string[]> = {
  "100_PLUS":  ["100 MEGAS PLUS"],
  "100_MEGAS": ["100 MEGAS"],
  "200_PLUS":  ["200 MEGAS PLUS", "200 MEGAS"],
  "300":       ["300 MEGAS"],
  "40_90":     ["40 MEGAS", "90 MEGAS ARGO"],
};

function detectPlanGroup(text: string): PlanGroup | null {
  const t = text.toUpperCase();
  if (/200\s*PLUS|200\s*MEGAS\s*PLUS|200\s*MEGAS/.test(t)) return "200_PLUS";
  if (/100\s*PLUS|100\s*MEGAS\s*PLUS/.test(t)) return "100_PLUS";
  if (/100\s*MEGAS/.test(t)) return "100_MEGAS";
  if (/300\s*MEGAS|300\s*PLUS/.test(t)) return "300";
  if (/40\+90|40\s*MEGAS|90\s*MEGAS\s*ARGO|90\s*ARGO|ARGO/.test(t)) return "40_90";
  return null;
}

function detectKind(text: string): Kind | null {
  if (/2\s*ª|2a\b|segunda\s+chamada|SEGUNDA CHAMADA/i.test(text)) return "2a";
  if (/1\s*ª|1a\b|primeira|1ª CHAMADA|1A CHAMADA/i.test(text)) return "1a";
  // "Retomada" = nova 1ª chamada
  if (/retomada|retomar/i.test(text)) return "1a";
  return null;
}

// Parse do notes. Estratégia simples: quebrar por "+", detectar plano+kind+qty
// em cada segmento. Se qty não achado, usa 0 e a rodada ignora.
function parseNotes(notes: string | null | undefined): Segment[] {
  if (!notes) return [];
  const parts = notes.split(/\s\+\s|(?<!\d)\+(?!\d)/);
  const out: Segment[] = [];
  for (const raw of parts) {
    const seg = raw.trim();
    if (!seg) continue;
    const plan = detectPlanGroup(seg);
    const kind = detectKind(seg);
    // qty: primeiro número entre parênteses OU número solto após "resto" / "cohort"
    let qty = 0;
    const m = seg.match(/\((\d{2,5})(?:\/\d{2,5})?\)/);
    if (m) qty = Number(m[1]);
    else {
      const m2 = seg.match(/\b(\d{2,5})\b/);
      if (m2) qty = Number(m2[1]);
    }
    if (plan && kind && qty > 0) out.push({ plan_group: plan, kind, qty });
  }
  return out;
}

async function callFn(url: string, secret: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-cron-secret": secret, "Authorization": `Bearer ${secret}` },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  try { return { status: res.status, data: JSON.parse(text) }; }
  catch { return { status: res.status, data: text }; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  const headerCron = req.headers.get("x-cron-secret") || "";
  let cronSecret = "";
  try {
    const { data } = await admin.rpc("get_renov_cron_secret");
    if (data) cronSecret = String(data);
  } catch (_) {}
  if (!cronSecret || headerCron !== cronSecret) {
    // aceita também body.trigger=manual+role check? Mantido estrito.
    return new Response(JSON.stringify({ error: "forbidden" }), {
      status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const body = await req.json().catch(() => ({} as any));
  const dryRun = body?.dry_run === true;
  const forceDate: string | null = body?.date ?? null;

  // Data SP (America/Sao_Paulo) — evita drift UTC
  const nowSp = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  const y = nowSp.getFullYear();
  const m = String(nowSp.getMonth() + 1).padStart(2, "0");
  const d = String(nowSp.getDate()).padStart(2, "0");
  const today = forceDate ?? `${y}-${m}-${d}`;
  const hourSp = nowSp.getHours();
  const dowSp = nowSp.getDay();
  const inWindow = dowSp >= 1 && dowSp <= 6 && hourSp >= 9 && hourSp < 18;

  const { data: row, error: rowErr } = await admin
    .from("dispatch_calendar_schedule")
    .select("id, cap, notes, status, scheduled_date")
    .eq("campaign_key", "renov_ia")
    .eq("scheduled_date", today)
    .maybeSingle();

  if (rowErr) {
    return new Response(JSON.stringify({ error: rowErr.message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  if (!row) {
    return new Response(JSON.stringify({ ok: true, skipped: "no_schedule_today", today }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  if (!inWindow && !dryRun) {
    return new Response(JSON.stringify({ ok: true, skipped: "outside_window", today, hourSp, dowSp }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const capDay = Math.min(row.cap ?? 0, HARD_CAP_DAY);
  const segments = parseNotes(row.notes);

  // Contagem do dia — todos os disparos Cecilia (sent) desde 00:00 SP
  const startSp = new Date(`${today}T00:00:00-03:00`).toISOString();
  const { data: enviadosHoje } = await admin
    .from("renovacao_outreach")
    .select("template_name, status", { count: "exact" })
    .eq("persona", "Cecilia")
    .eq("status", "sent")
    .gte("sent_at", startSp);
  const sentToday = enviadosHoje?.length ?? 0;
  const sent1a = (enviadosHoje ?? []).filter((r: any) => r.template_name === "renovacao_presente_mega_v1").length;
  const sent2a = (enviadosHoje ?? []).filter((r: any) => r.template_name === "renovacao_segunda_chamada_v1").length;

  const remainingDay = Math.max(0, capDay - sentToday);

  // Deriva quantos ainda faltam por segmento (kind agregado por 1a/2a).
  const target1a = segments.filter(s => s.kind === "1a").reduce((a, s) => a + s.qty, 0);
  const target2a = segments.filter(s => s.kind === "2a").reduce((a, s) => a + s.qty, 0);
  const pending1a = Math.max(0, target1a - sent1a);
  const pending2a = Math.max(0, target2a - sent2a);

  // Prioriza 2ª chamada (janela 24h-7d é apertada), depois 1ª.
  const actions: Array<{ kind: Kind; qty: number; plan_groups: PlanGroup[] }> = [];
  if (remainingDay > 0 && pending2a > 0) {
    const qty = Math.min(BATCH_LIMIT, pending2a, remainingDay);
    actions.push({ kind: "2a", qty, plan_groups: [] }); // 2ª chamada pega da fila natural
  }
  const afterAction1 = remainingDay - (actions[0]?.qty ?? 0);
  if (afterAction1 > 0 && pending1a > 0) {
    const groups1a = Array.from(new Set(
      segments.filter(s => s.kind === "1a").map(s => s.plan_group),
    ));
    const qty = Math.min(BATCH_LIMIT, pending1a, afterAction1);
    actions.push({ kind: "1a", qty, plan_groups: groups1a });
  }

  const summary = {
    ok: true,
    date: today,
    schedule_id: row.id,
    cap_day: capDay,
    sent_today: sentToday,
    sent_1a: sent1a,
    sent_2a: sent2a,
    target_1a: target1a,
    target_2a: target2a,
    pending_1a: pending1a,
    pending_2a: pending2a,
    remaining_day: remainingDay,
    segments,
    actions,
    dry_run: dryRun,
    dispatch_results: [] as any[],
  };

  if (dryRun) {
    return new Response(JSON.stringify(summary), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Marca schedule como running
  if (row.status === "planned") {
    await admin.from("dispatch_calendar_schedule").update({ status: "running" }).eq("id", row.id);
  }

  for (const act of actions) {
    if (act.kind === "1a") {
      const planos = act.plan_groups.flatMap(g => PLAN_NAMES[g]);
      const r = await callFn(
        `${SUPABASE_URL}/functions/v1/renovacao-bulk-pilot`,
        cronSecret,
        {
          plano_nome: planos,
          limit: act.qty,
          throttle_ms: 3000,
          include_recycled: true,
          _bot_source: "calendar-runner",
        },
      );
      summary.dispatch_results.push({ kind: "1a", planos, qty: act.qty, response: r.data });
    } else {
      const r = await callFn(
        `${SUPABASE_URL}/functions/v1/renovacao-ai-segunda-chamada`,
        cronSecret,
        {
          limit: act.qty,
          _bot_source: "calendar-runner",
        },
      );
      summary.dispatch_results.push({ kind: "2a", qty: act.qty, response: r.data });
    }
  }

  // Se tudo bateu no target do dia, marca done
  const doneAll = (pending1a - (actions.find(a => a.kind === "1a")?.qty ?? 0)) <= 0
               && (pending2a - (actions.find(a => a.kind === "2a")?.qty ?? 0)) <= 0;
  if (doneAll) {
    await admin.from("dispatch_calendar_schedule").update({ status: "done" }).eq("id", row.id);

    // Cool-down automático 60d: para cada plan_group processado hoje, verifica
    // se ainda existem contratos elegíveis não alcançados (sem outreach nos
    // últimos 60d). Se sim, agenda retomada 60 dias à frente.
    try {
      const groupsHoje = Array.from(new Set(segments.map(s => s.plan_group)));
      for (const g of groupsHoje) {
        const planos = PLAN_NAMES[g];
        // Conta contratos elegíveis do grupo que nunca receberam Cecilia (proxy simples)
        const { count: leftover } = await admin
          .from("contratos_renovacao")
          .select("id", { count: "exact", head: true })
          .in("plano_nome", planos)
          .eq("status_contrato", "ativo")
          .is("renovado_em", null);

        if ((leftover ?? 0) > 0) {
          // já enviados a algum contato desses planos nos últimos 60d
          const cutoff = new Date();
          cutoff.setDate(cutoff.getDate() - 60);
          const { data: recentes } = await admin
            .from("renovacao_outreach")
            .select("ixc_contrato_id")
            .eq("persona", "Cecilia")
            .gte("sent_at", cutoff.toISOString())
            .limit(50000);
          const alreadyReached = new Set((recentes ?? []).map((r: any) => r.ixc_contrato_id));
          const notReached = Math.max(0, (leftover ?? 0) - alreadyReached.size);
          if (notReached > 0) {
            const future = new Date(`${today}T00:00:00-03:00`);
            future.setDate(future.getDate() + 60);
            const iso = future.toISOString().slice(0, 10);
            await admin.from("dispatch_calendar_schedule").upsert({
              campaign_key: "renov_ia",
              scheduled_date: iso,
              cap: Math.min(HARD_CAP_DAY, notReached),
              window_start: "10:00",
              window_end: "17:00",
              status: "planned",
              auto_generated: true,
              notes: `Cool-down 60d automático — ${g} (${notReached} restantes de ${today}). 1ª chamada.`,
            }, { onConflict: "campaign_key,scheduled_date" });
            summary.dispatch_results.push({ cooldown_60d: { plan_group: g, iso, qty: notReached } });
          }
        }
      }
    } catch (e) {
      summary.dispatch_results.push({ cooldown_error: String(e) });
    }
  }

  return new Response(JSON.stringify(summary), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
