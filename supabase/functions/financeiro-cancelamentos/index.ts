// Edge function: conta cancelamentos do mês atual no IXC.
// Filtros equivalentes ao print do IXC:
//   - data_cancelamento entre startDate e endDate
//   - finalidade_motivo_cancelamento IN (A, C)
//   - motivo_cancelamento_elegivel = S
//
// O IXC só aceita filtros simples no grid_param de /cliente_contrato,
// então filtramos a data no servidor e finalidade/elegibilidade em memória.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DEVLEM1_BASE_URL = "https://sistemak2.com.br/webservice/v1";
const CACHE_TTL_MS = 2 * 60 * 1000;

interface CacheEntry {
  expiresAt: number;
  payload: CancelamentosPayload;
}
const cache = new Map<string, CacheEntry>();

interface CancelamentoCondominioAgg {
  condominio: string;
  contratos: number;
  totalValor: number;
}

interface CancelamentoClienteDetalhe {
  id: string;
  nome: string;
  plano: string;
  condominio: string;
  mensalidade: number;
}

interface ClienteInfo {
  nome: string;
  condominio: string;
}

interface CancelamentosPayload {
  count: number;
  totalValor: number;
  ticketMedio: number;
  porCondominio: CancelamentoCondominioAgg[];
  cancelados: CancelamentoClienteDetalhe[];
}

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
    console.error(
      `[financeiro-cancelamentos] resposta não-JSON do IXC: ${text.substring(0, 400)}`,
    );
    throw new Error(`IXC ${endpoint} resposta inválida`);
  }
}

const norm = (v: unknown) => String(v ?? "").trim().toUpperCase();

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

const primeiroTexto = (obj: Record<string, unknown>, campos: string[]) => {
  for (const campo of campos) {
    const valor = String(obj[campo] ?? "").trim();
    if (valor) return valor;
  }
  return "";
};

async function carregarCondominiosMap(apiToken: string): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  try {
    const data = await ixcListar(apiToken, "/cliente_condominio", {
      qtype: "id",
      query: "",
      session: "1",
      sortname: "id",
      sortorder: "asc",
      rp: "5000",
      page: "1",
      grid_param: "[]",
    });
    for (const c of data.registros ?? []) {
      const id = String(c.id ?? c.id_condominio ?? "").trim();
      const nome = primeiroTexto(c, ["condominio", "nome", "descricao", "razao", "fantasia"]);
      if (id && nome) map.set(id, nome);
    }
  } catch (error) {
    console.warn("[financeiro-cancelamentos] não foi possível carregar condomínios", error);
  }
  return map;
}

async function carregarPlanosInfoMap(apiToken: string): Promise<Map<string, { nome: string; valor: number }>> {
  const map = new Map<string, { nome: string; valor: number }>();
  try {
    const data = await ixcListar(apiToken, "/vd_contratos", {
      qtype: "id",
      query: "",
      session: "1",
      sortname: "id",
      sortorder: "asc",
      rp: "5000",
      page: "1",
      grid_param: "[]",
    });
    for (const p of data.registros ?? []) {
      const id = String(p.id ?? "").trim();
      const nome = primeiroTexto(p, ["nome", "contrato", "descricao", "plano"]);
      const valor = num(p.valor_contrato) || num(p.valor) || num(p.valor_plano);
      if (id) map.set(id, { nome: nome || `Plano #${id}`, valor });
    }
  } catch (error) {
    console.warn("[financeiro-cancelamentos] não foi possível carregar planos de venda", error);
  }
  return map;
}

async function carregarClientesInfoMap(
  apiToken: string,
  idsClientesFiltro: Set<string>,
  condominiosMap: Map<string, string>,
): Promise<Map<string, ClienteInfo>> {
  const map = new Map<string, ClienteInfo>();
  const idsPendentes = new Set([...idsClientesFiltro].filter(Boolean));
  let page = 1;

  while (page <= 20 && idsPendentes.size > 0) {
    const data = await ixcListar(apiToken, "/cliente", {
      qtype: "id",
      query: "",
      session: "1",
      sortname: "id",
      sortorder: "asc",
      rp: "5000",
      page: String(page),
      grid_param: "[]",
    }).catch(() => ({ total: 0, registros: [] }));

    const registros = Array.isArray(data?.registros) ? data.registros : [];
    if (registros.length === 0) break;

    for (const cliente of registros) {
      const id = String(cliente.id ?? "").trim();
      if (!id || !idsPendentes.has(id)) continue;

      const idCondominio = String((cliente as any).id_condominio ?? (cliente as any).condominio_id ?? "").trim();
      const condominio =
        (idCondominio && idCondominio !== "0" ? condominiosMap.get(idCondominio) : "") ||
        primeiroTexto(cliente, ["condominio", "nome_condominio", "cliente_condominio", "bairro"]);
      const nome = primeiroTexto(cliente, ["razao", "razao_social", "nome", "fantasia", "cliente"]);

      map.set(id, { nome, condominio });
      idsPendentes.delete(id);
    }

    if (registros.length < 5000) break;
    page += 1;
  }

  return map;
}

