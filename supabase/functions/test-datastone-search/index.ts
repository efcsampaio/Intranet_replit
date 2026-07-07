// test-datastone-search — diagnóstico direto da Data Stone /persons/search/
// Uso: POST { "cep": "09784000" }  ou GET ?cep=09784000
// Retorna status, latência, contagem, primeiros CPFs e sample do payload bruto.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const DEFAULT_BASE = "https://api.datastone.com.br/v1";

function pickCpf(p: any): string | null {
  const raw = p?.cpf ?? p?.document ?? p?.cpf_cnpj ?? p?.documento ?? null;
  if (!raw) return null;
  const d = String(raw).replace(/\D+/g, "");
  return d.length >= 11 ? d.slice(-11) : null;
}
function mask(cpf: string) {
  return cpf.length === 11 ? `${cpf.slice(0, 3)}.***.***-${cpf.slice(-2)}` : cpf;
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

    // Auth + gate (mesmo padrão do atlas-nap-opportunities)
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
      return new Response(JSON.stringify({ error: "sem permissão" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Extrai CEP (POST body ou query)
    let cepRaw = "";
    if (req.method === "POST") {
      const body = await req.json().catch(() => ({}));
      cepRaw = String(body?.cep ?? "").trim();
    }
    if (!cepRaw) {
      const url = new URL(req.url);
      cepRaw = url.searchParams.get("cep") ?? "";
    }
    const cep = cepRaw.replace(/\D+/g, "").padStart(8, "0").slice(-8);
    if (cep.length !== 8) {
      return new Response(JSON.stringify({ error: "cep inválido", cep_recebido: cepRaw }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const url = `${DS_BASE}/persons/search/?zip_code=${cep}`;
    const t0 = Date.now();
    let resp: Response;
    try {
      resp = await fetch(url, {
        headers: { Authorization: `Token ${DS_KEY}`, Accept: "application/json" },
      });
    } catch (e) {
      const dur = Date.now() - t0;
      return new Response(JSON.stringify({
        cep, url, http_status: null, latency_ms: dur,
        network_error: String((e as Error)?.message ?? e),
      }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const latency_ms = Date.now() - t0;
    const text = await resp.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* keep null */ }

    // Extrai lista independente do formato
    const items: any[] = Array.isArray(json) ? json
      : Array.isArray(json?.results) ? json.results
      : Array.isArray(json?.data) ? json.data
      : Array.isArray(json?.persons) ? json.persons : [];

    const cpfs = items.map(pickCpf).filter((c): c is string => !!c);
    const firstCpfsMasked = cpfs.slice(0, 3).map(mask);

    // Tenta identificar a "chave" de itens (results/data/persons/…) e outras chaves top-level
    const topLevelKeys = json && typeof json === "object" && !Array.isArray(json)
      ? Object.keys(json) : (Array.isArray(json) ? ["<array>"] : []);
    const sampleItem = items[0]
      ? Object.fromEntries(
          Object.entries(items[0]).slice(0, 12).map(([k, v]) => [
            k,
            typeof v === "string" ? v.slice(0, 80) :
            (Array.isArray(v) ? `[array len=${v.length}]` :
            (v && typeof v === "object" ? `{obj keys=${Object.keys(v).length}}` : v)),
          ]),
        )
      : null;

    // Dump curto se veio erro/estranho
    const rawSnippet = text.slice(0, 800);

    return new Response(JSON.stringify({
      cep,
      url,
      http_status: resp.status,
      http_ok: resp.ok,
      latency_ms,
      response_headers: Object.fromEntries(resp.headers.entries()),
      body_top_level_keys: topLevelKeys,
      body_length_chars: text.length,
      is_json: json !== null,
      items_count: items.length,
      cpfs_extracted: cpfs.length,
      first_cpfs_masked: firstCpfsMasked,
      sample_item_shape: sampleItem,
      raw_snippet: rawSnippet,
    }, null, 2), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  } catch (e) {
    console.error("[test-datastone-search] fatal:", e);
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
