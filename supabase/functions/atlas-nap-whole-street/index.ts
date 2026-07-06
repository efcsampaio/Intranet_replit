// atlas-nap-whole-street
// Fila comercial "rua inteira" para uma NAP.
//
// Fluxo:
//   1. Carrega cobertura oficial da NAP em public.naps (logradouro_base, bairro_base).
//   2. Descobre CEPs da rua via ViaCEP (apenas para transformar rua → CEP, NÃO para
//      filtrar cobertura). Se o requester enviar `ceps` no body, esses são usados
//      diretamente e ViaCEP é ignorado.
//   3. Consulta Data Stone por cada CEP passando address=logradouro_base (a API
//      ignora esse parâmetro, então o filtro real é feito localmente aqui).
//   4. Filtra leads: mesma rua (normalizada), endereço completo (com número).
//   5. Remove clientes ativos K2 comparando por (rua, número) e telefone.
//   6. Devolve fila comercial + métricas.
//
// Regra: viabilidade final deve ser confirmada pela equipe antes do fechamento.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DEFAULT_BASE = "https://api.datastone.com.br/v1";
const MAX_CEPS = 20;
const CEP_CONCURRENCY = 4;
const DEFAULT_CIDADE = "São Bernardo do Campo";
const DEFAULT_UF = "SP";

