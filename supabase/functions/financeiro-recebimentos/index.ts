// Edge function: agrega recebimentos do IXC no período (relatório de recebimentos).
// Filtra fn_areceber por data_pagamento entre startDate e endDate, status = 'R' (recebido).
// Retorna: { clientes, titulosRecebidos, totalRecebido }

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DEVLEM1_BASE_URL = "https://sistemak2.com.br/webservice/v1";
const CACHE_TTL_MS = 2 * 60 * 1000;

interface CacheEntry {
  expiresAt: number;
  payload: { clientes: number; titulosRecebidos: number; totalRecebido: number };
}
const cache = new Map<string, CacheEntry>();

interface IxcResp {
  total: string | number;
  registros: Array<Record<string, unknown>>;
}

async function ixcListarRaw(
  apiToken: string,
  endpoint: string,
  body: Record<string, string>,
): Promise<{ ok: boolean; status: number; text: string }> {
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
  return { ok: res.ok, status: res.status, text };
}

const num = (v: unknown): number => {
  if (v === null || v === undefined) return 0;
  const s = String(v).trim().replace(/\./g, "").replace(",", ".");
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
};

interface Strategy {
  qtype: string;
  query: string;
  oper?: string;
  grid_param: string;
}

// Diferentes estratégias para filtrar recebimentos por período no IXC.
function buildStrategies(startDate: string, endDate: string): Strategy[] {
  const between = `${startDate},${endDate}`;

  const gridDataPagamento = JSON.stringify([
    { TB: "fn_areceber.data_pagamento", OP: ">", P: startDate },
    { TB: "fn_areceber.data_pagamento", OP: "<", P: endDate },
  ]);

  const gridStatusR = JSON.stringify([
    { TB: "fn_areceber.status", OP: "=", P: "R" },
  ]);

  const gridDataBaixa = JSON.stringify([
    { TB: "fn_areceber.data_baixa", OP: ">", P: startDate },
    { TB: "fn_areceber.data_baixa", OP: "<", P: endDate },
  ]);

  return [
    // 1) qtype + BETWEEN no data_pagamento (preferida)
    {
      qtype: "fn_areceber.data_pagamento",
      query: between,
      oper: "BE",
      grid_param: gridStatusR,
    },
    // 2) BETWEEN sem grid de status
    {
      qtype: "fn_areceber.data_pagamento",
      query: between,
      oper: "BE",
      grid_param: "[]",
    },
    // 3) grid_param com > e < (não <=)
    {
      qtype: "fn_areceber.id",
      query: "",
      grid_param: gridDataPagamento,
    },
    // 4) data_baixa BETWEEN (alguns ambientes usam data_baixa)
    {
      qtype: "fn_areceber.data_baixa",
      query: between,
      oper: "BE",
      grid_param: gridStatusR,
    },
    // 5) data_baixa via grid_param
    {
      qtype: "fn_areceber.id",
      query: "",
      grid_param: gridDataBaixa,
    },
  ];
}

async function fetchPagina(
  apiToken: string,
  strategy: Strategy,
  pagina: number,
  rp: number,
): Promise<{ data: IxcResp | null; rawError?: string }> {
  const body: Record<string, string> = {
    qtype: strategy.qtype,
    query: strategy.query,
    session: "1",
    sortname: "fn_areceber.data_pagamento",
    sortorder: "desc",
    rp: String(rp),
    page: String(pagina),
    grid_param: strategy.grid_param,
  };
  if (strategy.oper) body.oper = strategy.oper;

  const r = await ixcListarRaw(apiToken, "/fn_areceber", body);
  if (!r.ok) {
    return { data: null, rawError: `HTTP ${r.status}: ${r.text.substring(0, 200)}` };
  }
  try {
    return { data: JSON.parse(r.text) as IxcResp };
  } catch {
    return { data: null, rawError: `non-JSON: ${r.text.substring(0, 200)}` };
  }
}

async function agregarRecebimentos(
  apiToken: string,
  startDate: string,
  endDate: string,
) {
  const strategies = buildStrategies(startDate, endDate);
  const rp = 5000;

  // Encontra a primeira estratégia que funciona (página 1).
  let chosen: Strategy | null = null;
  let firstPage: IxcResp | null = null;
  const errors: string[] = [];

  for (const s of strategies) {
    const r = await fetchPagina(apiToken, s, 1, rp);
    if (r.data) {
      chosen = s;
      firstPage = r.data;
      console.log(`[financeiro-recebimentos] estratégia OK: qtype=${s.qtype} oper=${s.oper ?? "-"}`);
      break;
    }
    errors.push(`${s.qtype}/${s.oper ?? "-"}: ${r.rawError}`);
  }

  if (!chosen || !firstPage) {
    throw new Error(`IXC /fn_areceber falhou em todas as estratégias: ${errors.join(" | ")}`);
  }

  const acumular = (
    registros: Array<Record<string, unknown>>,
    state: { titulos: number; total: number; clientes: Set<string> },
  ) => {
    for (const r of registros) {
      // Se a estratégia é "grid_param sem status", precisamos filtrar status=R em memória.
      const status = String((r as any).status ?? "").trim().toUpperCase();
      if (status && status !== "R") continue;

      // Se a estratégia é por data_pagamento (BE), precisamos validar a data em memória
      // pois o BE pode incluir datas fora do range em alguns ambientes.
      const dataPag = String((r as any).data_pagamento ?? "").substring(0, 10);
      if (dataPag && (dataPag < startDate || dataPag > endDate)) continue;

      state.titulos += 1;
      const valor =
        num((r as any).valor_recebido) ||
        num((r as any).valor_pago) ||
        num((r as any).valor);
      state.total += valor;
      const cli = String((r as any).id_cliente ?? "").trim();
      if (cli) state.clientes.add(cli);
    }
  };

  const state = { titulos: 0, total: 0, clientes: new Set<string>() };

  const registros = Array.isArray(firstPage.registros) ? firstPage.registros : [];
  acumular(registros, state);

  const totalApi = parseInt(String(firstPage.total ?? registros.length), 10);
  const total = Number.isFinite(totalApi) && totalApi > 0 ? totalApi : registros.length;

  let acumulados = registros.length;
  let pagina = 2;
  while (acumulados < total && pagina <= 30) {
    const r = await fetchPagina(apiToken, chosen, pagina, rp);
    if (!r.data) break;
    const regs = Array.isArray(r.data.registros) ? r.data.registros : [];
    if (regs.length === 0) break;
    acumular(regs, state);
    acumulados += regs.length;
    if (regs.length < rp) break;
    pagina += 1;
  }

  return {
    clientes: state.clientes.size,
    titulosRecebidos: state.titulos,
    totalRecebido: state.total,
  };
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
        JSON.stringify({ ...cached.payload, cached: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const payload = await agregarRecebimentos(apiToken, startDate, endDate);
    cache.set(cacheKey, { payload, expiresAt: now + CACHE_TTL_MS });

    return new Response(
      JSON.stringify({ ...payload, cached: false }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("[financeiro-recebimentos] error:", message);
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
