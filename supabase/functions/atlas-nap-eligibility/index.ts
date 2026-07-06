// atlas-nap-eligibility v2
// Pipeline de descoberta de endereços (Address Discovery Engine):
//   1. NAP tem geo? (lat/lng)
//   2. Descobrir ruas dentro do raio via rua_osm (Haversine no primeiro ponto).
//   3. Buscar CEPs dessas ruas via ViaCEP (fallback: CEPs de installation_contacts).
//   4. Consultar Data Stone por CEP.
//   5. Remover clientes ativos.
//   6. Retornar contagem de oportunidades reais.
// Retorna `stages` com contadores por etapa e persiste em atlas_nap_eligibility.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DEFAULT_BASE = "https://api.datastone.com.br/v1";
const RAIO_DEFAULT = 300;
const MAX_STREETS = 12;        // top ruas mais próximas por NAP
const MAX_CEPS = 40;           // até 40 CEPs distintos por NAP (era 8 — cobertura curta)
const MAX_VIACEP_PER_STREET = 25; // ViaCEP costuma retornar múltiplos CEPs por logradouro
const MAX_QUERIES = 50;        // cap absoluto de queries (cep × rua) enviadas à Data Stone
const QUERY_CONCURRENCY = 6;
const DS_TIMEOUT_MS = 8000;
const VIACEP_TIMEOUT_MS = 6000;
const DEFAULT_CIDADE = "São Bernardo do Campo";
const DEFAULT_UF = "SP";

