// atlas-nap-opportunities
// Plano C+ — Fila de Oportunidades para uma NAP:
//   1. carrega dados da NAP (nap_commercial)
//   2. Address Discovery (input → installation_contacts → rua_osm + ViaCEP)
//   3. Fanout Data Stone /persons/search/?zip_code=CEP  →  extrai CPFs e endereços
//   4. Dedup por address_key + marca clientes ativos K2
//   4.5 Ordena CPFs por score, pega top-50 e chama enrichLeadsLight (Plano C+)
//   5. Filtra endereços enriquecidos pelas ruas descobertas no raio (street exact)
//   6. Dedup final vs clientes_ixc por street+número
//   7. Devolve top (livres * multiplicador) com stats detalhados por estágio
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { enrichLeadsLight } from "../_shared/atlas-enrich-leads-light.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-request-id",
};

const DEFAULT_BASE = "https://api.datastone.com.br/v1";
const MAX_CEPS = 30;
const CEP_CONCURRENCY = 4;
const ENRICH_TOP_N = 50;

function stripAccents(s: string) { return s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
function normStr(s: unknown) { return stripAccents(String(s ?? "").trim().toUpperCase()).replace(/\s+/g, " "); }
function normCep(s: unknown) { return String(s ?? "").replace(/\D+/g, "").padStart(8, "0").slice(-8); }
function normNumero(s: unknown) {
  const raw = String(s ?? "").trim().toUpperCase();
  if (!raw || raw === "SN" || raw === "S/N") return "SN";
  return raw.replace(/\s+/g, "");
}
function normComplemento(s: unknown) { return normStr(s).replace(/[.,;]/g, ""); }
function addressKey(a: any) {
  return [normCep(a.cep), normStr(a.logradouro), normNumero(a.numero), normComplemento(a.complemento)].join("|");
}
function stripStreetType(rua: string) {
  return normStr(rua).replace(/^(RUA|AVENIDA|AV|AV\.|TRAVESSA|ALAMEDA|ESTRADA|PRACA|RODOVIA)\s+/i, "").trim();
}

function haversineMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

// Corrige CPF vindo como number (perde zero à esquerda) — 5681734226 → "05681734226".
function extractCpf(item: any): string | null {
  const raw = item?.cpf ?? item?.document ?? item?.cpf_cnpj ?? item?.documento ?? null;
  if (raw === null || raw === undefined) return null;
  const digits = String(raw).replace(/\D+/g, "");
  if (digits.length >= 11) return digits.slice(-11);
  if (digits.length >= 9) return digits.padStart(11, "0"); // CPF numérico sem zero à esquerda
  return null;
}

// /persons/search/ devolve só CPF/nome/idade/cidade — sem endereço.
// Endereço vem depois no Pipe 4.5 via /persons/{cpf}/ (enrichLeadsLight).
function normalizeItem(item: any, cepBusca: string) {
  const cpf = extractCpf(item);
  if (!cpf) return null;
  return {
    cpf,
    name: item?.name ?? item?.nome ?? null,
    age: item?.age ?? item?.idade ?? null,
    city: item?.city ?? item?.cidade ?? null,
    cep_busca: cepBusca,
    score_confiabilidade: 60,
  };
}

async function withConcurrency<T, R>(items: T[], limit: number, worker: (i: T) => Promise<R>) {
  const results: R[] = new Array(items.length);
  let idx = 0;
  const runners = new Array(Math.min(limit, items.length)).fill(0).map(async () => {
    while (true) {
      const i = idx++;
      if (i >= items.length) return;
      results[i] = await worker(items[i]);
    }
  });
  await Promise.all(runners);
  return results;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const started = Date.now();
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
    const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const DS_KEY = Deno.env.get("DATASTONE_API_KEY");
    const DS_BASE = Deno.env.get("DATASTONE_BASE_URL") || DEFAULT_BASE;
    if (!DS_KEY) {
      return new Response(JSON.stringify({ error: "DATASTONE_API_KEY não configurado" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace("Bearer ", "");
    const userClient = createClient(SUPABASE_URL, ANON, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    // service client — usado só para persistência do cache enriquecido
    // (datastone_person_enriched tem RLS restrita a admin/service_role).
    const serviceClient = createClient(SUPABASE_URL, SERVICE);
    const { data: { user }, error: authErr } = await userClient.auth.getUser(token);
    if (authErr || !user) {
      return new Response(JSON.stringify({ error: "não autenticado" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const { data: profile } = await userClient
      .from("profiles").select("role, extra_sidebar_items").eq("user_id", user.id).maybeSingle();
    const hasAtlas = Array.isArray((profile as any)?.extra_sidebar_items)
      && (profile as any).extra_sidebar_items.includes("atlas");
    const isAdmin = String((profile as any)?.role || "") === "admin";
    if (!hasAtlas && !isAdmin) {
      return new Response(JSON.stringify({ error: "sem permissão para o módulo Atlas" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const prefixo = String(body?.prefixo_nap ?? "").trim();
    const raio_m = Math.max(50, Math.min(Number(body?.raio_m ?? 300), 2000));
    const multiplicador = Math.max(1, Math.min(Number(body?.multiplicador ?? 4), 20));
    const cepsInput: string[] = Array.isArray(body?.ceps) ? body.ceps : [];
    if (!prefixo) {
      return new Response(JSON.stringify({ error: "prefixo_nap obrigatório" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const requestId = req.headers.get("X-Request-ID")
      ?? (crypto.randomUUID?.() ?? `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);

    // NAP data
    const { data: nap, error: napErr } = await userClient
      .from("nap_commercial" as any).select("*").eq("prefixo_nap", prefixo).maybeSingle();
    if (napErr || !nap || nap.lat == null || nap.lng == null) {
      return new Response(JSON.stringify({ error: "NAP não encontrada ou sem geolocalização" }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const napPoint = { lat: Number((nap as any).lat), lng: Number((nap as any).lng) };
    const livres = Number((nap as any).livres) || 0;

    // Address Discovery — 3 camadas: entrada explícita → installation_contacts → rua_osm + ViaCEP.
    let ceps = [...new Set(cepsInput.map(normCep).filter((c) => c.length === 8))].slice(0, MAX_CEPS);
    let cepSource = "input";
    // Nomes normalizados das ruas dentro do raio — usado no filtro Pipe 5 (Plano C+).
    // Só é populado quando caímos na descoberta ViaCEP; nos outros modos permanece vazio
    // e Pipe 5 é bypass (aceita qualquer rua vinda do enriquecimento).
    const topStreetNames = new Set<string>();
    if (ceps.length === 0) {
      const { data: napContacts } = await userClient
        .from("installation_contacts" as any)
        .select("cep")
        .eq("prefixo_nap", prefixo)
        .not("cep", "is", null)
        .limit(50);
      ceps = [...new Set(((napContacts as any[]) ?? []).map((r) => normCep(r.cep)).filter((c) => c.length === 8))].slice(0, MAX_CEPS);
      if (ceps.length > 0) cepSource = "installation_contacts";
    }
    let streetsScanned = 0, streetsInRadius = 0, viacepAdded = 0;
    if (ceps.length === 0) {
      // Descoberta via rua_osm + ViaCEP
      const bairroHint: string | null = (nap as any).bairro ?? null;
      const bb = (() => {
        const meters = raio_m * 1.2;
        const dLat = meters / 111_320;
        const dLng = meters / (111_320 * Math.cos((napPoint.lat * Math.PI) / 180));
        return {
          minLat: napPoint.lat - dLat, maxLat: napPoint.lat + dLat,
          minLng: napPoint.lng - dLng, maxLng: napPoint.lng + dLng,
        };
      })();
      let ruas: any[] = [];
      if (bairroHint) {
        const { data } = await userClient
          .from("rua_osm" as any).select("nome, bairro, coords")
          .ilike("bairro", `%${bairroHint}%`).limit(400);
        ruas = (data as any[]) ?? [];
      }
      if (ruas.length === 0) {
        const { data } = await userClient
          .from("rua_osm" as any).select("nome, bairro, coords").limit(4000);
        ruas = (data as any[]) ?? [];
      }
      streetsScanned = ruas.length;
      const near: Array<{ nome: string; dist: number }> = [];
      for (const r of ruas) {
        const coords = Array.isArray(r.coords) ? r.coords : [];
        let minD = Infinity;
        for (const pt of coords) {
          const lat = Number(pt?.[0]); const lng = Number(pt?.[1]);
          if (isNaN(lat) || isNaN(lng)) continue;
          if (lat < bb.minLat || lat > bb.maxLat || lng < bb.minLng || lng > bb.maxLng) continue;
          const d = haversineMeters(napPoint, { lat, lng });
          if (d < minD) minD = d;
          if (minD <= raio_m * 0.3) break;
        }
        if (minD <= raio_m) near.push({ nome: String(r.nome ?? ""), dist: minD });
      }
      near.sort((a, b) => a.dist - b.dist);
      const topStreets = near.slice(0, 12);
      streetsInRadius = topStreets.length;
      for (const s of topStreets) {
        const clean = stripStreetType(s.nome);
        if (clean.length >= 3) topStreetNames.add(clean);
      }

      // Resolve cidade
      let cidade = "São Bernardo do Campo";
      if (bairroHint) {
        const { data: cid } = await userClient
          .from("clientes_ixc" as any).select("cidade")
          .ilike("bairro", `%${bairroHint}%`).not("cidade", "is", null).limit(20);
        const counts = new Map<string, number>();
        for (const r of (cid as any[]) ?? []) {
          const c = String(r.cidade ?? "").trim();
          if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
        }
        let bestN = 0;
        for (const [c, n] of counts) if (n > bestN) { cidade = c; bestN = n; }
      }

      const cepSet = new Set<string>();
      await withConcurrency(topStreets, 3, async (s) => {
        const ruaClean = s.nome.replace(/^(Rua|Avenida|Av\.?|Travessa|Alameda|Estrada|Praça|Rodovia)\s+/i, "").trim();
        if (ruaClean.length < 3) return;
        try {
          const url = `https://viacep.com.br/ws/SP/${encodeURIComponent(cidade)}/${encodeURIComponent(ruaClean)}/json/`;
          const ctrl = new AbortController();
          const t = setTimeout(() => ctrl.abort(), 6000);
          const resp = await fetch(url, { headers: { Accept: "application/json" }, signal: ctrl.signal });
          clearTimeout(t);
          if (!resp.ok) return;
          const json = await resp.json().catch(() => []);
          if (!Array.isArray(json)) return;
          for (const r of json.slice(0, 3)) {
            const c = normCep(r?.cep);
            if (c.length === 8 && c !== "00000000") cepSet.add(c);
          }
        } catch { /* ignore */ }
      });
      viacepAdded = cepSet.size;
      ceps = Array.from(cepSet).slice(0, MAX_CEPS);
      if (ceps.length > 0) cepSource = "viacep";
    }

    // Base de stats compartilhada
    const baseStats = () => ({
      leads_returned: 0, unique_addresses: 0, dentro_cobertura: 0,
      fora_cobertura: 0, ja_clientes: 0, ceps: ceps.length,
      duration_ms: Date.now() - started,
      raio_m, multiplicador, livres,
      limite_fila: Math.max(livres * multiplicador, livres > 0 ? multiplicador : 0),
      http_status: 200, error: null as string | null,
      cep_source: cepSource,
      streets_scanned: streetsScanned,
      streets_in_radius: streetsInRadius,
      viacep_added: viacepAdded,
      cpfs_from_datastone: 0,
      cpfs_enriched_with_address: 0,
      final_opportunities: 0,
      enrichment: {
        requested: 0, cache_hits: 0, api_calls: 0, api_ok: 0,
        api_errors: 0, duration_ms: 0, first_error: null as string | null,
      },
      reason: null as string | null,
      request_id: requestId,
    });

    if (ceps.length === 0) {
      const stats = baseStats();
      stats.reason = "sem_ceps_descobertos";
      return new Response(JSON.stringify({ nap, opportunities: [], stats }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Pipe 3+4 — Fanout Data Stone /persons/search/ (retorna só CPF+nome+cidade+idade, sem endereço).
    let lastStatus = 200;
    let apiError: string | null = null;
    const perCep = await withConcurrency(ceps, CEP_CONCURRENCY, async (cep) => {
      try {
        const resp = await fetch(`${DS_BASE}/persons/search/?zip_code=${cep}`, {
          headers: { Authorization: `Token ${DS_KEY}`, Accept: "application/json", "X-Request-ID": requestId },
        });
        lastStatus = resp.status;
        if (!resp.ok) {
          apiError = `HTTP ${resp.status}: ${(await resp.text()).slice(0, 200)}`;
          return [] as any[];
        }
        const json = await resp.json().catch(() => ({}));
        const items: any[] = Array.isArray(json) ? json
          : Array.isArray(json?.results) ? json.results
          : Array.isArray(json?.data) ? json.data
          : Array.isArray(json?.persons) ? json.persons : [];
        return items.map((it) => normalizeItem(it, cep)).filter((x): x is any => x !== null);
      } catch (e) {
        apiError = String((e as Error)?.message ?? e).slice(0, 200);
        return [] as any[];
      }
    });

    // Flat + dedup por CPF (mantém maior score, junta CEPs de origem)
    const flat = perCep.flat();
    const leads_returned = flat.length;
    const cpfMap = new Map<string, { cpf: string; name: string | null; age: any; city: any; score: number; ceps_busca: Set<string> }>();
    for (const l of flat) {
      const prev = cpfMap.get(l.cpf);
      if (prev) {
        prev.score = Math.max(prev.score, Number(l.score_confiabilidade ?? 60));
        prev.ceps_busca.add(l.cep_busca);
        if (!prev.name && l.name) prev.name = l.name;
      } else {
        cpfMap.set(l.cpf, {
          cpf: l.cpf,
          name: l.name ?? null,
          age: l.age ?? null,
          city: l.city ?? null,
          score: Number(l.score_confiabilidade ?? 60),
          ceps_busca: new Set([l.cep_busca]),
        });
      }
    }
    const unique_addresses = 0; // não existe endereço nesse estágio; mantido no stats por compat

    // Pipe 4.b — Estatística de idade do batch (fonte: /persons/search/)
    const agesValid: number[] = [];
    for (const v of cpfMap.values()) {
      const n = Number(v.age);
      if (Number.isFinite(n) && n >= 15 && n <= 100) agesValid.push(n);
    }
    const cpfs_com_age_valida = agesValid.length;
    let idade_media: number | null = null;
    let idade_min: number | null = null;
    let idade_max: number | null = null;
    let target_age_range: [number, number] = [35, 55];
    if (agesValid.length >= 50) {
      const sum = agesValid.reduce((s, x) => s + x, 0);
      idade_media = Math.round(sum / agesValid.length);
      idade_min = Math.min(...agesValid);
      idade_max = Math.max(...agesValid);
      target_age_range = [Math.max(18, idade_media - 10), Math.min(90, idade_media + 10)];
    }
    // Override explícito via body.target_age_range = [min, max]
    const overrideRange = (body as any)?.target_age_range;
    if (Array.isArray(overrideRange) && overrideRange.length === 2) {
      const lo = Number(overrideRange[0]);
      const hi = Number(overrideRange[1]);
      if (Number.isFinite(lo) && Number.isFinite(hi) && lo < hi) {
        target_age_range = [Math.max(0, lo), Math.min(120, hi)];
      }
    }
    const target_age_range_str = `${target_age_range[0]}-${target_age_range[1]}`;

    // Pré-carrega set de clientes ativos K2 (por street|numero) para Pipe 6 depois do enrichment.
    const { data: cli } = await userClient
      .from("clientes_ixc" as any)
      .select("logradouro, numero, bairro, status_cliente")
      .ilike("bairro", (nap as any).bairro ? `%${(nap as any).bairro}%` : "%%")
      .limit(5000);
    const ativos = new Set<string>();
    for (const c of (cli as any[]) ?? []) {
      const st = String(c?.status_cliente ?? "").toLowerCase();
      if (st && !st.startsWith("ativ")) continue;
      ativos.add(normStr(c?.logradouro ?? "") + "|" + normNumero(c?.numero ?? ""));
    }
    let ja_clientes = 0;

    // Pipe 4.5 — Plano C+: ordena CPFs por score, top-N, enriquece via /persons/{cpf}/
    const cpfScoreMap = new Map<string, number>();
    for (const [cpf, v] of cpfMap) cpfScoreMap.set(cpf, v.score);
    const cpfsSorted = Array.from(cpfScoreMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([cpf]) => cpf);
    const cpfs_from_datastone = cpfsSorted.length;


    let enrichStats = {
      requested: 0, cache_hits: 0, api_calls: 0, api_ok: 0,
      api_errors: 0, persisted: 0, duration_ms: 0, first_error: null as string | null,
    };
    let byCpf = new Map<string, any>();
    if (cpfsSorted.length > 0) {
      try {
        const r = await enrichLeadsLight(serviceClient, cpfsSorted, DS_KEY, DS_BASE, requestId, ENRICH_TOP_N);
        byCpf = r.byCpf as any;
        enrichStats = { ...enrichStats, ...r.stats };
      } catch (e) {
        enrichStats.first_error = String((e as Error)?.message ?? e).slice(0, 200);
      }
    }

    // Pipe 5 — filtra pelos endereços enriquecidos.
    // Match primário: rua exata (stripStreetType) contra topStreetNames.
    // Fallback: CEP do enriquecimento contra ceps_descobertos (derivados das ruas no raio).
    const cepSet = new Set<string>(ceps);
    let leads_match_rua_exata = 0;
    let leads_match_cep_fallback = 0;
    const enrichedRows: any[] = [];
    for (const [cpf, e] of byCpf.entries()) {
      if (!e?.street) continue;
      const streetNorm = stripStreetType(e.street);
      const cepNorm = normCep(e.postal_code ?? "");
      let matched: "rua" | "cep" | null = null;
      if (topStreetNames.size === 0) {
        matched = "rua"; // bypass quando não há ruas descobertas
      } else if (topStreetNames.has(streetNorm)) {
        matched = "rua";
      } else if (cepNorm.length === 8 && cepSet.has(cepNorm)) {
        matched = "cep";
      }
      if (!matched) continue;
      if (matched === "rua") leads_match_rua_exata++;
      else leads_match_cep_fallback++;
      enrichedRows.push({
        address_key: [cepNorm, normStr(e.street), normNumero(e.number ?? ""), ""].join("|"),
        cpf,
        name: e.name ?? cpfMap.get(cpf)?.name ?? null,
        logradouro: e.street,
        numero: e.number ?? "SN",
        complemento: "",
        bairro: (nap as any).bairro ?? "",
        cidade: "",
        uf: "SP",
        cep: e.postal_code ?? "",
        latitude: null,
        longitude: null,
        whatsapp: e.whatsapp_ddd && e.whatsapp_number ? `${e.whatsapp_ddd}${e.whatsapp_number}` : null,
        score_confiabilidade: cpfScoreMap.get(cpf) ?? 60,
        cliente_ativo_k2: false,
        score: matched === "rua" ? 90 : 80,
        distancia_m: null,
        match_reason: matched === "rua" ? "match_rua_exata" : "match_por_cep",
      });
    }
    const cpfs_enriched_with_address = enrichedRows.length;

    // Pipe 6 — dedup por endereço COMPLETO (rua+número+complemento) e filtro por idade
    const byFullAddr = new Map<string, any>();
    for (const r of enrichedRows) {
      const fullKey = normStr(r.logradouro) + "|" + normNumero(r.numero) + "|" + normComplemento(r.complemento);
      if (!byFullAddr.has(fullKey)) byFullAddr.set(fullKey, r);
    }
    const leads_after_dedup_by_full_address = byFullAddr.size;

    // Filtro clientes ativos K2 (street+número, ignora complemento)
    const finalRows: any[] = [];
    for (const r of byFullAddr.values()) {
      const k = normStr(r.logradouro) + "|" + normNumero(r.numero);
      if (ativos.has(k)) { ja_clientes++; continue; }
      finalRows.push(r);
    }

    // Filtro por idade
    const ageFiltered: any[] = [];
    for (const r of finalRows) {
      const age = Number(cpfMap.get(r.cpf)?.age);
      if (!Number.isFinite(age)) continue;
      if (age < target_age_range[0] || age > target_age_range[1]) continue;
      ageFiltered.push(r);
    }
    const leads_after_age_filter = ageFiltered.length;

    // Ordena e limita a 50
    ageFiltered.sort((a, b) =>
      (b.score - a.score) || ((b.score_confiabilidade ?? 0) - (a.score_confiabilidade ?? 0))
    );
    const cap = Math.max(livres * multiplicador, livres > 0 ? multiplicador : 0);
    const capFinal = Math.min(50, cap > 0 ? cap : 50);
    const top = ageFiltered.slice(0, capFinal);

    // ---------- Persistência em atlas_opportunities ----------
    // Radar insere/atualiza cada oportunidade com status='NOVO'.
    // Contamos created vs updated pré-consultando (nap_id, cpf) existentes.
    let opportunities_created = 0;
    let opportunities_updated = 0;
    let opportunities_total_in_nap = 0;
    let persistError: string | null = null;
    const napIdKey = String((nap as any).prefixo_nap ?? prefixo);

    if (top.length > 0 && napIdKey) {
      try {
        const cpfsTop = top.map((r) => r.cpf).filter(Boolean);
        const { data: existing } = await serviceClient
          .from("atlas_opportunities" as any)
          .select("cpf")
          .eq("nap_id", napIdKey)
          .in("cpf", cpfsTop);
        const existingSet = new Set((existing as any[] ?? []).map((r) => r.cpf));

        const rows = top.map((r) => ({
          nap_id: napIdKey,
          campaign_id: null,
          cpf: r.cpf,
          nome: r.name ?? null,
          idade: cpfMap.get(r.cpf)?.age ?? null,
          telefone: r.whatsapp ?? null,
          whatsapp: r.whatsapp ?? null,
          logradouro: r.logradouro ?? null,
          numero: r.numero ?? null,
          bairro: r.bairro ?? null,
          cidade: r.cidade ?? null,
          cep: r.cep ?? null,
          origem: "datastone_search",
          score: r.score ?? null,
          intent_score: 0,
          confidence: r.score_confiabilidade ?? null,
          status: "NOVO",
          automation_owner: "ELIS",
          created_by: user.id,
          updated_by: user.id,
        }));

        const { error: upErr } = await serviceClient
          .from("atlas_opportunities" as any)
          .upsert(rows, { onConflict: "nap_id,cpf" });

        if (upErr) {
          persistError = upErr.message;
        } else {
          for (const r of top) {
            if (existingSet.has(r.cpf)) opportunities_updated++;
            else opportunities_created++;
          }
        }
      } catch (e) {
        persistError = String((e as Error)?.message ?? e).slice(0, 200);
      }
    }

    if (napIdKey) {
      const { count } = await serviceClient
        .from("atlas_opportunities" as any)
        .select("id", { count: "exact", head: true })
        .eq("nap_id", napIdKey);
      opportunities_total_in_nap = count ?? 0;
    }

    const duration_ms = Date.now() - started;

    // Determina reason quando final == 0
    let reason: string | null = null;
    if (top.length === 0) {
      if (leads_returned === 0) reason = "sem_leads_datastone";
      else if (cpfs_from_datastone === 0) reason = "sem_cpfs_nos_leads";
      else if (enrichStats.api_ok === 0 && enrichStats.cache_hits === 0) reason = "enrichment_falhou";
      else if (cpfs_enriched_with_address === 0) {
        reason = topStreetNames.size > 0 ? "fora_das_ruas_alvo" : "sem_endereco_enriquecido";
      } else if (finalRows.length === 0) reason = "todos_ja_clientes";
      else if (leads_after_age_filter === 0) reason = "fora_da_faixa_etaria";
      else reason = "vazio_apos_limite";
    }

    // Log
    await userClient.from("datastone_query_log" as any).insert({
      requester_id: user.id,
      provider: "datastone_nap_c_plus",
      ceps,
      bbox: null,
      leads_returned,
      unique_addresses,
      removed_by_active_client: ja_clientes,
      duration_ms,
      http_status: lastStatus,
      error: apiError,
    });

    console.log(`[opportunities] req=${requestId} ${prefixo} src=${cepSource} ceps=${ceps.length} leads=${leads_returned} uniq=${unique_addresses} cpfs=${cpfs_from_datastone} enrich_ok=${enrichStats.api_ok} enrich_err=${enrichStats.api_errors} enriched_addr=${cpfs_enriched_with_address} final=${top.length} reason=${reason ?? "-"} dur=${duration_ms}ms`);

    return new Response(JSON.stringify({
      nap,
      opportunities: top,
      stats: {
        leads_returned, unique_addresses,
        dentro_cobertura: finalRows.length,
        fora_cobertura: Math.max(0, unique_addresses - cpfs_enriched_with_address - ja_clientes),
        ja_clientes,
        ceps: ceps.length,
        duration_ms, raio_m, multiplicador, livres,
        limite_fila: capFinal,
        http_status: lastStatus, error: apiError,
        cep_source: cepSource,
        streets_scanned: streetsScanned,
        streets_in_radius: streetsInRadius,
        viacep_added: viacepAdded,
        cpfs_from_datastone,
        cpfs_enriched_with_address,
        cpfs_com_age_valida,
        idade_media,
        idade_min,
        idade_max,
        target_age_range: target_age_range_str,
        leads_after_dedup_by_full_address,
        leads_after_age_filter,
        leads_match_rua_exata,
        leads_match_cep_fallback,
        final_opportunities: top.length,
        enrichment: {
          requested: enrichStats.requested,
          cache_hits: enrichStats.cache_hits,
          api_calls: enrichStats.api_calls,
          api_ok: enrichStats.api_ok,
          api_errors: enrichStats.api_errors,
          duration_ms: enrichStats.duration_ms,
          first_error: enrichStats.first_error,
        },
        reason,
        request_id: requestId,
        opportunities_created,
        opportunities_updated,
        opportunities_total_in_nap,
        persist_error: persistError,
      },
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  } catch (e) {
    console.error("[atlas-nap-opportunities] fatal:", e);
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
