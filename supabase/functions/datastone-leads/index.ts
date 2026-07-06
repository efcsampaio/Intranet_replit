// datastone-leads
// Backend para o Radar Comercial (Projeto Atlas) — consulta a API Data Stone
// (/persons/search/?zip_code=...) por CEP, normaliza, deduplica por endereço
// e cruza com clientes ativos K2. Nunca expõe a API key para o frontend.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DEFAULT_BASE = "https://api.datastone.com.br/v1";
const MAX_QUERIES = 50; // cap de queries (cep+address) por chamada
const QUERY_CONCURRENCY = 6;

// ---------- Normalização ----------
function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}
function normStr(s: unknown): string {
  return stripAccents(String(s ?? "").trim().toUpperCase()).replace(/\s+/g, " ");
}
function normCep(s: unknown): string {
  return String(s ?? "").replace(/\D+/g, "").padStart(8, "0").slice(-8);
}
function normNumero(s: unknown): string {
  const raw = String(s ?? "").trim().toUpperCase();
  if (!raw || raw === "SN" || raw === "S/N") return "SN";
  return raw.replace(/\s+/g, "");
}
function normComplemento(s: unknown): string {
  return normStr(s).replace(/[.,;]/g, "");
}
function normPhone(s: unknown): string {
  return String(s ?? "").replace(/\D+/g, "");
}
function addressKey(a: {
  cep: string; logradouro: string; numero: string; complemento: string;
}): string {
  return [
    normCep(a.cep),
    normStr(a.logradouro),
    normNumero(a.numero),
    normComplemento(a.complemento),
  ].join("|");
}

// ---------- Tipos normalizados ----------
interface NormalizedPerson {
  nome: string;
  cpf_hash?: string;
  telefone?: string;
  whatsapp?: string;
  email?: string;
}
interface NormalizedLead {
  address_key: string;
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
  cep: string;
  latitude: number | null;
  longitude: number | null;
  origem: string;
  score_confiabilidade: number;
  moradores: NormalizedPerson[];
  cliente_ativo_k2: boolean;
}

// Data Stone /persons/search/ retorna itens no formato aproximado:
// { name, cpf, phones:[{number, is_whatsapp}], addresses:[{street, number, complement, neighborhood, city, uf, zip_code, latitude, longitude}], emails:[{email}] }
// Fazemos parsing defensivo para não quebrar se o schema variar.
function extractAddresses(item: any): any[] {
  if (Array.isArray(item?.addresses)) return item.addresses;
  if (Array.isArray(item?.enderecos)) return item.enderecos;
  if (item?.address) return [item.address];
  return [];
}
function extractPhones(item: any): Array<{ number: string; is_whatsapp?: boolean }> {
  const raw = item?.phones ?? item?.telefones ?? [];
  return (Array.isArray(raw) ? raw : []).map((p: any) => ({
    number: normPhone(p?.number ?? p?.numero ?? p),
    is_whatsapp: Boolean(p?.is_whatsapp ?? p?.whatsapp),
  })).filter((p) => p.number.length >= 10);
}
function extractEmails(item: any): string[] {
  const raw = item?.emails ?? [];
  return (Array.isArray(raw) ? raw : [])
    .map((e: any) => String(e?.email ?? e ?? "").trim().toLowerCase())
    .filter(Boolean);
}

