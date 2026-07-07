// atlas-nap-eligibility v3.1 — Orquestrador (redeploy tag for 400 dump)
// Pipeline dividido em 5 pipes puros (em _shared/) + 1 pipe de persistência.
// Cada pipe emite contadores no objeto `stages`, permitindo rastrear
// exatamente onde a elegibilidade falhou. request_id propagado ponta-a-ponta.
//
// Pipes:
//   1. discoverStreetsInRadius (atlas-nap-discovery)   — ruas dentro do raio
//   2. discoverCepsPerStreet   (atlas-cep-discovery)   — CEPs por rua
//   3. buildDataStoneQueries   (atlas-datastone-query) — monta queries CEP×rua
//   4. (in-line) fanout Data Stone                     — chama API externa
//   5. filterLeadsByRadius     (atlas-spatial-filter)  — Haversine + clientes
//   6. persistEligibility      (atlas-eligibility-cache) — grava resultado
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { normCep, normStr, normNumero, stripStreetType } from "../_shared/atlas-address-normalizer.ts";
import { discoverStreetsInRadius, resolveCidade } from "../_shared/atlas-nap-discovery.ts";
import { discoverCepsPerStreet } from "../_shared/atlas-cep-discovery.ts";
import { buildDataStoneQueries, MAX_QUERIES } from "../_shared/atlas-datastone-query.ts";
import { filterLeadsByRadius, type RawLead } from "../_shared/atlas-spatial-filter.ts";
import { persistEligibility, type EligibilityRow } from "../_shared/atlas-eligibility-cache.ts";
import { enrichLeads, type EnrichStats } from "../_shared/atlas-enrich-leads.ts";
import { enrichLeadsLight } from "../_shared/atlas-enrich-leads-light.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-request-id",
};

const DEFAULT_BASE = "https://api.datastone.com.br/v1";
const RAIO_DEFAULT = 300;
const QUERY_CONCURRENCY = 6;
const DS_TIMEOUT_MS = 8000;
const DEFAULT_CIDADE = "São Bernardo do Campo";
const DEFAULT_UF = "SP";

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
  nap_lat: number | null;
  nap_lng: number | null;
  raio_usado_m: number;
  menor_distancia_m: number | null;
  rua_mais_proxima: string | null;
  bairro_rua_mais_proxima: string | null;
  top_ruas_proximas: Array<{ nome: string; bairro: string | null; dist_m: number }>;
  discarded_samples: Array<{
    endereco: string; cep: string; motivo: string;
    distancia_m: number | null; cliente_ativo: boolean;
  }>;
  ceps_by_street: Array<{ rua: string; ceps: string[] }>;
  nearest_lead: { endereco: string; cep: string; distancia_m: number } | null;
  queries_datastone: number;
  queries_with_address: number;
  leads_before_spatial_filter: number;
  leads_filtrados_por_rua: number;
  enrichment: EnrichStats | null;
  cpfs_from_datastone: number;
  cpfs_enriched_with_address: number;
  request_id: string;
}

function emptyStages(requestId: string): StageLog {
  return {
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
    enrichment: null,
    cpfs_from_datastone: 0, cpfs_enriched_with_address: 0,
    request_id: requestId,
  };
}

function emptyRow(prefixo: string, now: string): EligibilityRow {
  return {
    prefixo_nap: prefixo,
    eligible: false, reason: "nao_verificado",
    has_geo: false, has_addresses: false, has_datastone: false, has_leads: false,
    opportunities_count: 0, addresses_count: 0, active_clients_count: 0,
    error: null, checked_at: now,
  };
}

