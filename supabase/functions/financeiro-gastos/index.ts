// Edge function: agrega contas pagas do IXC em Contas a Pagar.
// Filtra fn_apagar por vencimento entre startDate e endDate, status pago.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DEVLEM1_BASE_URL = "https://sistemak2.com.br/webservice/v1";
const CACHE_TTL_MS = 10 * 60 * 1000;

interface CacheEntry {
  expiresAt: number;
  payload: { titulosPagos: number; totalPago: number };
}

const cache = new Map<string, CacheEntry>();

interface IxcResp {
  total: string | number;
  registros: Array<Record<string, unknown>>;
}

async function ixcListar(apiToken: string, endpoint: string, body: Record<string, string>): Promise<IxcResp> {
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
  if (!res.ok) throw new Error(`IXC ${endpoint} ${res.status}: ${text.substring(0, 200)}`);
  let parsed: IxcResp & { type?: string; message?: string };
  try {
    parsed = JSON.parse(text) as IxcResp & { type?: string; message?: string };
  } catch {
    console.error(`[financeiro-gastos] resposta não-JSON: ${text.substring(0, 400)}`);
    throw new Error(`IXC ${endpoint} resposta inválida`);
  }
  if (parsed?.type === "error") {
    throw new Error(parsed.message || `IXC ${endpoint} retornou erro`);
  }
  return parsed;
}

const num = (v: unknown): number => {
  if (v === null || v === undefined || v === "") return 0;
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  let s = String(v).trim();
  if (!s) return 0;
  if (s.includes(",") && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
  else if (s.includes(",")) s = s.replace(",", ".");
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
};

const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();
// IXC fn_apagar status: F = Finalizado/pago, P (legado) = pago, A = aberto, C = cancelado.
// Considera pago se houver data_pagamento válida ou status pago/finalizado.
const isPago = (r: Record<string, unknown>) => {
  const dp = String(r.data_pagamento ?? "").trim();
  if (dp && dp !== "0000-00-00" && dp !== "0000-00-00 00:00:00") return true;
  const valores = [r.status, r.status_titulo, r.situacao, r.status_baixa].map(norm);
  return valores.some((v) => ["f", "p", "pago", "paga", "baixado", "liquidado", "finalizado"].includes(v));
};

async function agregarGastos(apiToken: string, startDate: string, endDate: string) {
  try {
    return await agregarGastosContasPagar(apiToken, startDate, endDate);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[financeiro-gastos] /fn_apagar indisponível, usando lançamentos financeiros: ${message}`);
    return await agregarGastosMovimentoFinanceiro(apiToken, startDate, endDate);
  }
}

async function agregarGastosContasPagar(apiToken: string, startDate: string, endDate: string) {
  const grid = JSON.stringify([
    { TB: "fn_apagar.data_pagamento", OP: ">=", P: `${startDate} 00:00:00` },
    { TB: "fn_apagar.data_pagamento", OP: "<=", P: `${endDate} 23:59:59` },
  ]);

  const rp = 500;
  let pagina = 1;
  let total = Number.POSITIVE_INFINITY;
  let acumulados = 0;
  let titulosPagos = 0;
  let totalPago = 0;

  while (acumulados < total && pagina <= 200) {
    const data = await ixcListar(apiToken, "/fn_apagar", {
      qtype: "fn_apagar.id",
      query: "",
      session: "1",
      sortname: "fn_apagar.data_pagamento",
      sortorder: "desc",
      rp: String(rp),
      page: String(pagina),
      grid_param: grid,
    });

    const registros = Array.isArray(data?.registros) ? data.registros : [];
    if (pagina === 1) {
      const t = parseInt(String(data?.total ?? registros.length), 10);
      total = Number.isFinite(t) && t > 0 ? t : registros.length;
    }
    if (registros.length === 0) break;

    for (const r of registros) {
      if (!isPago(r)) continue;
      titulosPagos += 1;
      totalPago +=
        num(r.valor_pago) ||
        num(r.pagamento_valor) ||
        num(r.valor_pago_bruto) ||
        num(r.valor_baixado) ||
        num(r.valor) ||
        num(r.valor_total);
    }

    acumulados += registros.length;
    if (registros.length < rp) break;
    pagina += 1;
  }

  return { titulosPagos, totalPago };
}

async function agregarGastosMovimentoFinanceiro(apiToken: string, startDate: string, endDate: string) {
  const grid = JSON.stringify([
    { TB: "fn_movim_finan.data", OP: ">=", P: startDate },
    { TB: "fn_movim_finan.data", OP: "<=", P: endDate },
    { TB: "fn_movim_finan.tipo_lanc", OP: "=", P: "P" },
  ]);

  const rp = 5000;
  let pagina = 1;
  let total = Number.POSITIVE_INFINITY;
  let acumulados = 0;
  let titulosPagos = 0;
  let totalPago = 0;

  while (acumulados < total && pagina <= 30) {
    const data = await ixcListar(apiToken, "/fn_movim_finan", {
      qtype: "fn_movim_finan.id",
      query: "",
      session: "1",
      sortname: "fn_movim_finan.data",
      sortorder: "desc",
      rp: String(rp),
      page: String(pagina),
      grid_param: grid,
    });

    const registros = Array.isArray(data?.registros) ? data.registros : [];
    if (pagina === 1) {
      const t = parseInt(String(data?.total ?? registros.length), 10);
      total = Number.isFinite(t) && t > 0 ? t : registros.length;
    }
    if (registros.length === 0) break;

    for (const r of registros) {
      titulosPagos += 1;
      totalPago += num(r.debito) || num(r.valor_pago) || num(r.valor) || num(r.valor_total);
    }

    acumulados += registros.length;
    if (registros.length < rp) break;
    pagina += 1;
  }

  return { titulosPagos, totalPago };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const { requireRole } = await import("../_shared/require-role.ts");
  const auth = await requireRole(req, ["admin", "financeiro", "supervisor"]);
  if (!auth.ok) return auth.response;

  const apiToken = Deno.env.get("DEVLEM1_API_TOKEN");
  if (!apiToken) {
    return new Response(JSON.stringify({ error: "DEVLEM1_API_TOKEN not configured" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const { startDate, endDate } = await req.json();
    if (!startDate || !endDate) {
      return new Response(JSON.stringify({ error: "startDate e endDate são obrigatórios (YYYY-MM-DD)" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const hojeSP = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    const cacheKey = `v4|${startDate}|${endDate}|${hojeSP}`;
    const now = Date.now();
    const cached = cache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return new Response(JSON.stringify({ ...cached.payload, cached: true }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const payload = await agregarGastos(apiToken, startDate, endDate);
    cache.set(cacheKey, { payload, expiresAt: now + CACHE_TTL_MS });

    return new Response(JSON.stringify({ ...payload, cached: false }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("[financeiro-gastos] error:", message);
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});