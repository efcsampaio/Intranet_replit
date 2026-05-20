// Sincroniza ruas do OpenStreetMap (Overpass API) para public.rua_osm
// e vincula osm_id em public.nap_faixa_numeracao.
//
// Lote: até 30 ruas distintas (rua, bairro) por chamada.
// Sem PostGIS — geometria em rua_osm.coords (jsonb [[lat,lng], ...]).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

function normalizeNome(s: string): string {
  return (s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(
      /^(rua|r\.|avenida|av\.|av|travessa|tv\.|rodovia|rod\.|alameda|al\.|praca|praça|estrada|est\.)\s+/i,
      "",
    )
    .replace(/\s+/g, " ")
    .trim();
}

type OverpassWay = {
  type: "way";
  id: number;
  tags?: Record<string, string>;
  geometry?: { lat: number; lon: number }[];
};

// Bbox ABC paulista (south, west, north, east)
const BBOX = "-24.05,-46.75,-23.55,-46.35";

async function overpassQuery(rua: string, bairro: string | null): Promise<OverpassWay[]> {
  // Remove prefixo "Rua/Av/Travessa/..." porque no OSM o tag name geralmente NÃO inclui
  const semPrefixo = rua.replace(
    /^(rua|r\.|avenida|av\.|av|travessa|tv\.|rodovia|rod\.|alameda|al\.|praca|praça|estrada|est\.)\s+/i,
    "",
  );
  const safe = semPrefixo.replace(/["\\]/g, " ").trim();
  const q = `[out:json][timeout:25];
way["highway"]["name"~"${safe}",i](${BBOX});
out geom;`;

  console.log("[sync-ruas-osm] chamando Overpass para:", rua, "/ bairro:", bairro);
  let lastErr = "";
  for (const url of OVERPASS_ENDPOINTS) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "Accept": "application/json",
          "User-Agent": "K2Telecom-MapaLeve/1.0 (interno)",
        },
        body: "data=" + encodeURIComponent(q),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      console.log(`[sync-ruas-osm] status Overpass (${url}):`, res.status);
      if (res.ok) {
        const json = await res.json();
        const ways = (json.elements || []).filter(
          (e: any) => e.type === "way" && Array.isArray(e.geometry) && e.geometry.length > 0,
        );
        console.log(`[sync-ruas-osm] Overpass retornou ${ways.length} ways para "${rua}"`);
        return ways;
      }
      const errBody = await res.text();
      console.error(`[sync-ruas-osm] body Overpass erro (${res.status}):`, errBody.slice(0, 300));
      lastErr = `HTTP ${res.status}`;
    } catch (e: any) {
      clearTimeout(timeoutId);
      console.error(`[sync-ruas-osm] fetch falhou em ${url}:`, e?.message ?? e);
      lastErr = e?.message ?? String(e);
    }
  }
  throw new Error(`Overpass falhou: ${lastErr}`);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const jsonResp = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  try {
    console.log("[sync-ruas-osm] iniciando lote...");
    let body: { limit?: number } = {};
    try { body = await req.json(); } catch { /* ok */ }
    const limit = Math.min(Math.max(body.limit ?? 30, 1), 100);
    console.log("[sync-ruas-osm] limit:", limit);

    // Passo 1: faixas sem osm_id → dedup (rua, bairro)
    console.log("[sync-ruas-osm] buscando faixas sem osm_id...");
    const { data: faixas, error: faixasErr } = await supabase
      .from("nap_faixa_numeracao")
      .select("rua,bairro")
      .is("osm_id", null)
      .not("rua", "is", null)
      .limit(2000);
    if (faixasErr) throw new Error(`select faixas: ${faixasErr.message}`);
    console.log("[sync-ruas-osm] faixas encontradas:", faixas?.length);

    const seen = new Set<string>();
    const alvos: { rua: string; bairro: string | null }[] = [];
    for (const r of (faixas as any[]) || []) {
      if (!r.rua) continue;
      const key = `${r.rua}::${r.bairro ?? ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      alvos.push({ rua: r.rua, bairro: r.bairro ?? null });
      if (alvos.length >= limit) break;
    }
    console.log("[sync-ruas-osm] ruas distintas a processar:", alvos.length, alvos.map((a) => a.rua));

    const results: any[] = [];
    let upsertedRuas = 0;
    let linkedFaixas = 0;

    for (const alvo of alvos) {
      try {
        const ways = await overpassQuery(alvo.rua, alvo.bairro);
        if (!ways.length) {
          results.push({ rua: alvo.rua, bairro: alvo.bairro, ok: false, error: "sem match no OSM" });
        } else {
          // upsert de TODOS os ways retornados (rua pode ter vários segmentos)
          const rows = ways.map((w) => {
            const nome = w.tags?.name ?? alvo.rua;
            const bairroOsm =
              w.tags?.["addr:suburb"] ??
              w.tags?.["is_in:suburb"] ??
              alvo.bairro ??
              null;
            return {
              osm_id: w.id,
              nome,
              nome_norm: normalizeNome(nome),
              bairro: bairroOsm,
              coords: w.geometry!.map((g) => [g.lat, g.lon]),
            };
          });
          console.log(`[sync-ruas-osm] inserindo rua_osm: ${rows.length} ways para "${alvo.rua}" (pontos do 1º: ${rows[0]?.coords?.length})`);
          const { error: upErr } = await supabase
            .from("rua_osm")
            .upsert(rows, { onConflict: "osm_id" });
          if (upErr) {
            console.error("[sync-ruas-osm] upsert rua_osm falhou:", upErr.message);
            throw new Error(`upsert rua_osm: ${upErr.message}`);
          }
          upsertedRuas += rows.length;

          // Passo 4: vincular osm_id na faixa pelo nome_norm
          // Pega o primeiro way (mais comum) para usar como osm_id alvo
          const ruaNorm = normalizeNome(alvo.rua);
          const matchRow = rows.find((r) => r.nome_norm === ruaNorm) ?? rows[0];

          let upd = supabase
            .from("nap_faixa_numeracao")
            .update({ osm_id: matchRow.osm_id })
            .is("osm_id", null)
            .ilike("rua", alvo.rua);
          if (alvo.bairro) upd = upd.eq("bairro", alvo.bairro);
          const { error: linkErr, count } = await upd.select("*", {
            count: "exact",
            head: true,
          });
          if (linkErr) throw new Error(`link faixas: ${linkErr.message}`);
          linkedFaixas += count ?? 0;

          results.push({
            rua: alvo.rua,
            bairro: alvo.bairro,
            ok: true,
            ways: rows.length,
            osm_id: matchRow.osm_id,
          });
        }
      } catch (e: any) {
        console.error(`[sync-ruas-osm] erro em "${alvo.rua}":`, e?.message ?? e);
        results.push({ rua: alvo.rua, bairro: alvo.bairro, ok: false, error: e?.message ?? String(e) });
      }
      // throttle entre chamadas Overpass
      await new Promise((r) => setTimeout(r, 500));
    }

    // Passo 5: métricas cumulativas
    const [ruasTotal, faixasComRua, faixasTotal] = await Promise.all([
      supabase.from("rua_osm").select("*", { count: "exact", head: true }),
      supabase
        .from("nap_faixa_numeracao")
        .select("*", { count: "exact", head: true })
        .not("osm_id", "is", null),
      supabase.from("nap_faixa_numeracao").select("*", { count: "exact", head: true }),
    ]);

    return jsonResp({
      ok: true,
      processed: alvos.length,
      upserted_ruas: upsertedRuas,
      linked_faixas: linkedFaixas,
      ruas_osm: ruasTotal.count ?? 0,
      faixas_com_rua: faixasComRua.count ?? 0,
      faixas_total: faixasTotal.count ?? 0,
      results,
    });
  } catch (e: any) {
    console.error("[sync-ruas-osm] fatal:", e?.message ?? e);
    return jsonResp({ ok: false, error: e?.message ?? String(e) }, 500);
  }
});
