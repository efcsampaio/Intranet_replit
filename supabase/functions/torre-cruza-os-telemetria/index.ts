// Cruza OS finalizadas no IXC × telemetria Mobiltracker.
// Para cada técnico mapeado, identifica "paradas" do veículo no dia e tenta
// casar com endereços (lat/lng) das OS finalizadas atribuídas a ele.
// Atualiza torre_performance_diaria com os_concluidas, paradas_qtd,
// almoco_minutos, ociosidade_minutos, tempo_medio_os_min, aderencia_rota_pct.
//
// Query params:
//   ?date=YYYY-MM-DD   (default hoje, TZ America/Sao_Paulo)
//   ?stop_min=10       (minutos mínimos parado pra contar uma parada)
//   ?radius_m=80       (raio em metros pra casar parada com endereço da OS)
//   ?vehicle_id=...    (opcional, processa só 1 veículo — debug)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";
const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

async function ixcRequest(endpoint: string, payload: Record<string, unknown>, listAll = true) {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${btoa(IXC_TOKEN)}`,
  };
  if (listAll) headers["ixcsoft"] = "listar";
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) {
    params.append(k, typeof v === "string" ? v : JSON.stringify(v));
  }
  const r = await fetch(`${IXC_BASE_URL}/${endpoint}`, { method: "POST", headers, body: params.toString() });
  const text = await r.text();
  if (!r.ok) throw new Error(`IXC ${endpoint} ${r.status}: ${text.slice(0, 300)}`);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`IXC ${endpoint} non-json (HTTP ${r.status}): ${text.slice(0, 400)}`);
  }
}

// Haversine — distância em metros
function distM(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

// Data YMD em America/Sao_Paulo
function todayYMD_SP(): string {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
  return fmt.format(new Date());
}

type Stop = { startTs: string; endTs: string; lat: number; lng: number; minutes: number };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const url = new URL(req.url);
  const dia = url.searchParams.get("date") || todayYMD_SP();
  const STOP_MIN = Math.max(2, Number(url.searchParams.get("stop_min") || 10));
  const RADIUS_M = Math.max(20, Number(url.searchParams.get("radius_m") || 80));
  const RADIUS_CLUSTER_M = 50; // mesmo "ponto" de parada se ficou nesse raio
  const onlyVehicle = url.searchParams.get("vehicle_id");

  const supa = createClient(SUPABASE_URL, SERVICE_ROLE);

  try {
    // 1) Veículos ativos (não exige mais ixc_funcionario_id — vamos casar por nome)
    let vq = supa
      .from("torre_veiculos_mapeamento")
      .select("vehicle_id, nome_tecnico, user_id, ixc_funcionario_id")
      .eq("ativo", true);
    if (onlyVehicle) vq = vq.eq("vehicle_id", onlyVehicle);
    const { data: veiculos, error: vErr } = await vq;
    if (vErr) throw vErr;

    const dayStartIso = `${dia}T00:00:00-03:00`;
    const dayEndIso = `${dia}T23:59:59-03:00`;

    // helpers de normalização de nome
    const normalize = (s: string) =>
      (s ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase()
        .replace(/[^A-Z0-9 ]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    const nameFromVehicle = (s: string) => normalize(String(s ?? "").split(" - ").slice(-1)[0] ?? "");

    // 1.5) Busca TODAS as OS do dia 1x (paginado)
    const allOsDia: any[] = [];
    {
      let page = 1;
      while (true) {
        const r = await ixcRequest("su_oss_chamado", {
          qtype: "su_oss_chamado.data_fechamento",
          query: dia,
          oper: "L",
          page: String(page),
          rp: "500",
          sortname: "su_oss_chamado.id",
          sortorder: "desc",
        });
        const list: any[] = Array.isArray(r?.registros) ? r.registros : [];
        allOsDia.push(...list);
        if (list.length < 500) break;
        page += 1;
        if (page > 10) break;
      }
    }
    const osFinalizadas = allOsDia.filter((o) => {
      if (String(o.status ?? "").toUpperCase() !== "F") return false;
      const d = String(o.data_fechamento ?? o.data_final ?? "").slice(0, 10);
      return d === dia;
    });
    const osPorTecnico: Record<string, any[]> = {};
    for (const o of osFinalizadas) {
      const tid = String(o.id_tecnico ?? o.id_responsavel_tecnico ?? o.id_responsavel ?? o.id_funcionario ?? "");
      if (!tid) continue;
      (osPorTecnico[tid] ??= []).push(o);
    }

    // 1.6) Resolve nome do funcionario pra cada id_tecnico distinto
    const tecnicoNome: Record<string, string> = {};
    await Promise.all(Object.keys(osPorTecnico).map(async (tid) => {
      try {
        const r = await ixcRequest("funcionarios", { qtype: "funcionarios.id", query: tid, oper: "=", page: "1", rp: "1" });
        const f = r?.registros?.[0];
        tecnicoNome[tid] = normalize(f?.funcionario ?? f?.nome ?? "");
      } catch { /* ignore */ }
    }));

    // 1.7) Casa veículos por nome com id_tecnico
    const vehicleToTid: Record<string, string> = {};
    for (const v of veiculos ?? []) {
      const tokens = nameFromVehicle(v.nome_tecnico ?? "").split(" ").filter((t) => t.length >= 3);
      if (tokens.length === 0) continue;
      const hits = Object.entries(tecnicoNome).filter(([, name]) => tokens.every((t) => name.includes(t)));
      if (hits.length === 1) vehicleToTid[v.vehicle_id] = hits[0][0];
    }

    const result: any[] = [];

    for (const v of veiculos ?? []) {
      const detail: any = { vehicle_id: v.vehicle_id, nome_tecnico: v.nome_tecnico };
      const tid = vehicleToTid[v.vehicle_id];
      const osList: any[] = tid ? (osPorTecnico[tid] ?? []) : [];
      detail.tecnico_id_ixc = tid ?? null;
      detail.os_total = osList.length;




      // 3) Coordenadas dos clientes das OS (clientes_geolocalizacao)
      const clientIds = [...new Set(osList.map((o) => String(o.id_cliente ?? "")).filter(Boolean))];
      const clientCoords: Record<string, { lat: number; lng: number }> = {};
      if (clientIds.length) {
        const { data: geo } = await supa
          .from("clientes_geolocalizacao")
          .select("id_cliente, latitude, longitude")
          .in("id_cliente", clientIds.map(Number))
          .not("latitude", "is", null);
        for (const g of geo ?? []) {
          if (g.latitude != null && g.longitude != null) {
            clientCoords[String(g.id_cliente)] = { lat: Number(g.latitude), lng: Number(g.longitude) };
          }
        }
      }
      detail.os_com_coord = Object.keys(clientCoords).length;

      // 4) Telemetria do veículo no dia
      const { data: pts } = await supa
        .from("torre_telemetria_eventos")
        .select("ts, lat, lng")
        .eq("vehicle_id", v.vehicle_id)
        .gte("ts", dayStartIso)
        .lte("ts", dayEndIso)
        .order("ts", { ascending: true });
      const points = (pts ?? []).filter((p) => p.lat != null && p.lng != null);
      detail.telemetria_pontos = points.length;

      if (points.length < 2) {
        result.push(detail);
        continue;
      }

      // 5) Detecta paradas — agrupa pontos consecutivos dentro de RADIUS_CLUSTER_M
      const stops: Stop[] = [];
      let cluster: typeof points = [points[0]];
      const flush = () => {
        if (cluster.length < 2) return;
        const t0 = new Date(cluster[0].ts).getTime();
        const t1 = new Date(cluster[cluster.length - 1].ts).getTime();
        const mins = (t1 - t0) / 60000;
        if (mins >= STOP_MIN) {
          const lat = cluster.reduce((s, p) => s + Number(p.lat), 0) / cluster.length;
          const lng = cluster.reduce((s, p) => s + Number(p.lng), 0) / cluster.length;
          stops.push({ startTs: cluster[0].ts, endTs: cluster[cluster.length - 1].ts, lat, lng, minutes: Math.round(mins) });
        }
      };
      for (let i = 1; i < points.length; i++) {
        const ref = cluster[0];
        const d = distM(Number(ref.lat), Number(ref.lng), Number(points[i].lat), Number(points[i].lng));
        if (d <= RADIUS_CLUSTER_M) {
          cluster.push(points[i]);
        } else {
          flush();
          cluster = [points[i]];
        }
      }
      flush();
      detail.paradas = stops.length;

      // 6) Casa paradas × endereços das OS
      const osIds = Object.keys(clientCoords);
      const osMatched = new Set<string>();
      const matchedStopIdx = new Set<number>();
      stops.forEach((s, idx) => {
        for (const cid of osIds) {
          const c = clientCoords[cid];
          if (distM(s.lat, s.lng, c.lat, c.lng) <= RADIUS_M) {
            osMatched.add(cid);
            matchedStopIdx.add(idx);
          }
        }
      });
      const osConcluidas = osMatched.size;
      detail.os_in_loco = osConcluidas;

      // 7) Almoço = maior parada entre 11:00 e 14:00 (TZ SP)
      let almocoMin = 0;
      const lunchIdx = new Set<number>();
      stops.forEach((s, idx) => {
        const hour = new Date(s.startTs).toLocaleString("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false });
        const h = Number(hour);
        if (h >= 11 && h < 14 && s.minutes > almocoMin) {
          almocoMin = s.minutes;
        }
      });
      // marca como almoço a maior parada nesse intervalo
      if (almocoMin > 0) {
        let bestIdx = -1;
        stops.forEach((s, idx) => {
          const hour = new Date(s.startTs).toLocaleString("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false });
          const h = Number(hour);
          if (h >= 11 && h < 14 && s.minutes === almocoMin && bestIdx === -1) bestIdx = idx;
        });
        if (bestIdx >= 0) lunchIdx.add(bestIdx);
      }

      // 8) Ociosidade = paradas não casadas e que não são almoço
      let ociosoMin = 0;
      stops.forEach((s, idx) => {
        if (matchedStopIdx.has(idx) || lunchIdx.has(idx)) return;
        ociosoMin += s.minutes;
      });

      // 9) Tempo médio por OS in loco
      let tempoMedioOsMin = 0;
      if (osConcluidas > 0) {
        const totalMin = stops.filter((_, idx) => matchedStopIdx.has(idx)).reduce((s, x) => s + x.minutes, 0);
        tempoMedioOsMin = Math.round(totalMin / osConcluidas);
      }

      // 10) Aderência = osMatched / osTotal
      const aderencia = osList.length > 0 ? Math.round((osConcluidas / osList.length) * 100) : null;

      // 11) Horas de "ignição" — janela entre primeiro e último ponto
      const tStart = new Date(points[0].ts).getTime();
      const tEnd = new Date(points[points.length - 1].ts).getTime();
      const horasIgnicao = Number(((tEnd - tStart) / 3600000).toFixed(2));

      // 12) Upsert
      const { error: upErr } = await supa.from("torre_performance_diaria").upsert(
        {
          dia,
          vehicle_id: v.vehicle_id,
          user_id: v.user_id,
          nome_tecnico: v.nome_tecnico,
          horas_ignicao: horasIgnicao,
          paradas_qtd: stops.length,
          almoco_minutos: almocoMin,
          ociosidade_minutos: ociosoMin,
          os_concluidas: osConcluidas,
          tempo_medio_os_min: tempoMedioOsMin,
          aderencia_rota_pct: aderencia,
        },
        { onConflict: "dia,vehicle_id" },
      );
      if (upErr) detail.upsert_error = upErr.message;

      Object.assign(detail, {
        horas_ignicao: horasIgnicao,
        almoco_min: almocoMin,
        ocioso_min: ociosoMin,
        tempo_medio_os_min: tempoMedioOsMin,
        aderencia_pct: aderencia,
      });
      result.push(detail);
    }

    return new Response(JSON.stringify({ ok: true, dia, stop_min: STOP_MIN, radius_m: RADIUS_M, veiculos: result.length, result }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: (e as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