async function validateNap(client: any, nap: any, dsKey: string, dsBase: string, requestId: string) {
  const now = new Date().toISOString();
  const stages = emptyStages(requestId);
  const base = emptyRow(String(nap.prefixo_nap), now);

  // Pipe 0: geo
  if (nap.lat == null || nap.lng == null || isNaN(Number(nap.lat)) || isNaN(Number(nap.lng))) {
    return { row: { ...base, reason: "sem_geolocalizacao" }, stages };
  }
  base.has_geo = true;
  const napPoint = { lat: Number(nap.lat), lng: Number(nap.lng) };
  stages.nap_lat = napPoint.lat;
  stages.nap_lng = napPoint.lng;

  // cidade dominante do bairro
  const cidade = await resolveCidade(client, nap.bairro ?? null, DEFAULT_CIDADE);
  stages.cidade_usada = cidade;

  // Pipe 1: descobrir ruas no raio
  const disc = await discoverStreetsInRadius(client, napPoint, RAIO_DEFAULT, nap.bairro ?? null);
  stages.streets_scanned = disc.streets_scanned;
  stages.streets_in_radius = disc.streets_in_radius.length;
  if (disc.top_closest.length > 0) {
    stages.menor_distancia_m = disc.top_closest[0].dist_m;
    stages.rua_mais_proxima = disc.top_closest[0].nome;
    stages.bairro_rua_mais_proxima = disc.top_closest[0].bairro;
    stages.top_ruas_proximas = disc.top_closest.map((s) => ({
      nome: s.nome, bairro: s.bairro, dist_m: s.dist_m,
    }));
  }
  if (disc.streets_in_radius.length === 0) {
    return { row: { ...base, reason: "sem_ruas_no_raio" }, stages };
  }

  // Pipe 2: descobrir CEPs por rua
  const cepRes = await discoverCepsPerStreet(
    client, String(nap.prefixo_nap), disc.streets_in_radius, DEFAULT_UF, cidade,
  );
  stages.ceps_from_installation = cepRes.ceps_from_installation;
  stages.ceps_from_viacep = cepRes.ceps_from_viacep;
  stages.ceps_total_unique = cepRes.ceps_all.length;
  stages.ceps_by_street = cepRes.ceps_by_street;
  base.addresses_count = cepRes.ceps_all.length;
  if (cepRes.ceps_all.length === 0) {
    return { row: { ...base, reason: "sem_ceps_descobertos" }, stages };
  }
  base.has_addresses = true;

  // Pipe 3: montar queries Data Stone.
  // IMPORTANTE (Caminho B): a probe A vs B provou que o filtro `address`
  // da Data Stone retorna 0. Portanto usamos SÓ CEP no search e depois
  // enriquecemos CPF→endereço via `/persons/{cpf}/` (com cache).
  const cepQueries = cepRes.ceps_all.slice(0, MAX_QUERIES).map((cep) => ({ cep }));
  stages.queries_datastone = cepQueries.length;
  stages.queries_with_address = 0;
  console.log(`[atlas-nap-eligibility] req=${requestId} prefixo=${nap.prefixo_nap} cep-queries=${cepQueries.length}`);

  // Pipe 4: fanout Data Stone (CEP-only, coleta CPFs)
  // PLANO C: NÃO enriquecemos CPF→endereço (endpoint /persons/{cpf}/ está
  // com quota esgotada). Confiamos que a lista de CEPs já foi restringida
  // às ruas dentro do raio; cada CPF único vira uma oportunidade.
  let dsError: string | null = null;
  const perQuery = await withConcurrency(cepQueries, QUERY_CONCURRENCY, async (q) => {
    stages.datastone_calls++;
    try {
      const params = new URLSearchParams({ zip_code: q.cep });
      const url = `${dsBase}/persons/search/?${params.toString()}`;
      const resp = await fetchWithTimeout(
        url,
        { headers: { Authorization: `Token ${dsKey}`, Accept: "application/json", "X-Request-ID": requestId } },
        DS_TIMEOUT_MS,
      );
      if (!resp.ok) { dsError = `HTTP ${resp.status}`; return [] as Array<{cpf:string;cep:string}>; }
      stages.datastone_ok++;
      const json = await resp.json().catch(() => ({}));
      const items: any[] = Array.isArray(json) ? json
        : Array.isArray(json?.results) ? json.results
        : Array.isArray(json?.data) ? json.data
        : Array.isArray(json?.persons) ? json.persons : [];
      stages.datastone_leads += items.length;
      const out: Array<{cpf:string;cep:string}> = [];
      for (const it of items) {
        const cpf = String(it?.cpf ?? "").replace(/\D+/g, "");
        if (cpf.length >= 11) out.push({ cpf, cep: normCep(q.cep) });
      }
      return out;
    } catch (e) {
      dsError = String((e as Error)?.message ?? e).slice(0, 200);
      return [] as Array<{cpf:string;cep:string}>;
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

  // Pipe 4.5 (PLANO C+): dedup por CPF + enriquecimento LEVE top-N.
  // Score de promessa = ceps com menos leads primeiro (mais focados por rua),
  // depois ordem de descoberta. Pega top TOP_N_ENRICH CPFs únicos.
  const TOP_N_ENRICH = Number(Deno.env.get("ATLAS_ENRICH_TOP_N") ?? "50");
  const cpfCepMap = new Map<string, string>();
  const cpfPerCep = new Map<string, number>();
  for (const arr of perQuery) {
    for (const { cpf, cep } of arr) {
      if (!cpfCepMap.has(cpf)) cpfCepMap.set(cpf, cep);
      cpfPerCep.set(cep, (cpfPerCep.get(cep) ?? 0) + 1);
    }
  }
  const allUniqCpfs = Array.from(cpfCepMap.keys());
  // ordena CPFs pelo tamanho do bucket CEP (menor = mais focado)
  allUniqCpfs.sort((a, b) => {
    const ca = cpfPerCep.get(cpfCepMap.get(a)!) ?? 9999;
    const cb = cpfPerCep.get(cpfCepMap.get(b)!) ?? 9999;
    return ca - cb;
  });
  const topCpfs = allUniqCpfs.slice(0, TOP_N_ENRICH);
  stages.cpfs_from_datastone = allUniqCpfs.length;

  const { byCpf, stats: enrichStats } = await enrichLeadsLight(
    client, topCpfs, dsKey, dsBase, requestId, TOP_N_ENRICH,
  );
  stages.enrichment = {
    requested: enrichStats.requested,
    cache_hits: enrichStats.cache_hits,
    api_calls: enrichStats.api_calls,
    api_ok: enrichStats.api_ok,
    api_errors: enrichStats.api_errors,
    persisted: enrichStats.persisted,
    duration_ms: enrichStats.duration_ms,
    first_error: enrichStats.first_error,
    first_error_dump: (enrichStats as any).first_error_dump ?? null,
  } as unknown as EnrichStats;

  const cepsAllSet = new Set(cepRes.ceps_all.map((c) => normCep(c)));
  const dedup: RawLead[] = [];
  const seenKey = new Set<string>();
  for (const cpf of topCpfs) {
    const enr = byCpf.get(cpf);
    if (!enr || !enr.street) continue;
    const cepNorm = normCep(enr.postal_code ?? cpfCepMap.get(cpf) ?? "");
    if (cepNorm && cepsAllSet.size > 0 && !cepsAllSet.has(cepNorm)) continue;
    const key = `${cepNorm}|${normStr(enr.street)}|${normNumero(enr.number ?? "")}`;
    if (seenKey.has(key)) continue;
    seenKey.add(key);
    dedup.push({
      key,
      cep: cepNorm,
      logradouro: enr.street,
      numero: enr.number ?? "SN",
      latitude: null,
      longitude: null,
    });
  }
  stages.cpfs_enriched_with_address = dedup.length;
  stages.candidates_after_dedup = dedup.length;
  stages.leads_before_spatial_filter = dedup.length;

  // Pipe 6: dedup contra clientes ativos por street+número normalizado.
  // (clientes_ixc não expõe CPF, então o cruzamento fica no par rua/nº.)
  const { data: cli } = await client
    .from("clientes_ixc").select("logradouro, numero, status_cliente")
    .ilike("bairro", nap.bairro ? `%${nap.bairro}%` : "%%").limit(5000);
  const ativos = new Set<string>();
  for (const c of (cli as any[]) ?? []) {
    const st = String(c?.status_cliente ?? "").toLowerCase();
    if (st && !st.startsWith("ativ")) continue;
    ativos.add(normStr(c?.logradouro ?? "") + "|" + normNumero(c?.numero ?? ""));
  }

  // Pipe 5: filtro espacial + rua + clientes ativos.
  const filt = filterLeadsByRadius(dedup, napPoint, RAIO_DEFAULT, disc.streets_in_radius, ativos);
  stages.discarded_active_clients = filt.discarded_active_clients;
  stages.discarded_out_of_radius = filt.discarded_out_of_radius;
  stages.leads_filtrados_por_rua = filt.discarded_by_street;
  stages.nearest_lead = filt.nearest_lead;
  stages.discarded_samples = filt.samples;
  stages.final_opportunities = filt.eligible_count;
  base.active_clients_count = filt.discarded_active_clients;
  base.opportunities_count = filt.eligible_count;

  if (filt.eligible_count === 0) {
    let finalReason = "sem_candidatos_no_raio";
    if (filt.discarded_active_clients > 0 && filt.discarded_out_of_radius === 0 && filt.discarded_by_street === 0) {
      finalReason = "somente_clientes_ativos";
    } else if (filt.discarded_by_street > 0 && filt.discarded_out_of_radius === 0 && filt.discarded_active_clients === 0) {
      finalReason = "somente_cep_generico";
    }
    return { row: { ...base, reason: finalReason, error: dsError }, stages };
  }
  return { row: { ...base, eligible: true, reason: "ok", error: dsError }, stages };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const requestId = req.headers.get("x-request-id") ?? crypto.randomUUID();
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const DS_KEY = Deno.env.get("DATASTONE_API_KEY");
    const DS_BASE = Deno.env.get("DATASTONE_BASE_URL") || DEFAULT_BASE;
    if (!DS_KEY) {
      return new Response(JSON.stringify({ error: "DATASTONE_API_KEY não configurado", request_id: requestId }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json", "X-Request-ID": requestId },
      });
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace("Bearer ", "");
    const userClient = createClient(SUPABASE_URL, ANON, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: { user }, error: authErr } = await userClient.auth.getUser(token);
    if (authErr || !user) {
      return new Response(JSON.stringify({ error: "não autenticado", request_id: requestId }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json", "X-Request-ID": requestId },
      });
    }
    const { data: profile } = await userClient
      .from("profiles").select("role, extra_sidebar_items").eq("user_id", user.id).maybeSingle();
    const hasAtlas = Array.isArray((profile as any)?.extra_sidebar_items)
      && (profile as any).extra_sidebar_items.includes("atlas");
    const isAdmin = String((profile as any)?.role || "") === "admin";
    if (!hasAtlas && !isAdmin) {
      return new Response(JSON.stringify({ error: "sem permissão para o módulo Atlas", request_id: requestId }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json", "X-Request-ID": requestId },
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
        return new Response(JSON.stringify({ error: "prefixo_nap obrigatório", request_id: requestId }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json", "X-Request-ID": requestId },
        });
      }
      const { data: nap } = await admin.from("nap_commercial").select("*").eq("prefixo_nap", prefixo).maybeSingle();
      if (!nap) {
        return new Response(JSON.stringify({ error: "NAP não encontrada", request_id: requestId }), {
          status: 404, headers: { ...corsHeaders, "Content-Type": "application/json", "X-Request-ID": requestId },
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
        const { row, stages } = await validateNap(admin, nap, DS_KEY!, DS_BASE, requestId);
        await persistEligibility(admin, row);
        console.log(`[eligibility] req=${requestId} ${row.prefixo_nap} eligible=${row.eligible} reason=${row.reason}`, stages);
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
        await persistEligibility(admin, row);
        console.error(`[eligibility] req=${requestId} ${row.prefixo_nap} erro:`, e);
        results.push(row);
      }
    }

    return new Response(JSON.stringify({ results, count: results.length, request_id: requestId }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json", "X-Request-ID": requestId },
    });
  } catch (e) {
    console.error(`[atlas-nap-eligibility] req=${requestId} fatal:`, e);
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e), request_id: requestId }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json", "X-Request-ID": requestId },
    });
  }
});

// Imports mantidos para compatibilidade; alguns não são mais usados após
// a migração para PLANO C+ (enriquecimento leve top-N via enrichLeadsLight).
void MAX_QUERIES; void buildDataStoneQueries; void stripStreetType;
void extractAddresses; void enrichLeads;
type _EnrichStats = EnrichStats;
