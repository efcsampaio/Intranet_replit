// datastone-probe
// Sonda de auditoria isolada — executa DUAS consultas contra a Data Stone
// (A: só zip_code | B: zip_code + address + uf) e compara os resultados.
// Objetivo: encerrar dúvida sobre se o parâmetro `address` é honrado.
// NÃO altera nenhuma regra do Atlas.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DEFAULT_BASE = "https://api.datastone.com.br/v1";

function normCep(s: unknown): string {
  return String(s ?? "").replace(/\D+/g, "").padStart(8, "0").slice(-8);
}
function stripAccents(s: string) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}
function normalizeAddress(s: unknown) {
  return stripAccents(String(s ?? "").trim().toUpperCase())
    .replace(/^(RUA|AVENIDA|AV\.?|TRAVESSA|ALAMEDA|ESTRADA|PRA[CÇ]A|RODOVIA)\s+/i, "")
    .replace(/\s+/g, " ")
    .slice(0, 120);
}
function maskUrl(u: string, token: string) {
  return u.replace(token, "***TOKEN***");
}

async function runQuery(base: string, token: string, params: Record<string, string>) {
  const qs = new URLSearchParams(params).toString();
  const url = `${base}/persons/search/?${qs}`;
  const started = Date.now();
  try {
    const resp = await fetch(url, {
      headers: { Authorization: `Token ${token}`, Accept: "application/json" },
    });
    const text = await resp.text();
    let count = 0;
    let sample: any = null;
    let parsed: any = null;
    try {
      parsed = JSON.parse(text);
      const items: any[] = Array.isArray(parsed) ? parsed
        : Array.isArray(parsed?.results) ? parsed.results
        : Array.isArray(parsed?.data) ? parsed.data
        : Array.isArray(parsed?.persons) ? parsed.persons
        : [];
      count = items.length;
      sample = items.slice(0, 3).map((it) => ({
        name: it?.name ?? it?.nome,
        addresses: (it?.addresses ?? it?.enderecos ?? []).slice(0, 1),
      }));
    } catch {
      /* keep raw */
    }
    return {
      url_masked: maskUrl(url, token),
      params,
      http_status: resp.status,
      count,
      duration_ms: Date.now() - started,
      body_top_keys: parsed && typeof parsed === "object" ? Object.keys(parsed).slice(0, 8) : null,
      raw_preview: text.slice(0, 400),
      sample,
    };
  } catch (e) {
    return {
      url_masked: maskUrl(url, token),
      params,
      http_status: 0,
      count: 0,
      duration_ms: Date.now() - started,
      error: String((e as Error)?.message ?? e),
    };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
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
    // Debug tool — exige apenas usuário autenticado (o modal já é gated no front).


    const body = await req.json().catch(() => ({}));
    const mode = String(body?.mode ?? "compare");

    // -------- MODE: enrich — testa endpoints enriquecidos p/ 1 CPF ----------
    if (mode === "enrich") {
      const cpfRaw = String(body?.cpf ?? "").replace(/\D+/g, "");
      if (!cpfRaw) {
        return new Response(JSON.stringify({ error: "cpf obrigatório em mode=enrich" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const cepEnrich = normCep(body?.cep);

      // Sonda vários endpoints candidatos. Cada resultado inclui URL mascarada,
      // status HTTP, prévia crua e chaves top-level do payload.
      async function probeUrl(pathAndQs: string) {
        const url = `${DS_BASE}${pathAndQs}`;
        const started = Date.now();
        try {
          const resp = await fetch(url, {
            headers: { Authorization: `Token ${DS_KEY}`, Accept: "application/json" },
          });
          const text = await resp.text();
          let parsed: any = null;
          try { parsed = JSON.parse(text); } catch { /* raw */ }
          // Heurística: procura qualquer chave que contenha "address", "endereco", "logradouro", "rua", "street"
          const flatKeys: string[] = [];
          const walk = (obj: any, path: string, depth = 0) => {
            if (depth > 4 || obj === null || typeof obj !== "object") return;
            for (const k of Object.keys(obj)) {
              const p = path ? `${path}.${k}` : k;
              if (/address|endere[cç]o|logradouro|rua|street|zip|cep/i.test(k)) flatKeys.push(p);
              if (typeof obj[k] === "object") walk(obj[k], p, depth + 1);
            }
          };
          walk(parsed, "");
          return {
            url_masked: maskUrl(url, DS_KEY!),
            http_status: resp.status,
            duration_ms: Date.now() - started,
            body_top_keys: parsed && typeof parsed === "object" ? Object.keys(parsed).slice(0, 20) : null,
            address_like_keys_found: [...new Set(flatKeys)].slice(0, 20),
            raw_preview: text.slice(0, 800),
          };
        } catch (e) {
          return {
            url_masked: maskUrl(url, DS_KEY!),
            http_status: 0,
            duration_ms: Date.now() - started,
            error: String((e as Error)?.message ?? e),
          };
        }
      }

      console.log(`[ds-probe] enrich cpf=${cpfRaw}`);

      const candidates = [
        { name: "1_persons_by_cpf", path: `/persons/${cpfRaw}/` },
        { name: "2_persons_by_cpf_noslash", path: `/persons/${cpfRaw}` },
        { name: "3_persons_search_by_cpf", path: `/persons/search/?cpf=${cpfRaw}` },
        { name: "4_search_include_addresses", path: `/persons/search/?zip_code=${cepEnrich || ""}&include=addresses` },
        { name: "5_search_detail_full", path: `/persons/search/?zip_code=${cepEnrich || ""}&detail=full` },
        { name: "6_search_expand_addresses", path: `/persons/search/?zip_code=${cepEnrich || ""}&expand=addresses` },
        { name: "7_persons_addresses", path: `/persons/${cpfRaw}/addresses/` },
        { name: "8_addresses_by_cpf", path: `/addresses/?cpf=${cpfRaw}` },
      ];

      const results: Record<string, any> = {};
      for (const c of candidates) {
        results[c.name] = await probeUrl(c.path);
        console.log(`[ds-probe] enrich ${c.name} status=${results[c.name].http_status}`);
      }

      return new Response(JSON.stringify({ mode: "enrich", cpf: cpfRaw, cep: cepEnrich || null, results }, null, 2), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // -------- MODE: compare (padrão original A vs B) -----------------------
    const cep = normCep(body?.cep);
    const address = normalizeAddress(body?.address);
    const uf = String(body?.uf ?? "").trim().toUpperCase().slice(0, 2);

    if (cep.length !== 8) {
      return new Response(JSON.stringify({ error: "cep inválido" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    console.log(`[ds-probe] iniciando cep=${cep} address="${address}" uf=${uf}`);

    const A = await runQuery(DS_BASE, DS_KEY, { zip_code: cep });
    console.log(`[ds-probe] A url=${A.url_masked} status=${A.http_status} count=${A.count}`);

    const paramsB: Record<string, string> = { zip_code: cep };
    if (address) paramsB.address = address;
    if (uf) paramsB.uf = uf;
    const B = await runQuery(DS_BASE, DS_KEY, paramsB);
    console.log(`[ds-probe] B url=${B.url_masked} status=${B.http_status} count=${B.count}`);

    const verdict = A.count === B.count
      ? "Data Stone ignorou o parâmetro address."
      : "Filtro por address aplicado com sucesso.";
    console.log(`[ds-probe] verdict: ${verdict} (A=${A.count} B=${B.count})`);

    return new Response(JSON.stringify({ input: { cep, address, uf }, A, B, delta: A.count - B.count, verdict }, null, 2), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("[ds-probe] fatal:", e);
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
