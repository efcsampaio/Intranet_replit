// Edge function: conta cancelamentos do mês atual no IXC.
// Filtros (equivalente ao print do IXC):
// - data_cancelamento >= startDate e <= endDate
// - finalidade_motivo_cancelamento IN (A, C)
// - motivo_cancelamento_elegivel = S

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DEVLEM1_BASE_URL = "https://sistemak2.com.br/webservice/v1";
const CACHE_TTL_MS = 2 * 60 * 1000;

interface CacheEntry {
  expiresAt: number;
  count: number;
}
const cache = new Map<string, CacheEntry>();

async function ixcListar(
  apiToken: string,
  endpoint: string,
  body: Record<string, string>,
): Promise<{ total: string | number; registros: Array<Record<string, unknown>> }> {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(body)) params.append(k, v);

  const res = await fetch(`${DEVLEM1_BASE_URL}${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${btoa(apiToken)}`,
      ixcsoft: "listar",
    },
    body: params.toString(),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`IXC ${endpoint} ${res.status}: ${text.substring(0, 200)}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`IXC ${endpoint} resposta inválida`);
  }
}

async function contarCancelamentos(
  apiToken: string,
  startDate: string,
  endDate: string,
): Promise<number> {
  const grid = JSON.stringify([
    { TB: "cliente_contrato.data_cancelamento", OP: ">=", P: startDate },
    { TB: "cliente_contrato.data_cancelamento", OP: "<=", P: endDate },
    { TB: "cliente_contrato.finalidade_motivo_cancelamento", OP: "IN", P: "A,C" },
    { TB: "cliente_contrato.motivo_cancelamento_elegivel", OP: "=", P: "S" },
  ]);

  const data = await ixcListar(apiToken, "/cliente_contrato", {
    qtype: "cliente_contrato.data_cancelamento",
    query: "",
    session: "1",
    sortname: "cliente_contrato.data_cancelamento",
    sortorder: "desc",
    rp: "1",
    page: "1",
    grid_param: grid,
  });

  const total = parseInt(String(data?.total ?? 0), 10);
  return Number.isFinite(total) ? total : 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const apiToken = Deno.env.get("DEVLEM1_API_TOKEN");
  if (!apiToken) {
    return new Response(
      JSON.stringify({ error: "DEVLEM1_API_TOKEN not configured" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  try {
    const { startDate, endDate } = await req.json();
    if (!startDate || !endDate) {
      return new Response(
        JSON.stringify({ error: "startDate e endDate são obrigatórios (YYYY-MM-DD)" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const hojeSP = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    const cacheKey = `${startDate}|${endDate}|${hojeSP}`;
    const now = Date.now();
    const cached = cache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return new Response(
        JSON.stringify({ count: cached.count, cached: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const count = await contarCancelamentos(apiToken, startDate, endDate);
    cache.set(cacheKey, { count, expiresAt: now + CACHE_TTL_MS });

    return new Response(
      JSON.stringify({ count, cached: false }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("[financeiro-cancelamentos] error:", message);
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