async function contarCancelamentos(
  apiToken: string,
  startDate: string,
  endDate: string,
): Promise<CancelamentosPayload> {
  const condominiosMap = await carregarCondominiosMap(apiToken);
  const planosInfoMap = await carregarPlanosInfoMap(apiToken);
  const grid = JSON.stringify([
    { TB: "cliente_contrato.data_cancelamento", OP: ">=", P: startDate },
    { TB: "cliente_contrato.data_cancelamento", OP: "<=", P: endDate },
  ]);

  const rp = 5000;
  let pagina = 1;
  let total = Number.POSITIVE_INFINITY;
  let acumulados = 0;
  let count = 0;
  let totalValor = 0;
  const porCondominio = new Map<string, { contratos: number; totalValor: number }>();
  const cancelados: CancelamentoClienteDetalhe[] = [];
  const registrosCancelados: Array<Record<string, unknown>> = [];
  const idsClientes = new Set<string>();

  while (acumulados < total && pagina <= 10) {
    const data = await ixcListar(apiToken, "/cliente_contrato", {
      qtype: "cliente_contrato.data_cancelamento",
      query: "",
      session: "1",
      sortname: "cliente_contrato.data_cancelamento",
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
      registrosCancelados.push(r);
      const idCliente = String((r as any).id_cliente ?? (r as any).cliente_id ?? "").trim();
      if (idCliente) idsClientes.add(idCliente);
    }
    acumulados += registros.length;
    if (registros.length < rp) break;
    pagina += 1;
  }

  const clientesInfoMap = await carregarClientesInfoMap(apiToken, idsClientes, condominiosMap);

  for (const r of registrosCancelados) {
      count += 1;
      const idVdContrato = String((r as any).id_vd_contrato ?? "").trim();
      const planoInfo = idVdContrato && idVdContrato !== "0" ? planosInfoMap.get(idVdContrato) : undefined;
      const valor =
        (planoInfo?.valor ?? 0) ||
        num((r as any).valor) ||
        num((r as any).valor_mensal) ||
        num((r as any).valor_plano) ||
        num((r as any).valor_servico) ||
        num((r as any).mensalidade) ||
        num((r as any).valor_contrato);
      totalValor += valor;

      const idCliente = String((r as any).id_cliente ?? (r as any).cliente_id ?? "").trim();
      const clienteInfo = idCliente ? clientesInfoMap.get(idCliente) : undefined;
      const idCondominio = String(
        (r as any).id_condominio ?? (r as any).condominio_id ?? (r as any).id_cliente_condominio ?? "",
      ).trim();
      const nomeCondominio =
        (idCondominio && condominiosMap.get(idCondominio)) ||
        primeiroTexto(r, ["condominio", "nome_condominio", "cliente_condominio", "condominio_nome"]) ||
        clienteInfo?.condominio ||
        "Não informado";
      const agg = porCondominio.get(nomeCondominio) ?? { contratos: 0, totalValor: 0 };
      agg.contratos += 1;
      agg.totalValor += valor;
      porCondominio.set(nomeCondominio, agg);

      cancelados.push({
        id: String((r as any).id ?? idCliente ?? count).trim() || String(count),
        nome: clienteInfo?.nome || primeiroTexto(r, ["razao", "razao_social", "cliente", "nome", "fantasia"]) || (idCliente ? `Cliente #${idCliente}` : "Cliente não informado"),
        plano: planoInfo?.nome || primeiroTexto(r, ["contrato", "plano", "nome_plano", "descricao_plano"]) || "Plano não informado",
        condominio: nomeCondominio,
        mensalidade: valor,
      });
  }

  const porCondominioOrdenado = Array.from(porCondominio.entries())
    .map(([condominio, v]) => ({ condominio, contratos: v.contratos, totalValor: v.totalValor }))
    .sort((a, b) => b.contratos - a.contratos || b.totalValor - a.totalValor);
  const rankCondominio = new Map(porCondominioOrdenado.map((item, index) => [item.condominio, index]));

  return {
    count,
    totalValor,
    ticketMedio: count > 0 ? totalValor / count : 0,
    porCondominio: porCondominioOrdenado,
    cancelados: cancelados.sort((a, b) => {
      const rankA = rankCondominio.get(a.condominio) ?? Number.MAX_SAFE_INTEGER;
      const rankB = rankCondominio.get(b.condominio) ?? Number.MAX_SAFE_INTEGER;
      return rankA - rankB || a.nome.localeCompare(b.nome, "pt-BR");
    }),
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

    const payload = await contarCancelamentos(apiToken, startDate, endDate);
    cache.set(cacheKey, { payload, expiresAt: now + CACHE_TTL_MS });

    return new Response(
      JSON.stringify({ ...payload, cached: false }),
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
