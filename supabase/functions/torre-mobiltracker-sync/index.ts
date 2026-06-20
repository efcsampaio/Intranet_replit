// Sync Mobiltracker → torre_telemetria_eventos / torre_performance_diaria
// Cron a cada 5 min (recomendado). Pode ser invocada manualmente.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const MOBILTRACKER_BASE = "https://api.mobiltracker.com.br";
const MT_KEY = Deno.env.get("MOBILTRACKER_API_KEY")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const mtFetch = async (path: string) => {
  const r = await fetch(`${MOBILTRACKER_BASE}${path}`, {
    headers: { Authorization: `AuthDevice ${MT_KEY}` },
  });
  if (!r.ok) throw new Error(`Mobiltracker ${path} → ${r.status} ${await r.text()}`);
  return r.json();
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supa = createClient(SUPABASE_URL, SERVICE_ROLE);
  const runStart = new Date().toISOString();
  let runId: string | null = null;

  try {
    const { data: run } = await supa
      .from("torre_sync_runs")
      .insert({ started_at: runStart, status: "running", source: "mobiltracker" })
      .select("id")
      .single();
    runId = run?.id ?? null;

    // 1) Veículos mapeados ativos
    const { data: veiculos, error: vErr } = await supa
      .from("torre_veiculos_mapeamento")
      .select("vehicle_id, nome_tecnico, user_id")
      .eq("ativo", true);
    if (vErr) throw vErr;
    const ativos = veiculos ?? [];

    let eventosInseridos = 0;
    let veiculosAtualizados = 0;

    // 2) Status de todos (1 chamada)
    let statusMap: Record<string, any> = {};
    try {
      const statusList: any[] = await mtFetch(`/trackers/status`);
      for (const s of statusList) statusMap[String(s.trackerId)] = s.status;
    } catch (e) {
      console.warn("status falhou", e);
    }

    // 3) Última posição por veículo
    for (const v of ativos) {
      try {
        const last = await mtFetch(`/trackers/${v.vehicle_id}/last-location`);
        if (last?.latitude == null || last?.time == null) continue;
        const status = statusMap[v.vehicle_id] ?? {};
        const moving = status?.MOVEMENT === "MOVING";

        const { error: insErr } = await supa
          .from("torre_telemetria_eventos")
          .upsert(
            {
              vehicle_id: v.vehicle_id,
              ts: last.time,
              lat: last.latitude,
              lng: last.longitude,
              speed_kmh: null,
              ignition: moving ? true : null,
              event_type: "last_location",
              raw: { last, status },
            },
            { onConflict: "vehicle_id,ts,event_type", ignoreDuplicates: true },
          );
        if (!insErr) {
          eventosInseridos += 1;
          veiculosAtualizados += 1;
        }
      } catch (e) {
        console.warn(`veículo ${v.vehicle_id} last-location falhou:`, (e as Error).message);
      }
    }

    // 4) Consolidação diária via day-summary (1 chamada)
    try {
      const hoje = new Date();
      const ymd = hoje.toISOString().slice(0, 10);
      const summary = await mtFetch(
        `/tracker-day-summary?start=${ymd}&end=${ymd}`,
      );
      const list = summary?.summaries ?? [];
      const byVehicle: Record<string, { nome: string; km: number; maxSpeed: number }> = {};
      for (const s of list) {
        const id = String(s.trackerId);
        let km = 0;
        let maxSpeed = 0;
        for (const d of s.trackerDaySummaries ?? []) {
          km += Number(d.virtualOdometer ?? d.distance ?? 0);
          maxSpeed = Math.max(maxSpeed, Number(d.maxSpeed ?? 0));
        }
        byVehicle[id] = { nome: s.trackerName, km, maxSpeed };
      }
      for (const v of ativos) {
        const agg = byVehicle[v.vehicle_id];
        if (!agg) continue;
        await supa.from("torre_performance_diaria").upsert(
          {
            dia: ymd,
            vehicle_id: v.vehicle_id,
            user_id: v.user_id,
            nome_tecnico: v.nome_tecnico,
            km_rodado: agg.km,
          },
          { onConflict: "dia,vehicle_id" },
        );
      }
    } catch (e) {
      console.warn("day-summary falhou:", (e as Error).message);
    }

    if (runId) {
      await supa
        .from("torre_sync_runs")
        .update({
          finished_at: new Date().toISOString(),
          status: "ok",
          eventos_lidos: ativos.length,
          eventos_inseridos: eventosInseridos,
          veiculos_atualizados: veiculosAtualizados,
        })
        .eq("id", runId);
    }

    return new Response(
      JSON.stringify({ ok: true, veiculos: ativos.length, eventosInseridos }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    const msg = (e as Error).message;
    console.error("sync error", msg);
    if (runId) {
      await supa
        .from("torre_sync_runs")
        .update({ finished_at: new Date().toISOString(), status: "error", error: msg })
        .eq("id", runId);
    }
    return new Response(JSON.stringify({ ok: false, error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