function stripAccents(s: string) { return s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
function normStr(s: unknown) { return stripAccents(String(s ?? "").trim().toUpperCase()).replace(/\s+/g, " "); }
function normCep(s: unknown) { return String(s ?? "").replace(/\D+/g, "").padStart(8, "0").slice(-8); }
function normNumero(s: unknown) {
  const raw = String(s ?? "").trim().toUpperCase();
  if (!raw || raw === "SN" || raw === "S/N") return "SN";
  return raw.replace(/\s+/g, "");
}
// Remove prefixo de tipo de logradouro (Rua/Av/etc) — Data Stone `address` bate melhor
// só com o nome puro. Também remove acentos e uppercaseia.
function stripStreetType(rua: string): string {
  return normStr(rua).replace(/^(RUA|AVENIDA|AV\.?|TRAVESSA|ALAMEDA|ESTRADA|PRA[CÇ]A|RODOVIA)\s+/i, "").trim();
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

function bboxAround(center: { lat: number; lng: number }, meters: number) {
  const dLat = meters / 111_320;
  const dLng = meters / (111_320 * Math.cos((center.lat * Math.PI) / 180));
  return {
    minLat: center.lat - dLat, maxLat: center.lat + dLat,
    minLng: center.lng - dLng, maxLng: center.lng + dLng,
  };
}

function extractAddresses(item: any): any[] {
  if (Array.isArray(item?.addresses)) return item.addresses;
  if (Array.isArray(item?.enderecos)) return item.enderecos;
  if (item?.address) return [item.address];
  return [];
}

async function fetchWithTimeout(url: string, opts: RequestInit, ms: number) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try { return await fetch(url, { ...opts, signal: ctrl.signal }); }
  finally { clearTimeout(t); }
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

interface StageLog {
  streets_scanned: number;
  streets_in_radius: number;
  ceps_from_installation: number;
  ceps_from_viacep: number;
  ceps_total_unique: number;
  datastone_calls: number;
  datastone_ok: number;
  datastone_leads: number;
  candidates_after_dedup: number;
  discarded_active_clients: number;
  discarded_out_of_radius: number;
  final_opportunities: number;
  cidade_usada: string;
  // Auditoria espacial (P0)
  nap_lat: number | null;
  nap_lng: number | null;
  raio_usado_m: number;
  menor_distancia_m: number | null;
  rua_mais_proxima: string | null;
  bairro_rua_mais_proxima: string | null;
  top_ruas_proximas: Array<{ nome: string; bairro: string | null; dist_m: number }>;
  // Amostra dos primeiros 10 candidatos descartados (para debug "sem_leads")
  discarded_samples: Array<{
    endereco: string;
    cep: string;
    motivo: string;
    distancia_m: number | null;
    cliente_ativo: boolean;
  }>;
  // Auditoria da descoberta de CEPs por rua
  ceps_by_street: Array<{ rua: string; ceps: string[] }>;
  // Lead mais próximo (dentre os retornados pela Data Stone com geo)
  nearest_lead: { endereco: string; cep: string; distancia_m: number } | null;
  // Estratégia CEP+rua (v3): quantas queries foram enviadas à Data Stone
  queries_datastone: number;
  queries_with_address: number;
  // Leads antes do filtro Haversine (após dedup mas antes de descarte por raio/cliente)
  leads_before_spatial_filter: number;
  // Leads descartados por não bater com nenhuma rua no raio (motivo cep_generico)
  leads_filtrados_por_rua: number;
}

interface EligibilityRow {
  prefixo_nap: string;
  eligible: boolean;
  reason: string;
  has_geo: boolean;
  has_addresses: boolean;
  has_datastone: boolean;
  has_leads: boolean;
  opportunities_count: number;
  addresses_count: number;
  active_clients_count: number;
  error: string | null;
  checked_at: string;
}

// Descobre a cidade dominante do bairro (via clientes_ixc). Fallback: DEFAULT_CIDADE.
async function resolveCidade(client: any, bairro: string | null): Promise<string> {
  if (!bairro) return DEFAULT_CIDADE;
  const { data } = await client
    .from("clientes_ixc").select("cidade")
    .ilike("bairro", `%${bairro}%`).not("cidade", "is", null).limit(50);
  if (!data || (data as any[]).length === 0) return DEFAULT_CIDADE;
  const counts = new Map<string, number>();
  for (const r of (data as any[])) {
    const c = String(r.cidade ?? "").trim();
    if (!c) continue;
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  let best = DEFAULT_CIDADE, bestN = 0;
  for (const [c, n] of counts) if (n > bestN) { best = c; bestN = n; }
  return best;
}

// Retorna ruas dentro do raio + auditoria espacial (top ruas mais próximas
// mesmo quando 0 caem no raio — usado para confirmar se o problema é a
// geolocalização da NAP ou o cálculo Haversine).
async function discoverStreets(client: any, napPoint: { lat: number; lng: number }, raio_m: number, bairroHint: string | null) {
  const bb = bboxAround(napPoint, raio_m * 1.2);
  let ruas: any[] = [];
  if (bairroHint) {
    const { data } = await client
      .from("rua_osm").select("nome, bairro, coords")
      .ilike("bairro", `%${bairroHint}%`).limit(400);
    ruas = (data as any[]) ?? [];
  }
  if (ruas.length === 0) {
    const { data } = await client
      .from("rua_osm").select("nome, bairro, coords").limit(4000);
    ruas = (data as any[]) ?? [];
  }
  const scanned = ruas.length;
  // Distância mínima de CADA rua até a NAP (sem filtro de raio), para auditoria.
  const allDistances: Array<{ nome: string; bairro: string | null; dist: number }> = [];
  for (const r of ruas) {
    const coords = Array.isArray(r.coords) ? r.coords : [];
    if (coords.length === 0) continue;
    let minD = Infinity;
    // Auditoria: para NAO perder ruas próximas por causa do bbox, aplicamos o bbox
    // só como shortcut quando MUITAS coords — se o menor até agora já é grande,
    // percorremos todos os pontos.
    for (const pt of coords) {
      const lat = Number(pt?.[0]); const lng = Number(pt?.[1]);
      if (isNaN(lat) || isNaN(lng)) continue;
      const d = haversineMeters(napPoint, { lat, lng });
      if (d < minD) minD = d;
      if (minD <= raio_m * 0.3) break; // já bom o suficiente
    }
    if (Number.isFinite(minD)) {
      allDistances.push({ nome: String(r.nome ?? ""), bairro: r.bairro ?? null, dist: minD });
    }
    // Aplicamos o bbox só como early-exit se claramente longe do bbox
    void bb;
  }
  allDistances.sort((a, b) => a.dist - b.dist);
  const inRadius = allDistances.filter((s) => s.dist <= raio_m).slice(0, MAX_STREETS);
  const topClosest = allDistances.slice(0, 10);
  return { scanned, streets: inRadius, topClosest };
}

// ViaCEP: retorna CEPs para uma rua/cidade.
async function viacepCepsForStreet(uf: string, cidade: string, rua: string): Promise<string[]> {
  const ruaClean = rua.replace(/^(Rua|Avenida|Av\.?|Travessa|Alameda|Estrada|Praça|Rodovia)\s+/i, "").trim();
  if (ruaClean.length < 3) return [];
  const url = `https://viacep.com.br/ws/${encodeURIComponent(uf)}/${encodeURIComponent(cidade)}/${encodeURIComponent(ruaClean)}/json/`;
  try {
    const resp = await fetchWithTimeout(url, { headers: { Accept: "application/json" } }, VIACEP_TIMEOUT_MS);
    if (!resp.ok) return [];
    const json = await resp.json().catch(() => []);
    if (!Array.isArray(json)) return [];
    return [...new Set(json.map((r: any) => normCep(r?.cep)).filter((c) => c.length === 8 && c !== "00000000"))]
      .slice(0, MAX_VIACEP_PER_STREET);
  } catch { return []; }
}

async function validateNap(client: any, nap: any, dsKey: string, dsBase: string) {
  const now = new Date().toISOString();
  const stages: StageLog = {
    streets_scanned: 0, streets_in_radius: 0,
    ceps_from_installation: 0, ceps_from_viacep: 0, ceps_total_unique: 0,
    datastone_calls: 0, datastone_ok: 0, datastone_leads: 0,
    candidates_after_dedup: 0, discarded_active_clients: 0,
    discarded_out_of_radius: 0, final_opportunities: 0,
    cidade_usada: DEFAULT_CIDADE,
    nap_lat: null, nap_lng: null, raio_usado_m: RAIO_DEFAULT,
    menor_distancia_m: null, rua_mais_proxima: null, bairro_rua_mais_proxima: null,
    top_ruas_proximas: [],
    discarded_samples: [],
    ceps_by_street: [],
    nearest_lead: null,
    queries_datastone: 0, queries_with_address: 0,
    leads_before_spatial_filter: 0, leads_filtrados_por_rua: 0,
  };
  const base: EligibilityRow = {
    prefixo_nap: String(nap.prefixo_nap),
    eligible: false, reason: "nao_verificado",
    has_geo: false, has_addresses: false, has_datastone: false, has_leads: false,
    opportunities_count: 0, addresses_count: 0, active_clients_count: 0,
    error: null, checked_at: now,
  };

  // 1) Geo
  if (nap.lat == null || nap.lng == null || isNaN(Number(nap.lat)) || isNaN(Number(nap.lng))) {
    return { row: { ...base, reason: "sem_geolocalizacao" }, stages };
  }
  base.has_geo = true;
  const napPoint = { lat: Number(nap.lat), lng: Number(nap.lng) };
  const raio = RAIO_DEFAULT;
  stages.nap_lat = napPoint.lat;
  stages.nap_lng = napPoint.lng;
  stages.raio_usado_m = raio;

  const cidade = await resolveCidade(client, nap.bairro ?? null);
  stages.cidade_usada = cidade;

  // 2) Descobrir ruas no raio (retorna top ruas mais próximas para auditoria)
  const { scanned, streets, topClosest } = await discoverStreets(client, napPoint, raio, nap.bairro ?? null);
  stages.streets_scanned = scanned;
  stages.streets_in_radius = streets.length;
  if (topClosest.length > 0) {
    stages.menor_distancia_m = Math.round(topClosest[0].dist);
    stages.rua_mais_proxima = topClosest[0].nome;
    stages.bairro_rua_mais_proxima = topClosest[0].bairro;
    stages.top_ruas_proximas = topClosest.map((s) => ({
      nome: s.nome, bairro: s.bairro, dist_m: Math.round(s.dist),
    }));
  }

  if (streets.length === 0) {
    return { row: { ...base, reason: "sem_ruas_no_raio" }, stages };
  }

  // 3) CEPs: primeiro tenta installation_contacts (rápido), depois ViaCEP por rua
  const cepSet = new Set<string>();
  const { data: ic } = await client
    .from("installation_contacts").select("cep")
    .eq("prefixo_nap", String(nap.prefixo_nap)).not("cep", "is", null).limit(50);
  for (const r of (ic as any[]) ?? []) {
    const c = normCep(r.cep);
    if (c.length === 8 && c !== "00000000") cepSet.add(c);
  }
  stages.ceps_from_installation = cepSet.size;

  // ViaCEP por rua (concorrência limitada) — coletamos TODOS os CEPs
  // pertencentes a cada logradouro (não apenas 1). Uma mesma rua longa
  // pode ter dezenas de CEPs distintos (um por quadra/lado par-ímpar).
  const viaCeps = await withConcurrency(streets, 4, (s) => viacepCepsForStreet(DEFAULT_UF, cidade, s.nome));
  let vcCount = 0;
  for (let i = 0; i < viaCeps.length; i++) {
    const arr = viaCeps[i];
    const rua = streets[i]?.nome ?? "";
    if (arr.length > 0) {
      stages.ceps_by_street.push({ rua, ceps: arr });
    }
    for (const c of arr) { if (!cepSet.has(c)) { cepSet.add(c); vcCount++; } }
  }
  stages.ceps_from_viacep = vcCount;

  const ceps = Array.from(cepSet).slice(0, MAX_CEPS);
  stages.ceps_total_unique = ceps.length;
  base.addresses_count = ceps.length;

  if (ceps.length === 0) {
    return { row: { ...base, reason: "sem_ceps_descobertos" }, stages };
  }
  base.has_addresses = true;

  // 4) Data Stone — estratégia v3: CEP × rua (address) × UF
  //
  // Por que: `/persons/search/?zip_code=X` sozinho é ruidoso — um CEP genérico
  // pode retornar 500+ leads espalhados por bairros distantes. Passar também
  // `address=<rua>&uf=<UF>` faz o filtro no upstream e o dedup fica muito mais
  // preciso, sem custo adicional de créditos (1 request = 1 crédito).
  //
  // Montagem: produto cartesiano {CEPs descobertos} × {ruas dentro do raio},
  // deduplicado por (cep, address), com cap MAX_QUERIES.
  type DsQuery = { cep: string; address: string; uf: string };
  const dsQueries: DsQuery[] = [];
  const dsSeen = new Set<string>();
  // Prioridade: cada rua × todos seus CEPs (ceps_by_street). Depois complementa
  // com CEPs "órfãos" (installation_contacts) sem address.
  const streetCepMap = new Map<string, string[]>();
  for (const s of stages.ceps_by_street) streetCepMap.set(s.rua, s.ceps);
  outer: for (const s of streets) {
    const addr = stripStreetType(s.nome);
    const cepsRua = streetCepMap.get(s.nome) ?? [];
    for (const cep of cepsRua) {
      const key = `${cep}|${addr}`;
      if (dsSeen.has(key)) continue;
      dsSeen.add(key);
      dsQueries.push({ cep, address: addr, uf: DEFAULT_UF });
      if (dsQueries.length >= MAX_QUERIES) break outer;
    }
  }
  // Complementa com CEPs de installation_contacts (sem address — fallback CEP puro)
  if (dsQueries.length < MAX_QUERIES) {
    for (const cep of ceps) {
      const key = `${cep}|`;
      if (dsSeen.has(key)) continue;
      // Só adiciona CEP puro se nenhuma query com este CEP+address já existe
      const hasWithAddr = [...dsSeen].some((k) => k.startsWith(`${cep}|`) && k !== key);
      if (hasWithAddr) continue;
      dsSeen.add(key);
      dsQueries.push({ cep, address: "", uf: DEFAULT_UF });
      if (dsQueries.length >= MAX_QUERIES) break;
    }
  }
  stages.queries_datastone = dsQueries.length;
  stages.queries_with_address = dsQueries.filter((q) => q.address.length > 0).length;

  let dsError: string | null = null;
  const perQuery = await withConcurrency(dsQueries, QUERY_CONCURRENCY, async (q) => {
    stages.datastone_calls++;
    try {
      const params = new URLSearchParams({ zip_code: q.cep });
      if (q.address) params.set("address", q.address);
      if (q.uf) params.set("uf", q.uf);
      const resp = await fetchWithTimeout(
        `${dsBase}/persons/search/?${params.toString()}`,
        { headers: { Authorization: `Token ${dsKey}`, Accept: "application/json" } },
        DS_TIMEOUT_MS,
      );
      if (!resp.ok) { dsError = `HTTP ${resp.status}`; return [] as any[]; }
      stages.datastone_ok++;
      const json = await resp.json().catch(() => ({}));
      const items: any[] = Array.isArray(json) ? json
        : Array.isArray(json?.results) ? json.results
        : Array.isArray(json?.data) ? json.data
        : Array.isArray(json?.persons) ? json.persons : [];
      stages.datastone_leads += items.length;
      const out: any[] = [];
      for (const it of items) {
        for (const a of extractAddresses(it)) {
          out.push({
            key: `${normCep(a?.zip_code ?? a?.cep ?? q.cep)}|${normStr(a?.street ?? a?.logradouro ?? "")}|${normNumero(a?.number ?? a?.numero ?? "")}`,
            cep: normCep(a?.zip_code ?? a?.cep ?? q.cep),
            logradouro: String(a?.street ?? a?.logradouro ?? "").trim(),
            numero: String(a?.number ?? a?.numero ?? "").trim() || "SN",
            latitude: a?.latitude != null ? Number(a.latitude) : null,
            longitude: a?.longitude != null ? Number(a.longitude) : null,
          });
        }
      }
      return out;
    } catch (e) {
      dsError = String((e as Error)?.message ?? e).slice(0, 200);
      return [] as any[];
    }
  });

  if (stages.datastone_ok === 0) {
    return { row: { ...base, reason: "falha_datastone", error: dsError }, stages };
  }
  base.has_datastone = true;
  if (stages.datastone_leads === 0) {
    return { row: { ...base, reason: "sem_leads", error: dsError }, stages };
  }
  base.has_leads = true;

  // Dedup
  const flat = perQuery.flat();
  const seen = new Set<string>();
  const dedup: any[] = [];
  for (const l of flat) { if (l.key && !seen.has(l.key)) { seen.add(l.key); dedup.push(l); } }
  stages.candidates_after_dedup = dedup.length;
  stages.leads_before_spatial_filter = dedup.length;

  // Filtro adicional: se o lead veio de query CEP-only (fallback) mas o
  // logradouro NÃO bate com nenhuma das ruas dentro do raio, marca como
  // "cep_generico" (fora do território atendido). Isso protege contra CEPs
  // guarda-chuva que cobrem várias ruas.
  const ruasNoRaioSet = new Set(streets.map((s) => stripStreetType(s.nome)));

  // 5) Clientes ativos
  const { data: cli } = await client
    .from("clientes_ixc").select("logradouro, numero, status_cliente")
    .ilike("bairro", nap.bairro ? `%${nap.bairro}%` : "%%").limit(5000);
  const ativos = new Set<string>();
  for (const c of (cli as any[]) ?? []) {
    const st = String(c?.status_cliente ?? "").toLowerCase();
    if (st && !st.startsWith("ativ")) continue;
    ativos.add(normStr(c?.logradouro ?? "") + "|" + normNumero(c?.numero ?? ""));
  }

  let candidatas = 0;
  for (const l of dedup) {
    const k = normStr(l.logradouro) + "|" + normNumero(l.numero);
    const clienteAtivo = ativos.has(k);
    const ruaNorm = stripStreetType(l.logradouro || "");
    const ruaBateNoRaio = ruaNorm.length > 0 && ruasNoRaioSet.has(ruaNorm);
    let dist: number | null = null;
    if (l.latitude != null && l.longitude != null) {
      dist = Math.round(haversineMeters(napPoint, { lat: l.latitude, lng: l.longitude }));
      // Rastrear lead mais próximo (independente de descarte)
      if (stages.nearest_lead == null || dist < stages.nearest_lead.distancia_m) {
        stages.nearest_lead = {
          endereco: `${l.logradouro || "?"}, ${l.numero || "SN"}`,
          cep: l.cep || "",
          distancia_m: dist,
        };
      }
    }
    let motivo: string | null = null;
    if (clienteAtivo) {
      stages.discarded_active_clients++;
      motivo = "cliente_ativo";
    } else if (dist != null && dist > raio) {
      stages.discarded_out_of_radius++;
      motivo = "fora_do_raio";
    } else if (dist == null && !ruaBateNoRaio) {
      // Sem geo E rua não é uma das que estão no raio → CEP genérico.
      // Descarta explicitamente para não inflar oportunidades.
      stages.leads_filtrados_por_rua++;
      motivo = "cep_generico";
    } else if (dist == null) {
      // Sem geo mas a rua bate com o raio → aceita como candidato.
      candidatas++;
      motivo = "sem_geo_lead";
    } else {
      candidatas++;
    }
    if (motivo && stages.discarded_samples.length < 10) {
      stages.discarded_samples.push({
        endereco: `${l.logradouro || "?"}, ${l.numero || "SN"}`,
        cep: l.cep || "",
        motivo,
        distancia_m: dist,
        cliente_ativo: clienteAtivo,
      });
    }
  }
  stages.final_opportunities = candidatas;
  base.active_clients_count = stages.discarded_active_clients;
  base.opportunities_count = candidatas;

  if (candidatas === 0) {
    // Distinguimos motivo final observando as contagens reais
    let finalReason = "sem_candidatos_no_raio";
    if (stages.discarded_active_clients > 0
        && stages.discarded_out_of_radius === 0
        && stages.leads_filtrados_por_rua === 0) {
      finalReason = "somente_clientes_ativos";
    } else if (stages.leads_filtrados_por_rua > 0
        && stages.discarded_out_of_radius === 0
        && stages.discarded_active_clients === 0) {
      finalReason = "somente_cep_generico";
    }
    return {
      row: { ...base, reason: finalReason, error: dsError },
      stages,
    };
  }
  return { row: { ...base, eligible: true, reason: "ok", error: dsError }, stages };
}
  stages.final_opportunities = candidatas;
  base.active_clients_count = stages.discarded_active_clients;
  base.opportunities_count = candidatas;

  if (candidatas === 0) {
    // Distinguimos motivo final observando as contagens reais
    let finalReason = "sem_candidatos_no_raio";
    if (stages.discarded_active_clients > 0 && stages.discarded_out_of_radius === 0) {
      finalReason = "somente_clientes_ativos";
    }
    return {
      row: { ...base, reason: finalReason, error: dsError },
      stages,
    };
  }
  return { row: { ...base, eligible: true, reason: "ok", error: dsError }, stages };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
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

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const body = await req.json().catch(() => ({}));

    const isBatch = body?.batch === true;
    const maxAgeHours = Math.max(1, Math.min(Number(body?.max_age_hours ?? 24), 24 * 30));
    const limit = Math.max(1, Math.min(Number(body?.limit ?? 10), 30));

    let naps: any[] = [];
    if (!isBatch) {
      const prefixo = String(body?.prefixo_nap ?? "").trim();
      if (!prefixo) {
        return new Response(JSON.stringify({ error: "prefixo_nap obrigatório" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { data: nap } = await admin.from("nap_commercial").select("*").eq("prefixo_nap", prefixo).maybeSingle();
      if (!nap) {
        return new Response(JSON.stringify({ error: "NAP não encontrada" }), {
          status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      naps = [nap];
    } else {
      const cutoff = new Date(Date.now() - maxAgeHours * 3600 * 1000).toISOString();
      const { data: napsAll } = await admin
        .from("nap_commercial").select("*").gt("livres", 0).limit(500);
      const { data: elig } = await admin
        .from("atlas_nap_eligibility").select("prefixo_nap, checked_at");
      const eligMap = new Map<string, string>();
      for (const e of (elig as any[]) ?? []) eligMap.set(e.prefixo_nap, e.checked_at);
      const stale = ((napsAll as any[]) ?? []).filter((n) => {
        const c = eligMap.get(String(n.prefixo_nap));
        return !c || c < cutoff;
      });
      stale.sort((a, b) => (Number(b.livres) || 0) - (Number(a.livres) || 0));
      naps = stale.slice(0, limit);
    }

    const results: Array<EligibilityRow & { stages?: StageLog }> = [];
    for (const nap of naps) {
      try {
        const { row, stages } = await validateNap(admin, nap, DS_KEY!, DS_BASE);
        await admin.from("atlas_nap_eligibility").upsert(row, { onConflict: "prefixo_nap" });
        console.log(`[eligibility] ${row.prefixo_nap} eligible=${row.eligible} reason=${row.reason}`, stages);
        results.push({ ...row, stages });
      } catch (e) {
        const row: EligibilityRow = {
          prefixo_nap: String(nap.prefixo_nap),
          eligible: false, reason: "erro_interno",
          has_geo: false, has_addresses: false, has_datastone: false, has_leads: false,
          opportunities_count: 0, addresses_count: 0, active_clients_count: 0,
          error: String((e as Error)?.message ?? e).slice(0, 300),
          checked_at: new Date().toISOString(),
        };
        await admin.from("atlas_nap_eligibility").upsert(row, { onConflict: "prefixo_nap" });
        console.error(`[eligibility] ${row.prefixo_nap} erro:`, e);
        results.push(row);
      }
    }

    return new Response(JSON.stringify({ results, count: results.length }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("[atlas-nap-eligibility] fatal:", e);
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
