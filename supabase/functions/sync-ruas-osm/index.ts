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
  const q = `[out:json][timeout:10];
way["highway"]["name"~"${safe}",i](${BBOX});
out geom;`;

  console.log("[sync-ruas-osm] chamando Overpass para:", rua, "/ bairro:", bairro);
  let lastErr = "";
  for (const url of OVERPASS_ENDPOINTS) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);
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

  const startedAt = Date.now();
  const BUDGET_MS = 110_000; // corta antes do idle timeout de 150s
  try {
    console.log("[sync-ruas-osm] iniciando lote...");
    let body: { limit?: number; relinkOnly?: boolean; skipRelink?: boolean } = {};
    try { body = await req.json(); } catch { /* ok */ }
    const limit = Math.min(Math.max(body.limit ?? 3, 1), 100);
    console.log("[sync-ruas-osm] limit:", limit, "skipRelink:", !!body.skipRelink);

    // ============================================================
    // PASSO 0: RE-VÍNCULO TOLERANTE (sem Overpass)
    // ============================================================
    const PREFIXOS_NAO_LOGRADOURO = [
      "condominio", "cond", "residencial", "conjunto", "loteamento",
      "sitio", "chacara", "fazenda", "vila fechada", "edificio",
    ];
    const isNaoLogradouro = (rua: string): boolean => {
      const core = normalizeStreetCore(rua);
      if (!core) return false;
      return PREFIXOS_NAO_LOGRADOURO.some((p) => core === p || core.startsWith(p + " "));
    };

    const distanciaMinima = (
      napLat: number,
      napLng: number,
      coords: [number, number][] | null | undefined,
    ): number => {
      if (!coords || coords.length === 0) return Infinity;
      let best = Infinity;
      for (const pt of coords) {
        const lat = pt[0], lng = pt[1];
        const dlat = lat - napLat;
        const dlng = lng - napLng;
        const d = dlat * dlat + dlng * dlng;
        if (d < best) best = d;
      }
      return Math.sqrt(best);
    };
    const DIST_MAX_GRAUS = 0.02; // ~2km

    let relinked = 0;
    let relinkAmbiguous = 0;
    let relinkMiss = 0;
    let relinkSkippedNaoLogradouro = 0;
    let relinkByGeo = 0;

    if (!body.skipRelink) {
    console.log("[sync-ruas-osm] [relink] carregando rua_osm (com coords)...");
    const { data: ruasOsm, error: ruasErr } = await supabase
      .from("rua_osm")
      .select("osm_id,nome,nome_norm,bairro,coords")
      .limit(20000);
    if (ruasErr) throw new Error(`select rua_osm: ${ruasErr.message}`);

    const indexByNorm = new Map<string, { osm_id: number; bairroNorm: string; coords: [number, number][] | null }[]>();
    for (const r of (ruasOsm as any[]) || []) {
      const k = r.nome_norm || normalizeStreetCore(r.nome);
      if (!k) continue;
      const list = indexByNorm.get(k) ?? [];
      list.push({
        osm_id: r.osm_id,
        bairroNorm: normalizeBairro(r.bairro),
        coords: Array.isArray(r.coords) ? (r.coords as [number, number][]) : null,
      });
      indexByNorm.set(k, list);
    }
    console.log("[sync-ruas-osm] [relink] chaves únicas nome_norm:", indexByNorm.size);

    // Coords das NAPs (para desempate geográfico)
    // Paginação manual para furar o max-rows do PostgREST
    const napCoords = new Map<string, { lat: number; lng: number }>();
    const PAGE = 1000;
    for (let off = 0; off < 20000; off += PAGE) {
      const { data: page, error: napErr } = await supabase
        .from("naps")
        .select("prefixo_nap,lat,lng")
        .not("lat", "is", null)
        .not("lng", "is", null)
        .range(off, off + PAGE - 1);
      if (napErr) { console.error("[sync-ruas-osm] naps page erro:", napErr.message); break; }
      const rows = (page as any[]) || [];
      for (const n of rows) {
        if (n.prefixo_nap && n.lat != null && n.lng != null) {
          napCoords.set(n.prefixo_nap, { lat: Number(n.lat), lng: Number(n.lng) });
        }
      }
      if (rows.length < PAGE) break;
    }
    console.log("[sync-ruas-osm] [relink] naps com coordenada:", napCoords.size);

    const { data: faixasSemOsm, error: fsoErr } = await supabase
      .from("nap_faixa_numeracao")
      .select("rua,bairro,prefixo_nap")
      .is("osm_id", null)
      .not("rua", "is", null)
      .limit(5000);
    if (fsoErr) throw new Error(`select faixas (relink): ${fsoErr.message}`);
    console.log("[sync-ruas-osm] [relink] faixas sem osm_id:", faixasSemOsm?.length ?? 0);

    // dedup (rua, bairro) com contagem e set de prefixos NAP
    const pares = new Map<string, { rua: string; bairro: string | null; count: number; prefixos: Set<string> }>();
    for (const f of (faixasSemOsm as any[]) || []) {
      const key = `${f.rua}::${f.bairro ?? ""}`;
      const cur = pares.get(key);
      if (cur) {
        cur.count++;
        if (f.prefixo_nap) cur.prefixos.add(f.prefixo_nap);
      } else {
        const set = new Set<string>();
        if (f.prefixo_nap) set.add(f.prefixo_nap);
        pares.set(key, { rua: f.rua, bairro: f.bairro ?? null, count: 1, prefixos: set });
      }
    }
    console.log("[sync-ruas-osm] [relink] pares (rua,bairro) únicos:", pares.size);

    // (relinked/relinkAmbiguous/relinkMiss/relinkSkippedNaoLogradouro/relinkByGeo declarados acima)
    for (const par of pares.values()) {
      if (isNaoLogradouro(par.rua)) {
        relinkSkippedNaoLogradouro++;
        console.log("[sync-ruas-osm] [relink] skip (não-logradouro):", par.rua);
        continue;
      }
      const faixaCore = normalizeStreetCore(par.rua);
      if (!faixaCore) { relinkMiss++; continue; }
      const candidatos = indexByNorm.get(faixaCore);
      if (!candidatos || candidatos.length === 0) { relinkMiss++; continue; }

      let escolhido: number | null = null;
      let viaGeo = false;
      if (candidatos.length === 1) {
        escolhido = candidatos[0].osm_id;
      } else {
        const bairroNorm = normalizeBairro(par.bairro);
        let restantes = candidatos;
        if (bairroNorm) {
          const porBairro = candidatos.filter((c) => c.bairroNorm === bairroNorm);
          if (porBairro.length === 1) {
            escolhido = porBairro[0].osm_id;
          } else if (porBairro.length > 1) {
            restantes = porBairro;
          }
        }
        // Desempate geográfico
        if (!escolhido) {
          let napRef: { lat: number; lng: number } | null = null;
          for (const pfx of par.prefixos) {
            const c = napCoords.get(pfx);
            if (c) { napRef = c; break; }
          }
          if (napRef) {
            let bestId: number | null = null;
            let bestDist = Infinity;
            for (const c of restantes) {
              const d = distanciaMinima(napRef.lat, napRef.lng, c.coords);
              if (d < bestDist) { bestDist = d; bestId = c.osm_id; }
            }
            if (bestId != null && bestDist <= DIST_MAX_GRAUS) {
              escolhido = bestId;
              viaGeo = true;
              console.log(
                `[sync-ruas-osm] [relink] geo-match "${par.rua}" / ${par.bairro} → osm_id=${bestId} dist=${bestDist.toFixed(5)}`,
              );
            } else {
              console.warn(
                `[sync-ruas-osm] [relink] geo sem match útil "${par.rua}" / ${par.bairro} (melhor dist=${bestDist.toFixed(5)})`,
              );
            }
          }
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
      const { error: updErr } = await upd;
      if (updErr) {
        console.error("[sync-ruas-osm] [relink] update falhou:", updErr.message);
        continue;
      }
      relinked += par.count;
      if (viaGeo) relinkByGeo += par.count;
    }
    console.log(
      `[sync-ruas-osm] [relink] vinculados=${relinked} via_geo=${relinkByGeo} ambíguos=${relinkAmbiguous} sem_match=${relinkMiss} skip_nao_logradouro=${relinkSkippedNaoLogradouro}`,
    );
    } else {
      console.log("[sync-ruas-osm] [relink] PULADO (skipRelink=true)");
    }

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
    const cooldownIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data: faixas, error: faixasErr } = await supabase
      .from("nap_faixa_numeracao")
      .select("rua,bairro,osm_tentado_em")
      .is("osm_id", null)
      .not("rua", "is", null)
      .or(`osm_tentado_em.is.null,osm_tentado_em.lt.${cooldownIso}`)
      .order("osm_tentado_em", { ascending: true, nullsFirst: true })
      .limit(2000);
    if (faixasErr) throw new Error(`select faixas: ${faixasErr.message}`);
    console.log("[sync-ruas-osm] faixas encontradas:", faixas?.length);


    const seen = new Set<string>();
    const alvos: { rua: string; bairro: string | null }[] = [];
    for (const r of (faixas as any[]) || []) {
      if (!r.rua) continue;
      if (isNaoLogradouro(r.rua)) continue;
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

    let abortedByBudget = false;
    for (const alvo of alvos) {
      if (Date.now() - startedAt > BUDGET_MS) {
        console.warn("[sync-ruas-osm] orçamento de tempo esgotado, interrompendo loop Overpass");
        abortedByBudget = true;
        break;
      }
      try {
        const ways = await overpassQuery(alvo.rua, alvo.bairro);
        if (!ways.length) {
          // marca como tentada para entrar em cooldown e liberar a fila
          let mark = supabase
            .from("nap_faixa_numeracao")
            .update({ osm_tentado_em: new Date().toISOString() })
            .is("osm_id", null)
            .ilike("rua", alvo.rua);
          if (alvo.bairro) mark = mark.eq("bairro", alvo.bairro);
          const { error: markErr } = await mark;
          if (markErr) console.warn("[sync-ruas-osm] falha ao marcar tentativa:", markErr.message);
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
        // marca como tentada também em erro, para não travar a fila
        let mark = supabase
          .from("nap_faixa_numeracao")
          .update({ osm_tentado_em: new Date().toISOString() })
          .is("osm_id", null)
          .ilike("rua", alvo.rua);
        if (alvo.bairro) mark = mark.eq("bairro", alvo.bairro);
        await mark;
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
      aborted_by_budget: abortedByBudget,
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
