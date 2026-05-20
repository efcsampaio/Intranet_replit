// Busca geometria das ruas no OpenStreetMap (Overpass API) e popula public.rua_osm.
// Depois liga cada faixa de NAP (nap_faixa_numeracao) à rua correspondente via osm_id.
//
// Body opcional:
//   { rua?: string, bairro?: string | null, limit?: number, force?: boolean }
// - Sem rua: percorre faixas com osm_id null (até `limit`, default 30).
// - force=true: refaz mesmo se já tiver osm_id.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

// Bbox padrão: ABC paulista (south, west, north, east)
const BBOX = [-24.05, -46.75, -23.55, -46.35] as const;

function normalizeNome(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/^(rua|r\.|avenida|av\.|av|travessa|tv\.|rodovia|rod\.|alameda|al\.|praca|praça|estrada|est\.)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function haversine(a: [number, number], b: [number, number]): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

type OverpassWay = {
  type: "way";
  id: number;
  tags?: Record<string, string>;
  geometry?: { lat: number; lon: number }[];
};

async function overpassQuery(nome: string): Promise<OverpassWay[]> {
  const safe = nome.replace(/"/g, '\\"');
  const q = `[out:json][timeout:25];
way["highway"]["name"~"^${safe}$",i](${BBOX[0]},${BBOX[1]},${BBOX[2]},${BBOX[3]});
out geom;`;
  const endpoints = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
  ];
  let lastErr: string = "";
  for (const url of endpoints) {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Accept": "application/json",
        "User-Agent": "k2network-intranet/1.0 (sync-ruas-osm)",
      },
      body: "data=" + encodeURIComponent(q),
    });
    if (res.ok) {
      const json = await res.json();
      return (json.elements || []).filter((e: any) => e.type === "way" && e.geometry?.length);
    }
    lastErr = `HTTP ${res.status}`;
    await res.body?.cancel();
  }
  throw new Error(`Overpass ${lastErr}`);
}

function pickBestWay(
  ways: OverpassWay[],
  hintLat?: number | null,
  hintLng?: number | null,
): OverpassWay | null {
  if (!ways.length) return null;
  if (hintLat == null || hintLng == null) {
    // pega o mais longo
    return ways
      .map((w) => ({ w, len: (w.geometry?.length ?? 0) }))
      .sort((a, b) => b.len - a.len)[0].w;
  }
  // mais próximo do hint
  let best: { w: OverpassWay; d: number } | null = null;
  for (const w of ways) {
    let minD = Infinity;
    for (const g of w.geometry!) {
      const d = haversine([hintLat, hintLng], [g.lat, g.lon]);
      if (d < minD) minD = d;
    }
    if (!best || minD < best.d) best = { w, d: minD };
  }
  return best?.w ?? null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  let body: { rua?: string; bairro?: string | null; limit?: number; force?: boolean } = {};
  try { body = await req.json(); } catch { /* ok */ }

  // Lista de (rua, bairro) a processar
  type Alvo = { rua: string; bairro: string | null; lat?: number | null; lng?: number | null };
  let alvos: Alvo[] = [];

  if (body.rua) {
    alvos = [{ rua: body.rua, bairro: body.bairro ?? null }];
  } else {
    let q = supabase
      .from("nap_faixa_numeracao")
      .select("rua,bairro,prefixo_nap");
    if (!body.force) q = q.is("osm_id", null);
    const { data, error } = await q.limit(2000);
    if (error) {
      return new Response(JSON.stringify({ ok: false, error: error.message }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    // dedup por (rua, bairro)
    const seen = new Set<string>();
    for (const row of (data || []) as any[]) {
      if (!row.rua) continue;
      const key = `${row.rua}::${row.bairro ?? ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      alvos.push({ rua: row.rua, bairro: row.bairro });
    }
    const lim = Math.min(body.limit ?? 30, alvos.length);
    alvos = alvos.slice(0, lim);
  }

  // Buscar lat/lng hints (coordenada da NAP) para cada alvo
  const napCoordsRes = await supabase.from("nap_coords" as any).select("prefixo_nap,lat,lng");
  const coordByNap = new Map<string, { lat: number; lng: number }>();
  ((napCoordsRes.data as any[]) || []).forEach((c) => {
    if (c.lat != null && c.lng != null) coordByNap.set(c.prefixo_nap, { lat: c.lat, lng: c.lng });
  });

  const results: Array<{ rua: string; bairro: string | null; ok: boolean; osm_id?: number; error?: string }> = [];
  let upsertedRuas = 0;
  let linkedFaixas = 0;

  for (const alvo of alvos) {
    try {
      // hint: pega coordenada de alguma NAP que use essa rua
      const napRows = await supabase
        .from("nap_faixa_numeracao")
        .select("prefixo_nap")
        .ilike("rua", alvo.rua)
        .limit(5);
      let hintLat: number | null = null, hintLng: number | null = null;
      for (const r of ((napRows.data as any[]) || [])) {
        const c = coordByNap.get(r.prefixo_nap);
        if (c) { hintLat = c.lat; hintLng = c.lng; break; }
      }

      const ways = await overpassQuery(alvo.rua);
      const best = pickBestWay(ways, hintLat, hintLng);
      if (!best) {
        results.push({ rua: alvo.rua, bairro: alvo.bairro, ok: false, error: "sem match no OSM" });
      } else {
        const coords = best.geometry!.map((g) => [g.lat, g.lon]);
        const nomeReal = best.tags?.name ?? alvo.rua;
        const { error: upErr } = await supabase
          .from("rua_osm")
          .upsert({
            osm_id: best.id,
            nome: nomeReal,
            nome_norm: normalizeNome(nomeReal),
            bairro: alvo.bairro,
            coords,
          }, { onConflict: "osm_id" });
        if (upErr) throw new Error(upErr.message);
        upsertedRuas++;

        // Liga faixas: mesmo nome (case-insensitive) e (bairro nulo OU bate)
        let upd = supabase
          .from("nap_faixa_numeracao")
          .update({ osm_id: best.id })
          .ilike("rua", alvo.rua);
        if (alvo.bairro) upd = upd.eq("bairro", alvo.bairro);
        const { error: linkErr, count } = await upd.select("*", { count: "exact", head: true });
        if (linkErr) throw new Error(linkErr.message);
        linkedFaixas += count ?? 0;

        results.push({ rua: alvo.rua, bairro: alvo.bairro, ok: true, osm_id: best.id });
      }
    } catch (e: any) {
      results.push({ rua: alvo.rua, bairro: alvo.bairro, ok: false, error: e?.message ?? String(e) });
    }
    // throttle (Overpass: ~1 req/s)
    await new Promise((r) => setTimeout(r, 1100));
  }

  // Resumo de progresso (cumulativo)
  const [ruasTotal, faixasComRua, faixasTotal] = await Promise.all([
    supabase.from("rua_osm").select("*", { count: "exact", head: true }),
    supabase.from("nap_faixa_numeracao").select("*", { count: "exact", head: true }).not("osm_id", "is", null),
    supabase.from("nap_faixa_numeracao").select("*", { count: "exact", head: true }),
  ]);

  return new Response(JSON.stringify({
    ok: true,
    processados: alvos.length,
    upserted_ruas: upsertedRuas,
    linked_faixas: linkedFaixas,
    ruas_osm_total: ruasTotal.count ?? null,
    faixas_com_rua: faixasComRua.count ?? null,
    faixas_total: faixasTotal.count ?? null,
    results,
  }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
});