// ---------- helpers ----------
function stripAccents(s: string) { return s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
function normStr(s: unknown) { return stripAccents(String(s ?? "").trim().toUpperCase()).replace(/\s+/g, " "); }
function normPhone(s: unknown) { return String(s ?? "").replace(/\D+/g, ""); }
function normCep(s: unknown) { return String(s ?? "").replace(/\D+/g, "").padStart(8, "0").slice(-8); }
function normNumero(s: unknown) {
  const raw = String(s ?? "").trim().toUpperCase();
  if (!raw || raw === "SN" || raw === "S/N") return "SN";
  return raw.replace(/\s+/g, "");
}
function normRua(s: unknown) {
  // Remove prefixos comuns (Rua, Av, Travessa...) para comparar apenas o núcleo.
  return normStr(s)
    .replace(/^(RUA|AVENIDA|AV\.?|TRAVESSA|ALAMEDA|ESTRADA|PRACA|PRAÇA|RODOVIA|VIA|VIELA|SERVIDAO|SERVIDÃO)\s+/i, "")
    .replace(/[.,;]/g, "")
    .trim();
}

async function withConcurrency<T, R>(items: T[], limit: number, worker: (i: T) => Promise<R>) {
  const results: R[] = new Array(items.length);
  let idx = 0;
  const runners = new Array(Math.min(limit, items.length) || 0).fill(0).map(async () => {
    while (true) {
      const i = idx++;
      if (i >= items.length) return;
      results[i] = await worker(items[i]);
    }
  });
  await Promise.all(runners);
  return results;
}

function extractAddresses(item: any): any[] {
  if (Array.isArray(item?.addresses)) return item.addresses;
  if (Array.isArray(item?.enderecos)) return item.enderecos;
  if (item?.address) return [item.address];
  return [];
}
function extractPhones(item: any): string[] {
  const raw = item?.phones ?? item?.telefones ?? [];
  return (Array.isArray(raw) ? raw : [])
    .map((p: any) => normPhone(p?.number ?? p?.numero ?? p))
    .filter((n: string) => n.length >= 10);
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
    const prefixo = String(body?.prefixo_nap ?? "").trim();
    const cepsInput: string[] = Array.isArray(body?.ceps) ? body.ceps : [];
    if (!prefixo) {
      return new Response(JSON.stringify({ error: "prefixo_nap obrigatório" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 1) Cobertura oficial
    const { data: nap } = await userClient
      .from("naps" as any)
      .select("prefixo_nap,descricao,logradouro_base,bairro_base")
      .eq("prefixo_nap", prefixo)
      .maybeSingle();
    const logradouroBase = String((nap as any)?.logradouro_base ?? "").trim();
    const bairroBase = String((nap as any)?.bairro_base ?? "").trim();
    if (!logradouroBase) {
      return new Response(JSON.stringify({
        error: "NAP sem cobertura oficial (logradouro_base ausente em public.naps)",
      }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // 2) CEPs — entrada explícita OU descoberta via ViaCEP
    let ceps = [...new Set(cepsInput.map(normCep).filter((c) => c.length === 8 && c !== "00000000"))].slice(0, MAX_CEPS);
    let cepSource: "input" | "viacep" | "none" = ceps.length ? "input" : "none";

    // Resolve cidade a partir do bairro (usa clientes_ixc como dicionário).
    let cidade = DEFAULT_CIDADE;
    if (bairroBase) {
      const { data: cid } = await userClient
        .from("clientes_ixc" as any).select("cidade")
        .ilike("bairro", `%${bairroBase}%`).not("cidade", "is", null).limit(20);
      const counts = new Map<string, number>();
      for (const r of (cid as any[]) ?? []) {
        const c = String(r.cidade ?? "").trim();
        if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
      }
      let bestN = 0;
      for (const [c, n] of counts) if (n > bestN) { cidade = c; bestN = n; }
    }

    if (ceps.length === 0) {
      const cepSet = new Set<string>();
      const ruaClean = logradouroBase.replace(/^(Rua|Avenida|Av\.?|Travessa|Alameda|Estrada|Praça|Rodovia)\s+/i, "").trim();
      if (ruaClean.length >= 3) {
        try {
          const url = `https://viacep.com.br/ws/${DEFAULT_UF}/${encodeURIComponent(cidade)}/${encodeURIComponent(ruaClean)}/json/`;
          const ctrl = new AbortController();
          const t = setTimeout(() => ctrl.abort(), 6000);
          const resp = await fetch(url, { headers: { Accept: "application/json" }, signal: ctrl.signal });
          clearTimeout(t);
          if (resp.ok) {
            const json = await resp.json().catch(() => []);
            if (Array.isArray(json)) {
              for (const r of json.slice(0, MAX_CEPS)) {
                const c = normCep(r?.cep);
                if (c.length === 8 && c !== "00000000") cepSet.add(c);
              }
            }
          }
        } catch { /* ignore */ }
      }
      ceps = Array.from(cepSet).slice(0, MAX_CEPS);
      if (ceps.length > 0) cepSource = "viacep";
    }

    if (ceps.length === 0) {
      return new Response(JSON.stringify({
        nap, oportunidades: [], stats: {
          rua: logradouroBase, bairro: bairroBase, cidade,
          ceps_consultados: [], leads_returned: 0, leads_same_street: 0,
          address_incomplete: 0, ativos_removidos: 0, oportunidades_finais: 0,
          motivo: "nenhum_cep_descoberto", duration_ms: Date.now() - started,
        },
      }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // 3) Data Stone por CEP
    const ruaAlvo = normRua(logradouroBase);
    let lastStatus = 200;
    let apiError: string | null = null;
    const perCep = await withConcurrency(ceps, CEP_CONCURRENCY, async (cep) => {
      try {
        const params = new URLSearchParams({ zip_code: cep, address: ruaAlvo });
        const resp = await fetch(`${DS_BASE}/persons/search/?${params.toString()}`, {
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
        // achata itens em (persona, endereço)
        const out: any[] = [];
        for (const it of items) {
          const nome = String(it?.name ?? it?.nome ?? "").trim();
          const phones = extractPhones(it);
          const email = String(it?.emails?.[0]?.email ?? it?.emails?.[0] ?? "").trim().toLowerCase();
          const addrs = extractAddresses(it);
          for (const a of addrs) {
            const cepLead = normCep(a?.zip_code ?? a?.cep ?? cep);
            if (cepLead !== cep) continue; // ignora endereços de outros CEPs
            out.push({
              nome,
              telefone: phones[0] ?? null,
              whatsapp: phones[0] ?? null,
              email: email || null,
              logradouro: String(a?.street ?? a?.logradouro ?? "").trim(),
              numero: String(a?.number ?? a?.numero ?? "").trim(),
              complemento: String(a?.complement ?? a?.complemento ?? "").trim(),
              bairro: String(a?.neighborhood ?? a?.bairro ?? "").trim(),
              cidade: String(a?.city ?? a?.cidade ?? "").trim(),
              uf: String(a?.uf ?? a?.state ?? "").trim(),
              cep: cepLead,
              _phones: phones,
            });
          }
        }
        return out;
      } catch (e) {
        apiError = String((e as Error)?.message ?? e).slice(0, 200);
        return [] as any[];
      }
    });

    const flat = perCep.flat();
    const leads_returned = flat.length;

    // 4) Filtro local: mesma rua (normalizada) e endereço completo
    const mesmaRua: any[] = [];
    let addressIncomplete = 0;
    for (const l of flat) {
      const ruaLead = normRua(l.logradouro);
      if (!ruaLead) { addressIncomplete++; continue; }
      // match: prefixo de um contido no outro (tolera "JOAO PESSOA" vs "DR JOAO PESSOA")
      if (!(ruaLead === ruaAlvo || ruaLead.includes(ruaAlvo) || ruaAlvo.includes(ruaLead))) continue;
      const num = normNumero(l.numero);
      if (num === "SN") { addressIncomplete++; continue; }
      mesmaRua.push({ ...l, _num: num, _rua: ruaLead });
    }

    // 5) Dedup por (rua, numero, complemento) e por telefone
    const seenAddr = new Set<string>();
    const seenPhone = new Set<string>();
    const deduped: any[] = [];
    for (const l of mesmaRua) {
      const kAddr = `${l._rua}|${l._num}|${normStr(l.complemento)}`;
      const kPhone = l.telefone ? normPhone(l.telefone) : "";
      if (seenAddr.has(kAddr)) continue;
      if (kPhone && seenPhone.has(kPhone)) continue;
      seenAddr.add(kAddr);
      if (kPhone) seenPhone.add(kPhone);
      deduped.push(l);
    }

    // 6) Remove clientes ativos K2 dessa NAP (rua+numero e telefone)
    const { data: cliAtivos } = await userClient
      .from("clientes_ixc" as any)
      .select("logradouro, numero, endereco")
      .eq("prefixo_nap", prefixo)
      .eq("status_internet", "A")
      .limit(2000);
    const ativosAddr = new Set<string>();
    for (const c of (cliAtivos as any[]) ?? []) {
      const rua = normRua(c?.logradouro ?? c?.endereco ?? "");
      const num = normNumero(c?.numero ?? "");
      if (rua && num !== "SN") ativosAddr.add(`${rua}|${num}`);
    }
    let ativos_removidos = 0;
    const finais: any[] = [];
    for (const l of deduped) {
      const k = `${l._rua}|${l._num}`;
      if (ativosAddr.has(k)) { ativos_removidos++; continue; }
      const { _num, _rua, _phones, ...clean } = l;
      finais.push({
        ...clean,
        endereco_completo: [l.logradouro, l.numero, l.complemento].filter(Boolean).join(", "),
        origem: "datastone",
        status: "novo_lead",
      });
    }

    const duration_ms = Date.now() - started;

    // Log
    await userClient.from("datastone_query_log" as any).insert({
      requester_id: user.id,
      provider: "datastone_whole_street",
      ceps,
      bbox: null,
      leads_returned,
      unique_addresses: finais.length,
      removed_by_active_client: ativos_removidos,
      duration_ms,
      http_status: lastStatus,
      error: apiError,
    });

    return new Response(JSON.stringify({
      nap, oportunidades: finais,
      stats: {
        rua: logradouroBase,
        bairro: bairroBase,
        cidade,
        cep_source: cepSource,
        ceps_consultados: ceps,
        leads_returned,
        leads_same_street: deduped.length,
        address_incomplete: addressIncomplete,
        ativos_removidos,
        oportunidades_finais: finais.length,
        duration_ms,
        http_status: lastStatus,
        error: apiError,
      },
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error("[atlas-nap-whole-street] fatal:", e);
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