// Hash pseudo-anônimo do CPF para não guardar CPF cru se um dia persistirmos.
async function sha256(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function normalizeItem(item: any, requestedCep: string): NormalizedLead[] {
  const addrs = extractAddresses(item);
  const phones = extractPhones(item);
  const emails = extractEmails(item);
  const nome = normStr(item?.name ?? item?.nome ?? "").slice(0, 120);
  const cpfDigits = normPhone(item?.cpf ?? item?.CPF ?? "");
  const primaryPhone = phones[0]?.number;
  const whatsapp = phones.find((p) => p.is_whatsapp)?.number;
  const email = emails[0];

  const person: NormalizedPerson = { nome, telefone: primaryPhone, whatsapp, email };

  if (addrs.length === 0) {
    return [];
  }

  return addrs
    .map((a: any) => {
      const cep = normCep(a?.zip_code ?? a?.cep ?? requestedCep);
      const logradouro = normStr(a?.street ?? a?.logradouro ?? "");
      const numero = normNumero(a?.number ?? a?.numero);
      const complemento = normStr(a?.complement ?? a?.complemento ?? "");
      const bairro = normStr(a?.neighborhood ?? a?.bairro ?? "");
      const cidade = normStr(a?.city ?? a?.cidade ?? "");
      const uf = normStr(a?.uf ?? a?.state ?? "").slice(0, 2);
      const latitude = a?.latitude != null ? Number(a.latitude) : null;
      const longitude = a?.longitude != null ? Number(a.longitude) : null;

      // score de confiabilidade heurístico
      let score = 40;
      if (whatsapp) score += 25;
      else if (primaryPhone) score += 12;
      if (email) score += 5;
      if (latitude && longitude) score += 10;
      if (logradouro && numero !== "SN") score += 10;
      if (cpfDigits) score += 5;
      score = Math.min(100, score);

      return {
        address_key: addressKey({ cep, logradouro, numero, complemento }),
        logradouro, numero, complemento, bairro, cidade, uf, cep,
        latitude, longitude,
        origem: "datastone",
        score_confiabilidade: score,
        moradores: [person],
        cliente_ativo_k2: false,
      } as NormalizedLead;
    })
    .filter((l) => !!l.logradouro);
}

// Deduplica por address_key mesclando moradores e mantendo o maior score.
function deduplicate(leads: NormalizedLead[]): NormalizedLead[] {
  const byKey = new Map<string, NormalizedLead>();
  for (const l of leads) {
    const existing = byKey.get(l.address_key);
    if (!existing) {
      byKey.set(l.address_key, { ...l, moradores: [...l.moradores] });
      continue;
    }
    // merge moradores (por nome+telefone)
    const seen = new Set(existing.moradores.map((m) => `${m.nome}|${m.telefone ?? ""}`));
    for (const m of l.moradores) {
      const k = `${m.nome}|${m.telefone ?? ""}`;
      if (!seen.has(k) && m.nome) {
        existing.moradores.push(m);
        seen.add(k);
      }
    }
    existing.score_confiabilidade = Math.max(existing.score_confiabilidade, l.score_confiabilidade);
  }
  return [...byKey.values()];
}

// ---------- Cross-check com clientes ativos K2 ----------
async function markK2Clients(
  supa: ReturnType<typeof createClient>,
  leads: NormalizedLead[],
): Promise<number> {
  if (leads.length === 0) return 0;
  const ceps = [...new Set(leads.map((l) => l.cep))].filter((c) => c && c.length === 8);
  if (ceps.length === 0) return 0;

  // Tenta clientes_ixc: ativo + CEP.
  // Se a tabela não tiver essas colunas, retorna vazio silenciosamente.
  const { data, error } = await supa
    .from("clientes_ixc" as any)
    .select("endereco, numero, complemento, cep, status")
    .in("cep", ceps.map((c) => c) as any)
    .limit(5000);
  if (error) {
    console.warn("[datastone] falha ao checar clientes_ixc:", error.message);
    return 0;
  }
  const ativos = new Set<string>();
  for (const c of (data as any[]) ?? []) {
    const st = String(c?.status ?? "").toLowerCase();
    if (st && !st.startsWith("ativ")) continue;
    ativos.add(addressKey({
      cep: c.cep,
      logradouro: c.endereco ?? "",
      numero: c.numero ?? "",
      complemento: c.complemento ?? "",
    }));
  }
  let removed = 0;
  for (const l of leads) {
    if (ativos.has(l.address_key)) {
      l.cliente_ativo_k2 = true;
      removed++;
    }
  }
  return removed;
}

// ---------- HTTP fanout com concorrência limitada ----------
async function withConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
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
    const DS_KEY = Deno.env.get("DATASTONE_API_KEY");
    const DS_BASE = Deno.env.get("DATASTONE_BASE_URL") || DEFAULT_BASE;
    if (!DS_KEY) {
      return new Response(JSON.stringify({ error: "DATASTONE_API_KEY não configurado" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Auth do usuário (identidade real) — provedor é chamado com a chave do servidor.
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

    // Só quem tem a permissão do módulo Atlas
    const { data: profile } = await userClient
      .from("profiles").select("role, extra_sidebar_items").eq("id", user.id).maybeSingle();
    const hasAtlas = Array.isArray((profile as any)?.extra_sidebar_items)
      && (profile as any).extra_sidebar_items.includes("atlas");
    const isAdmin = String((profile as any)?.role || "") === "admin";
    if (!hasAtlas && !isAdmin) {
      return new Response(JSON.stringify({ error: "sem permissão para o módulo Atlas" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const bbox = body?.bbox ?? null;

    // Aceita dois formatos:
    //   1) legado: { ceps: string[] }
    //   2) novo:   { queries: Array<{ cep, address?, uf? }> }
    // O formato novo permite filtrar por rua no upstream (evita retornar
    // centenas de leads espalhados em outros bairros do mesmo CEP genérico).
    type Query = { cep: string; address: string; uf: string };
    const rawQueries: unknown = body?.queries;
    const rawCeps: unknown = body?.ceps;
    let queries: Query[] = [];

    const normalizeAddress = (s: unknown) =>
      stripAccents(String(s ?? "").trim().toUpperCase())
        .replace(/^(RUA|AVENIDA|AV\.?|TRAVESSA|ALAMEDA|ESTRADA|PRA[CÇ]A|RODOVIA)\s+/i, "")
        .replace(/\s+/g, " ")
        .slice(0, 120);

    if (Array.isArray(rawQueries) && rawQueries.length > 0) {
      const seen = new Set<string>();
      for (const q of rawQueries as any[]) {
        const cep = normCep(q?.cep);
        if (cep.length !== 8 || cep === "00000000") continue;
        const address = normalizeAddress(q?.address);
        const uf = String(q?.uf ?? "").trim().toUpperCase().slice(0, 2);
        const key = `${cep}|${address}|${uf}`;
        if (seen.has(key)) continue;
        seen.add(key);
        queries.push({ cep, address, uf });
        if (queries.length >= MAX_QUERIES) break;
      }
    } else if (Array.isArray(rawCeps)) {
      // Compat: converte lista de CEPs em queries sem address.
      const seen = new Set<string>();
      for (const c of rawCeps as any[]) {
        const cep = normCep(c);
        if (cep.length !== 8 || cep === "00000000") continue;
        if (seen.has(cep)) continue;
        seen.add(cep);
        queries.push({ cep, address: "", uf: "" });
        if (queries.length >= MAX_QUERIES) break;
      }
    } else {
      return new Response(JSON.stringify({ error: "informe queries[] ou ceps[]" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (queries.length === 0) {
      return new Response(JSON.stringify({
        leads: [],
        stats: {
          leads_returned: 0, unique_addresses: 0, removed_by_active_client: 0,
          duration_ms: Date.now() - started, ceps: 0, queries: 0, queries_with_address: 0,
        },
      }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const queriesWithAddress = queries.filter((q) => q.address.length > 0).length;

    // Fanout controlado — cada query = 1 request Data Stone
    let lastStatus = 200;
    let apiError: string | null = null;
    const perQuery = await withConcurrency(queries, QUERY_CONCURRENCY, async (q) => {
      try {
        const params = new URLSearchParams({ zip_code: q.cep });
        if (q.address) params.set("address", q.address);
        if (q.uf) params.set("uf", q.uf);
        const resp = await fetch(`${DS_BASE}/persons/search/?${params.toString()}`, {
          headers: { Authorization: `Token ${DS_KEY}`, Accept: "application/json" },
        });
        lastStatus = resp.status;
        if (!resp.ok) {
          const txt = await resp.text();
          apiError = `HTTP ${resp.status}: ${txt.slice(0, 200)}`;
          console.warn(`[datastone] ${q.cep}${q.address ? "/" + q.address : ""} → ${apiError}`);
          return [] as NormalizedLead[];
        }
        const json = await resp.json().catch(() => ({}));
        const items: any[] = Array.isArray(json) ? json
          : Array.isArray(json?.results) ? json.results
          : Array.isArray(json?.data) ? json.data
          : Array.isArray(json?.persons) ? json.persons
          : [];
        return items.flatMap((it) => normalizeItem(it, q.cep));
      } catch (e) {
        apiError = String((e as Error)?.message ?? e).slice(0, 200);
        console.warn(`[datastone] ${q.cep} erro: ${apiError}`);
        return [] as NormalizedLead[];
      }
    });

    const flat = perQuery.flat();
    const deduped = deduplicate(flat);
    const removed = await markK2Clients(userClient, deduped);
    const durationMs = Date.now() - started;
    const uniqueCeps = new Set(queries.map((q) => q.cep)).size;

    // Log
    await userClient.from("datastone_query_log" as any).insert({
      requester_id: user.id,
      provider: "datastone",
      ceps: Array.from(new Set(queries.map((q) => q.cep))),
      bbox,
      leads_returned: flat.length,
      unique_addresses: deduped.length,
      removed_by_active_client: removed,
      duration_ms: durationMs,
      http_status: lastStatus,
      error: apiError,
    });

    return new Response(JSON.stringify({
      leads: deduped,
      stats: {
        leads_returned: flat.length,
        unique_addresses: deduped.length,
        removed_by_active_client: removed,
        duration_ms: durationMs,
        ceps: uniqueCeps,
        queries: queries.length,
        queries_with_address: queriesWithAddress,
        http_status: lastStatus,
        error: apiError,
      },
    }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("[datastone-leads] fatal:", e);
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
