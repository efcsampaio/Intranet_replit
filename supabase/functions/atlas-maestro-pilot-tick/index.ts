// atlas-maestro-pilot-tick — cron: dispara próximo lote das campanhas em piloto ativas.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function getSaoPauloDateTime() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  }).formatToParts(new Date());
  const pick = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return {
    date: `${pick("year")}-${pick("month")}-${pick("day")}`,
    time: `${pick("hour")}:${pick("minute")}:${pick("second")}`,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    // GUARDA GLOBAL: nunca disparar Atlas piloto fora da janela do calendário.
    const nowSP = getSaoPauloDateTime();
    const { data: sched } = await admin
      .from("dispatch_calendar_schedule")
      .select("window_start, window_end, status")
      .eq("campaign_key", "atlas_piloto")
      .eq("scheduled_date", nowSP.date)
      .maybeSingle();
    if (!sched) {
      return new Response(JSON.stringify({ ok: true, skipped: "no_schedule_for_today" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (sched.status && !["planned", "running"].includes(sched.status)) {
      return new Response(JSON.stringify({ ok: true, skipped: `calendar_status=${sched.status}` }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const start = String(sched.window_start ?? "09:00:00");
    const end = String(sched.window_end ?? "18:00:00");
    if (nowSP.time < start) {
      return new Response(JSON.stringify({ ok: true, skipped: `before_window_${start}`, now: nowSP.time }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (nowSP.time > end) {
      return new Response(JSON.stringify({ ok: true, skipped: `after_window_${end}`, now: nowSP.time }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: campaigns } = await admin
      .from("atlas_campaigns")
      .select("id, batch_interval_minutes, last_batch_at, status, pilot_mode")
      .eq("pilot_mode", true)
      .in("status", ["ready", "running"]);


    const now = Date.now();
    const dispatched: string[] = [];
    for (const c of (campaigns ?? []) as any[]) {
      const interval = (c.batch_interval_minutes ?? 10) * 60 * 1000;
      const last = c.last_batch_at ? new Date(c.last_batch_at).getTime() : 0;
      if (now - last < interval && c.status === "running") continue;
      const res = await fetch(`${SUPABASE_URL}/functions/v1/atlas-maestro-pilot-dispatch-batch`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${SERVICE_ROLE}`,
        },
        body: JSON.stringify({ campaign_id: c.id }),
      });
      await res.text();
      dispatched.push(c.id);
    }

    return new Response(JSON.stringify({ ok: true, dispatched }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
