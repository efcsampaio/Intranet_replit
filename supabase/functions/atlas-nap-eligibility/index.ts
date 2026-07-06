// atlas-nap-eligibility
// Valida se uma NAP consegue gerar oportunidades reais antes de entrar no ranking.
// Checagens (ordem):
//   1. NAP possui geolocalização válida?
//   2. Existem endereços conhecidos dentro do raio (installation_contacts com CEP)?
//   3. Data Stone respondeu (ao menos 1 CEP)?
//   4. Existem leads elegíveis (persons retornados)?
//   5. Após remover clientes ativos ainda sobra alguma oportunidade?
// Grava/atualiza atlas_nap_eligibility. Aceita: { prefixo_nap } OU
// { batch: true, limit: n, max_age_hours: n } para varrer NAPs sem cache fresco.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DEFAULT_BASE = "https://api.datastone.com.br/v1";
const RAIO_DEFAULT = 300;
const CEP_SAMPLE = 3; // consulta até 3 CEPs para validação
const DS_TIMEOUT_MS = 8000;

function stripAccents(s: string) { return s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
function normStr(s: unknown) { return stripAccents(String(s ?? "").trim().toUpperCase()).replace(/\s+/g, " "); }
function normCep(s: unknown) { return String(s ?? "").replace(/\D+/g, "").padStart(8, "0").slice(-8); }
function normNumero(s: unknown) {
  const raw = String(s ?? "").trim().toUpperCase();
  if (!raw || raw === "SN" || raw === "S/N") return "SN";
  return raw.replace(/\s+/g, "");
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

async function validateNap(
  client: any,
  nap: any,
  dsKey: string,
  dsBase: string,
): Promise<EligibilityRow> {
  const now = new Date().toISOString();
  const base: EligibilityRow = {
    prefixo_nap: String(nap.prefixo_nap),
    eligible: false,
    reason: "nao_verificado",
    has_geo: false,
    has_addresses: false,
    has_datastone: false,
    has_leads: false,
    opportunities_count: 0,
    addresses_count: 0,
    active_clients_count: 0,
    error: null,
    checked_at: now,
  };

  // 1) geolocalização
  if (nap.lat == null || nap.lng == null || isNaN(Number(nap.lat)) || isNaN(Number(nap.lng))) {
    return { ...base, reason: "sem_geolocalizacao" };
  }
  base.has_geo = true;
  const napPoint = { lat: Number(nap.lat), lng: Number(nap.lng) };

  // 2) endereços conhecidos (installation_contacts com CEP p/ esta NAP)
  const { data: napContacts } = await client
    .from("installation_contacts")
    .select("cep")
    .eq("prefixo_nap", String(nap.prefixo_nap))
    .not("cep", "is", null)
    .limit(50);
  const ceps = [
    ...new Set(((napContacts as any[]) ?? [])
      .map((r) => normCep(r.cep))
      .filter((c) => c.length === 8 && c !== "00000000"))
  ].slice(0, CEP_SAMPLE);
  if (ceps.length === 0) {
    return { ...base, reason: "sem_enderecos" };
  }
  base.has_addresses = true;
  base.addresses_count = ceps.length;

  // 3) Data Stone
  let dsOk = false;
  let dsLeads = 0;
  const flat: any[] = [];
  let dsError: string | null = null;
  for (const cep of ceps) {
    try {
      const resp = await fetchWithTimeout(
        `${dsBase}/persons/search/?zip_code=${cep}`,
        { headers: { Authorization: `Token ${dsKey}`, Accept: "application/json" } },
        DS_TIMEOUT_MS,
      );
      if (!resp.ok) { dsError = `HTTP ${resp.status}`; continue; }
      dsOk = true;
      const json = await resp.json().catch(() => ({}));
      const items: any[] = Array.isArray(json) ? json
        : Array.isArray(json?.results) ? json.results
        : Array.isArray(json?.data) ? json.data
        : Array.isArray(json?.persons) ? json.persons : [];
      dsLeads += items.length;
      for (const it of items) {
        for (const a of extractAddresses(it)) {
          flat.push({
            logradouro: String(a?.street ?? a?.logradouro ?? "").trim(),
            numero: String(a?.number ?? a?.numero ?? "").trim() || "SN",
            latitude: a?.latitude != null ? Number(a.latitude) : null,
            longitude: a?.longitude != null ? Number(a.longitude) : null,
          });
        }
      }
    } catch (e) {
      dsError = String((e as Error)?.message ?? e).slice(0, 200);
    }
  }
  if (!dsOk) {
    return { ...base, reason: "falha_datastone", error: dsError };
  }
  base.has_datastone = true;

  if (dsLeads === 0 || flat.length === 0) {
    return { ...base, reason: "sem_leads", error: dsError };
  }
  base.has_leads = true;

  // 4/5) filtrar clientes ativos + dentro do raio
  const { data: cli } = await client
    .from("clientes_ixc")
    .select("logradouro, numero, status_cliente")
    .ilike("bairro", nap.bairro ? `%${nap.bairro}%` : "%%")
    .limit(5000);
  const ativos = new Set<string>();
  for (const c of (cli as any[]) ?? []) {
    const st = String(c?.status_cliente ?? "").toLowerCase();
    if (st && !st.startsWith("ativ")) continue;
    ativos.add(normStr(c?.logradouro ?? "") + "|" + normNumero(c?.numero ?? ""));
  }

  let ativosContados = 0;
  let candidatas = 0;
  const raio = RAIO_DEFAULT;
  for (const l of flat) {
    const k = normStr(l.logradouro) + "|" + normNumero(l.numero);
    if (ativos.has(k)) { ativosContados++; continue; }
    if (l.latitude == null || l.longitude == null) { candidatas++; continue; }
    const d = haversineMeters(napPoint, { lat: l.latitude, lng: l.longitude });
    if (d <= raio) candidatas++;
  }
  base.active_clients_count = ativosContados;
  base.opportunities_count = candidatas;

  if (candidatas === 0) {
    return { ...base, reason: ativosContados > 0 ? "somente_clientes_ativos" : "sem_candidatos_no_raio", error: dsError };
  }

  return { ...base, eligible: true, reason: "ok", error: dsError };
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
    const limit = Math.max(1, Math.min(Number(body?.limit ?? 15), 50));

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
      // Prioriza NAPs com livres > 0 e cache antigo (ou inexistente)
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
      // Ordena por livres desc como proxy de prioridade
      stale.sort((a, b) => (Number(b.livres) || 0) - (Number(a.livres) || 0));
      naps = stale.slice(0, limit);
    }

    const results: EligibilityRow[] = [];
    for (const nap of naps) {
      try {
        const row = await validateNap(admin, nap, DS_KEY, DS_BASE);
        await admin.from("atlas_nap_eligibility").upsert(row, { onConflict: "prefixo_nap" });
        results.push(row);
      } catch (e) {
        const row: EligibilityRow = {
          prefixo_nap: String(nap.prefixo_nap),
          eligible: false,
          reason: "erro_interno",
          has_geo: false, has_addresses: false, has_datastone: false, has_leads: false,
          opportunities_count: 0, addresses_count: 0, active_clients_count: 0,
          error: String((e as Error)?.message ?? e).slice(0, 300),
          checked_at: new Date().toISOString(),
        };
        await admin.from("atlas_nap_eligibility").upsert(row, { onConflict: "prefixo_nap" });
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
