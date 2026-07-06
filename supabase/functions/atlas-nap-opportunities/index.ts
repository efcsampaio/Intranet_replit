// atlas-nap-opportunities
// Retorna a Fila de Oportunidades para uma NAP:
//   1. carrega dados da NAP (nap_commercial)
//   2. consulta Data Stone pelos CEPs informados (fallback: CEPs derivados de clientes_ixc/nap_faixa_numeracao)
//   3. filtra por raio (Haversine) a partir da lat/lng da NAP
//   4. remove endereços que já são clientes ativos (feito pelo datastone-leads)
//   5. ordena por proximidade + score
//   6. devolve top (livres * multiplicador), com métricas de descarte
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DEFAULT_BASE = "https://api.datastone.com.br/v1";
const MAX_CEPS = 30;
const CEP_CONCURRENCY = 4;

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

function normalizeItem(item: any, cepBusca: string) {
  const addrs = extractAddresses(item);
  return addrs.map((a) => {
    const cep = normCep(a?.zip_code ?? a?.cep ?? cepBusca);
    return {
      address_key: addressKey({
        cep,
        logradouro: a?.street ?? a?.logradouro ?? "",
        numero: a?.number ?? a?.numero ?? "",
        complemento: a?.complement ?? a?.complemento ?? "",
      }),
      logradouro: String(a?.street ?? a?.logradouro ?? "").trim(),
      numero: String(a?.number ?? a?.numero ?? "").trim() || "SN",
      complemento: String(a?.complement ?? a?.complemento ?? "").trim(),
      bairro: String(a?.neighborhood ?? a?.bairro ?? "").trim(),
      cidade: String(a?.city ?? a?.cidade ?? "").trim(),
      uf: String(a?.uf ?? a?.state ?? "").trim(),
      cep,
      latitude: a?.latitude != null ? Number(a.latitude) : null,
      longitude: a?.longitude != null ? Number(a.longitude) : null,
      score_confiabilidade: 60,
      cliente_ativo_k2: false,
    };
  });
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
    if (ceps.length === 0) {
      return new Response(JSON.stringify({
        nap, opportunities: [], stats: {
          leads_returned: 0, unique_addresses: 0, dentro_cobertura: 0,
          fora_cobertura: 0, ja_clientes: 0, ceps: 0, duration_ms: Date.now() - started,
          motivo: "sem_ceps_descobertos", raio_m, multiplicador, livres,
          streets_scanned: streetsScanned, streets_in_radius: streetsInRadius, viacep_added: viacepAdded,
        },
      }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }


    // Fanout Data Stone
    let lastStatus = 200;
    let apiError: string | null = null;
    const perCep = await withConcurrency(ceps, CEP_CONCURRENCY, async (cep) => {
      try {
        const resp = await fetch(`${DS_BASE}/persons/search/?zip_code=${cep}`, {
          headers: { Authorization: `Token ${DS_KEY}`, Accept: "application/json" },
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
        return items.flatMap((it) => normalizeItem(it, cep));
      } catch (e) {
        apiError = String((e as Error)?.message ?? e).slice(0, 200);
        return [] as any[];
      }
    });

    // Dedup por address_key
    const flat = perCep.flat();
    const byKey = new Map<string, any>();
    for (const l of flat) {
      if (!byKey.has(l.address_key)) byKey.set(l.address_key, l);
    }
    const deduped = Array.from(byKey.values());
    const leads_returned = flat.length;
    const unique_addresses = deduped.length;

    // Marca clientes ativos K2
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
    for (const l of deduped) {
      const k = normStr(l.logradouro) + "|" + normNumero(l.numero);
      if (ativos.has(k)) { l.cliente_ativo_k2 = true; ja_clientes++; }
    }

    // Filtra por raio (só quem tem lat/lng)
    const dentro: any[] = [];
    let fora_cobertura = 0;
    for (const l of deduped) {
      if (l.cliente_ativo_k2) continue;
      if (l.latitude == null || l.longitude == null) {
        // sem coord: assume dentro (herda do CEP da NAP), score menor
        dentro.push({ ...l, distancia_m: null, score: 55 });
        continue;
      }
      const d = haversineMeters(napPoint, { lat: l.latitude, lng: l.longitude });
      if (d > raio_m) { fora_cobertura++; continue; }
      // score: base 100 - penalidade proporcional à distância
      const score = Math.round(Math.max(30, 100 - (d / raio_m) * 40));
      dentro.push({ ...l, distancia_m: Math.round(d), score });
    }

    // Ordena e limita
    dentro.sort((a, b) => (b.score - a.score) || ((a.distancia_m ?? 9999) - (b.distancia_m ?? 9999)));
    const cap = Math.max(livres * multiplicador, livres > 0 ? multiplicador : 0);
    const top = cap > 0 ? dentro.slice(0, cap) : dentro;
    const duration_ms = Date.now() - started;

    // Log
    await userClient.from("datastone_query_log" as any).insert({
      requester_id: user.id,
      provider: "datastone_nap",
      ceps,
      bbox: null,
      leads_returned,
      unique_addresses,
      removed_by_active_client: ja_clientes,
      duration_ms,
      http_status: lastStatus,
      error: apiError,
    });

    console.log(`[opportunities] ${prefixo} source=${cepSource} ceps=${ceps.length} leads=${leads_returned} unique=${unique_addresses} dentro=${dentro.length} fora=${fora_cobertura} ativos=${ja_clientes} streets_scanned=${streetsScanned} streets_in_radius=${streetsInRadius} viacep_added=${viacepAdded}`);
    return new Response(JSON.stringify({
      nap,
      opportunities: top,
      stats: {
        leads_returned, unique_addresses,
        dentro_cobertura: dentro.length,
        fora_cobertura, ja_clientes,
        ceps: ceps.length,
        duration_ms, raio_m, multiplicador, livres,
        limite_fila: cap,
        http_status: lastStatus, error: apiError,
        cep_source: cepSource,
        streets_scanned: streetsScanned,
        streets_in_radius: streetsInRadius,
        viacep_added: viacepAdded,
      },
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  } catch (e) {
    console.error("[atlas-nap-opportunities] fatal:", e);
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
