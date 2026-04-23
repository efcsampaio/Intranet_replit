// Edge function: agrega recebimentos do IXC no período (relatório de recebimentos).
// Filtra fn_areceber por baixa_data entre startDate e endDate, status = 'R' (recebido).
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

async function ixcListar(
  apiToken: string,
  endpoint: string,
  body: Record<string, string>,
): Promise<IxcResp> {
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
    return JSON.parse(text) as IxcResp;
  } catch {
    console.error(`[financeiro-recebimentos] resposta não-JSON: ${text.substring(0, 400)}`);
    throw new Error(`IXC ${endpoint} resposta inválida`);
  }
}

// IXC retorna valores em vários formatos: "100.50" (US), "100,50" (BR), "1.234,56" (BR c/ milhar)
// ou já como número. Detecta o formato corretamente.
const num = (v: unknown): number => {
  if (v === null || v === undefined || v === "") return 0;
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  let s = String(v).trim();
  if (!s) return 0;
  const hasComma = s.includes(",");
  const hasDot = s.includes(".");
  if (hasComma && hasDot) {
    // formato BR: "1.234,56" — ponto = milhar, vírgula = decimal
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (hasComma) {
    // só vírgula = decimal BR
    s = s.replace(",", ".");
  }
  // só ponto (ou nenhum): assume formato US/numérico, mantém como está
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
};

async function agregarRecebimentos(
  apiToken: string,
  startDate: string,
  endDate: string,
) {
  // baixa_data é timestamp; usar > startDate-1 e < endDate+1 ampliado para incluir limites.
  // Como o IXC não aceita >= em campo timestamp, usamos um range "fechado" via startDate 00:00 e endDate 23:59.
  const grid = JSON.stringify([
    { TB: "fn_areceber.baixa_data", OP: ">", P: `${startDate} 00:00:00` },
    { TB: "fn_areceber.baixa_data", OP: "<", P: `${endDate} 23:59:59` },
    { TB: "fn_areceber.status", OP: "=", P: "R" },
  ]);

  const rp = 5000;
  let pagina = 1;
  let totalGeral = Number.POSITIVE_INFINITY;
  let acumulados = 0;

  let titulosRecebidos = 0;
  let totalRecebido = 0;
  const clientesSet = new Set<string>();

  while (acumulados < totalGeral && pagina <= 30) {
    const data = await ixcListar(apiToken, "/fn_areceber", {
      qtype: "fn_areceber.id",
      query: "",
      session: "1",
      sortname: "fn_areceber.baixa_data",
      sortorder: "desc",
      rp: String(rp),
      page: String(pagina),
      grid_param: grid,
    });

    const registros = Array.isArray(data?.registros) ? data.registros : [];
    if (pagina === 1) {
      const t = parseInt(String(data?.total ?? registros.length), 10);
      totalGeral = Number.isFinite(t) && t > 0 ? t : registros.length;
      // DIAG: loga o primeiro registro inteiro para inspeção dos campos
      if (registros[0]) {
        console.log("[diag] amostra registro 0:", JSON.stringify(registros[0]));
      }
    }
    if (registros.length === 0) break;

    for (const r of registros) {
      titulosRecebidos += 1;
      // valor_recebido é o valor efetivamente recebido (com juros/multas).
      const valor = num((r as any).valor_recebido) || num((r as any).pagamento_valor) || num((r as any).valor);
      totalRecebido += valor;
      const cli = String((r as any).id_cliente ?? "").trim();
      if (cli) clientesSet.add(cli);
    }

    acumulados += registros.length;
    if (registros.length < rp) break;
    pagina += 1;
  }

  console.log(`[diag] resultado: clientes=${clientesSet.size} titulos=${titulosRecebidos} total=${totalRecebido}`);
  return {
    clientes: clientesSet.size,
    titulosRecebidos,
    totalRecebido,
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
    const cacheKey = `v2|${startDate}|${endDate}|${hojeSP}`;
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
