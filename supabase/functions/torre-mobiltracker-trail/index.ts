// Importa o histórico de trilha (todas as posições do dia) de cada veículo
// mapeado em torre_veiculos_mapeamento para torre_telemetria_eventos.
// Pode ser chamado manualmente (com ?dia=YYYY-MM-DD) ou via cron horário.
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
  if (!r.ok) {
    const txt = await r.text();
    throw new Error(`Mobiltracker ${path} → ${r.status} ${txt.slice(0, 200)}`);
  }
  return r.json();
};

// Tenta múltiplos endpoints conhecidos da API Mobiltracker para histórico.
async function fetchTrail(vehicleId: string, start: string, end: string) {
  const attempts = [
    `/trackers/${vehicleId}/locations?start=${start}&end=${end}`,
    `/trackers/${vehicleId}/locations?startDate=${start}&endDate=${end}`,
    `/trackers/${vehicleId}/positions?start=${start}&end=${end}`,
    `/trackers/${vehicleId}/route?start=${start}&end=${end}`,
    `/trackers/${vehicleId}/history?start=${start}&end=${end}`,
  ];
  let lastErr: any = null;
  for (const p of attempts) {
    try {
      const data = await mtFetch(p);
      const arr = Array.isArray(data)
        ? data
        : (data?.locations ?? data?.positions ?? data?.points ?? data?.route ?? []);
      if (Array.isArray(arr)) return { endpoint: p, points: arr };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr ?? new Error("nenhum endpoint de trilha respondeu");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supa = createClient(SUPABASE_URL, SERVICE_ROLE);
  const url = new URL(req.url);
  const dia = url.searchParams.get("dia") ?? new Date().toISOString().slice(0, 10);
  const start = `${dia}T00:00:00.000Z`;
  const end = `${dia}T23:59:59.999Z`;
  const runStart = new Date().toISOString();
  let runId: string | null = null;

  try {
    const { data: run } = await supa
      .from("torre_sync_runs")
      .insert({ started_at: runStart, status: "running", source: "mobiltracker-trail" })
      .select("id")
      .single();
    runId = run?.id ?? null;

    const { data: veiculos, error: vErr } = await supa
      .from("torre_veiculos_mapeamento")
      .select("vehicle_id, nome_tecnico")
      .eq("ativo", true);
    if (vErr) throw vErr;
    const ativos = veiculos ?? [];

    let totalPontos = 0;
    let totalInseridos = 0;
    let endpointOk: string | null = null;
    const erros: Array<{ vehicle_id: string; error: string }> = [];

    for (const v of ativos) {
      try {
        const { endpoint, points } = await fetchTrail(v.vehicle_id, start, end);
        endpointOk = endpoint;
        if (!points.length) continue;
        // Sub-amostragem: 1 ponto a cada ~30s já basta para detectar paradas de 10 min
        const rows: any[] = [];
        let lastTs = 0;
        for (const p of points) {
          const tsRaw = p.time ?? p.date ?? p.timestamp ?? p.dateTime ?? p.dt;
          const lat = Number(p.latitude ?? p.lat);
          const lng = Number(p.longitude ?? p.lng ?? p.lon);
          if (!tsRaw || !isFinite(lat) || !isFinite(lng)) continue;
          const tsMs = new Date(tsRaw).getTime();
          if (tsMs - lastTs < 30_000) continue;
          lastTs = tsMs;
          const speed = Number(p.speed ?? p.velocity ?? p.speedKmh ?? 0);
          rows.push({
            vehicle_id: v.vehicle_id,
            ts: new Date(tsMs).toISOString(),
            lat,
            lng,
            speed_kmh: isFinite(speed) ? speed : null,
            ignition: speed > 0 ? true : null,
            event_type: "trail",
            raw: p,
          });
        }
        totalPontos += rows.length;
        // insert em chunks
        for (let i = 0; i < rows.length; i += 500) {
          const chunk = rows.slice(i, i + 500);
          const { error: insErr, count } = await supa
            .from("torre_telemetria_eventos")
            .upsert(chunk, {
              onConflict: "vehicle_id,ts,event_type",
              ignoreDuplicates: true,
              count: "exact",
            });
          if (insErr) throw insErr;
          totalInseridos += count ?? chunk.length;
        }
      } catch (e) {
        erros.push({ vehicle_id: v.vehicle_id, error: (e as Error).message });
      }
    }

    if (runId) {
      await supa
        .from("torre_sync_runs")
        .update({
          finished_at: new Date().toISOString(),
          status: erros.length === ativos.length ? "error" : "ok",
          eventos_lidos: totalPontos,
          eventos_inseridos: totalInseridos,
          veiculos_atualizados: ativos.length - erros.length,
          error: erros.length ? JSON.stringify(erros).slice(0, 1000) : null,
        })
        .eq("id", runId);
    }

    return new Response(
      JSON.stringify({
        ok: true,
        dia,
        endpoint: endpointOk,
        veiculos: ativos.length,
        pontos: totalPontos,
        inseridos: totalInseridos,
        erros,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    const msg = (e as Error).message;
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
