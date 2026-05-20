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

// ====== Normalização ======
// Remove acentos, pontuação, prefixos comuns ("rua", "av", etc.) e
// reduz a múltiplos espaços. Usado tanto para gravar rua_osm.nome_norm
// quanto para casar nap_faixa_numeracao.rua → rua_osm.nome_norm.
function normalizeStreetCore(nome: string | null | undefined): string {
  if (!nome) return "";
  return nome
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // tira acentos
    .replace(/^[\s.,]+|[\s.,]+$/g, "") // tira pontas
    .replace(
      /^(rua|r|r\.|avenida|av|av\.|rodovia|rod|rod\.|estrada|est|est\.|alameda|al|al\.|travessa|tv|tv\.|praca|praça|pca|pca\.)\s+/i,
      "",
    )
    .replace(/[^a-z0-9\s]/g, "") // tira símbolos
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeBairro(nome: string | null | undefined): string {
  if (!nome) return "";
  return nome
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, "")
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
  const semPrefixo = normalizeStreetCore(rua) || rua;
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
    let body: { limit?: number; relinkOnly?: boolean } = {};
    try { body = await req.json(); } catch { /* ok */ }
    const limit = Math.min(Math.max(body.limit ?? 30, 1), 100);
    console.log("[sync-ruas-osm] limit:", limit);

    // ============================================================
    // PASSO 0: RE-VÍNCULO TOLERANTE (sem Overpass)
    // Para cada faixa sem osm_id, tenta casar pelo nome_norm
    // contra as ruas já presentes em rua_osm.
    // ============================================================
    console.log("[sync-ruas-osm] [relink] carregando rua_osm para indexar por nome_norm...");
    const { data: ruasOsm, error: ruasErr } = await supabase
      .from("rua_osm")
      .select("osm_id,nome,nome_norm,bairro")
      .limit(20000);
    if (ruasErr) throw new Error(`select rua_osm: ${ruasErr.message}`);

    // Índice nome_norm → [{osm_id, bairroNorm}]
    const indexByNorm = new Map<string, { osm_id: number; bairroNorm: string }[]>();
    for (const r of (ruasOsm as any[]) || []) {
      const k = r.nome_norm || normalizeStreetCore(r.nome);
      if (!k) continue;
      const list = indexByNorm.get(k) ?? [];
      list.push({ osm_id: r.osm_id, bairroNorm: normalizeBairro(r.bairro) });
      indexByNorm.set(k, list);
    }
    console.log("[sync-ruas-osm] [relink] chaves únicas nome_norm:", indexByNorm.size);

    const { data: faixasSemOsm, error: fsoErr } = await supabase
      .from("nap_faixa_numeracao")
      .select("rua,bairro")
      .is("osm_id", null)
      .not("rua", "is", null)
      .limit(5000);
    if (fsoErr) throw new Error(`select faixas (relink): ${fsoErr.message}`);
    console.log("[sync-ruas-osm] [relink] faixas sem osm_id:", faixasSemOsm?.length ?? 0);

    // dedup (rua, bairro) — vamos atualizar em batch por par
    const pares = new Map<string, { rua: string; bairro: string | null }>();
    for (const f of (faixasSemOsm as any[]) || []) {
      const key = `${f.rua}::${f.bairro ?? ""}`;
      if (!pares.has(key)) pares.set(key, { rua: f.rua, bairro: f.bairro ?? null });
    }
    console.log("[sync-ruas-osm] [relink] pares (rua,bairro) únicos:", pares.size);

    let relinked = 0;
    let relinkAmbiguous = 0;
    let relinkMiss = 0;
    for (const par of pares.values()) {
      const faixaCore = normalizeStreetCore(par.rua);
      if (!faixaCore) { relinkMiss++; continue; }
      const candidatos = indexByNorm.get(faixaCore);
      if (!candidatos || candidatos.length === 0) { relinkMiss++; continue; }

      let escolhido: number | null = null;
      if (candidatos.length === 1) {
        escolhido = candidatos[0].osm_id;
      } else {
        const bairroNorm = normalizeBairro(par.bairro);
        if (bairroNorm) {
          const porBairro = candidatos.filter((c) => c.bairroNorm === bairroNorm);
          if (porBairro.length === 1) escolhido = porBairro[0].osm_id;
        }
        if (!escolhido) {
          console.warn(
            "[sync-ruas-osm] múltiplas ruas OSM para",
            par.rua,
            par.bairro,
            candidatos.map((c) => c.osm_id),
          );
          relinkAmbiguous++;
          continue;
        }
      }

      let upd = supabase
        .from("nap_faixa_numeracao")
        .update({ osm_id: escolhido })
        .is("osm_id", null)
        .eq("rua", par.rua);
      if (par.bairro) upd = upd.eq("bairro", par.bairro);
      const { error: updErr, count } = await upd.select("*", {
        count: "exact",
        head: true,
      });
      if (updErr) {
        console.error("[sync-ruas-osm] [relink] update falhou:", updErr.message);
        continue;
      }
      relinked += count ?? 0;
    }
    console.log(
      `[sync-ruas-osm] [relink] vinculados=${relinked} ambíguos=${relinkAmbiguous} sem_match=${relinkMiss}`,
    );

    // Se o caller só quer re-vínculo (não buscar novas ruas no OSM), pula Overpass.
    if (body.relinkOnly) {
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
        processed: relinked,
        relinked,
        relink_ambiguous: relinkAmbiguous,
        relink_miss: relinkMiss,
        ruas_osm: ruasTotal.count ?? 0,
        faixas_com_rua: faixasComRua.count ?? 0,
        faixas_total: faixasTotal.count ?? 0,
      });
    }

    // ============================================================
    // PASSO 1: faixas ainda sem osm_id → dedup por (rua, bairro)
    // (para buscar no Overpass)
    // ============================================================
    console.log("[sync-ruas-osm] buscando faixas sem osm_id (pós relink)...");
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
              nome_norm: normalizeStreetCore(nome),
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

          // Vínculo: tenta casar pelo nome_norm (preferindo match exato)
          const ruaNorm = normalizeStreetCore(alvo.rua);
          const bairroNorm = normalizeBairro(alvo.bairro);
          const matchesNorm = rows.filter((r) => r.nome_norm === ruaNorm);
          let matchRow = matchesNorm[0];
          if (matchesNorm.length > 1 && bairroNorm) {
            const byBairro = matchesNorm.find(
              (r) => normalizeBairro(r.bairro) === bairroNorm,
            );
            if (byBairro) matchRow = byBairro;
          }
          if (!matchRow) matchRow = rows[0];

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
      await new Promise((r) => setTimeout(r, 500));
    }

    // Métricas finais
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
      relinked,
      relink_ambiguous: relinkAmbiguous,
      relink_miss: relinkMiss,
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
