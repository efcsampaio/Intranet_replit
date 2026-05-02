// Edge function: histórico de vendas de um vendedor PAP no IXC.
// Reusa lógica do financeiro-cancelamentos para enriquecer com plano (vd_contratos)
// e condomínio (cliente_condominio), filtrando por id_vendedor_ativ e período.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DEVLEM1_BASE_URL = "https://sistemak2.com.br/webservice/v1";
const CACHE_TTL_MS = 2 * 60 * 1000;

interface VendaDetalhe {
  id: string;
  idCliente: string;
  nome: string;
  plano: string;
  condominio: string;
  mensalidade: number;
  status: string;
  dataReferencia: string;
  dataCancelamento: string;
}

interface CondAgg {
  condominio: string;
  vendas: number;
  totalValor: number;
}

interface Payload {
  count: number;
  totalValor: number;
  ticketMedio: number;
  ativas: number;
  canceladas: number;
  porCondominio: CondAgg[];
  vendas: VendaDetalhe[];
}

interface IxcResp {
  total: string | number;
  registros: Array<Record<string, unknown>>;
}

const cache = new Map<string, { expiresAt: number; payload: Payload }>();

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
  try {
    return JSON.parse(text) as IxcResp;
  } catch {
    throw new Error(`IXC ${endpoint} resposta inválida`);
  }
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

const primeiroTexto = (obj: Record<string, unknown>, campos: string[]) => {
  for (const c of campos) {
    const v = String(obj[c] ?? "").trim();
    if (v) return v;
  }
  return "";
};

const normalizeIxcDate = (value?: unknown) => {
  if (!value) return "";
  const n = String(value).substring(0, 10);
  return n === "0000-00-00" ? "" : n;
};

async function carregarCondominiosMap(apiToken: string): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  try {
    const data = await ixcListar(apiToken, "/cliente_condominio", {
      qtype: "id", query: "", session: "1", sortname: "id", sortorder: "asc",
      rp: "5000", page: "1", grid_param: "[]",
    });
    for (const c of data.registros ?? []) {
      const id = String(c.id ?? "").trim();
      const nome = primeiroTexto(c, ["condominio", "nome", "descricao", "razao", "fantasia"]);
      if (id && nome) map.set(id, nome);
    }
  } catch (e) {
    console.warn("[comercial-vendedor-pap] erro condomínios", e);
  }
  return map;
}

async function carregarPlanosMap(apiToken: string): Promise<Map<string, { nome: string; valor: number }>> {
  const map = new Map<string, { nome: string; valor: number }>();
  try {
    const data = await ixcListar(apiToken, "/vd_contratos", {
      qtype: "id", query: "", session: "1", sortname: "id", sortorder: "asc",
      rp: "5000", page: "1", grid_param: "[]",
    });
    for (const p of data.registros ?? []) {
      const id = String(p.id ?? "").trim();
      const nome = primeiroTexto(p, ["nome", "contrato", "descricao", "plano"]);
      const valor = num(p.valor_contrato) || num(p.valor) || num(p.valor_plano);
      if (id) map.set(id, { nome: nome || `Plano #${id}`, valor });
    }
  } catch (e) {
    console.warn("[comercial-vendedor-pap] erro planos", e);
  }
  return map;
}

async function buscarDadosClientes(
  apiToken: string,
  idsClientes: string[],
): Promise<{ condMap: Map<string, string>; nomeMap: Map<string, string> }> {
  const condMap = new Map<string, string>();
  const nomeMap = new Map<string, string>();
  const ids = Array.from(new Set(idsClientes.filter(Boolean)));
  if (!ids.length) return { condMap, nomeMap };
  const chunkSize = 50;
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    try {
      const data = await ixcListar(apiToken, "/cliente", {
        qtype: "cliente.id",
        query: "",
        session: "1",
        sortname: "id",
        sortorder: "asc",
        rp: "500",
        page: "1",
        grid_param: JSON.stringify([{ TB: "cliente.id", OP: "IN", P: chunk.join(",") }]),
      });
      const regs = data.registros ?? [];
      for (const c of regs) {
        const id = String(c.id ?? "").trim();
        if (!id) continue;
        const idCond = String(c.id_condominio ?? "").trim();
        if (idCond && idCond !== "0") condMap.set(id, idCond);
        const nome = primeiroTexto(c, [
          "razao", "razao_social", "fantasia", "nome", "cliente",
        ]);
        if (nome) nomeMap.set(id, nome);
      }
    } catch (e) {
      console.warn("[comercial-vendedor-pap] erro lookup clientes", e);
    }
  }
  console.log(`[pap] lookup clientes: ${nomeMap.size} nomes / ${condMap.size} condomínios`);
  return { condMap, nomeMap };
}

async function buscarVendas(
  apiToken: string,
  sellerId: string,
  startDate: string,
  endDate: string,
): Promise<Payload> {
  // Busca contratos por data_ativacao (status A) E por data_cadastro_sistema (pré-contratos P).
  // Mesma lógica usada no ranking do dashboard comercial (comercial-dashboard).
  const buscarPorCampo = async (campo: "data_ativacao" | "data_cadastro_sistema") => {
    const grid = JSON.stringify([
      { TB: "cliente_contrato.id_vendedor_ativ", OP: "=", P: sellerId },
      { TB: `cliente_contrato.${campo}`, OP: ">=", P: startDate },
      { TB: `cliente_contrato.${campo}`, OP: "<=", P: endDate },
    ]);
    const rp = 2000;
    let pagina = 1;
    let total = Number.POSITIVE_INFINITY;
    let acumulados = 0;
    const out: Array<Record<string, unknown>> = [];
    while (acumulados < total && pagina <= 5) {
      const data = await ixcListar(apiToken, "/cliente_contrato", {
        qtype: "cliente_contrato.id_vendedor_ativ",
        query: sellerId,
        session: "1",
        sortname: `cliente_contrato.${campo}`,
        sortorder: "desc",
        rp: String(rp),
        page: String(pagina),
        grid_param: grid,
      });
      const regs = data.registros ?? [];
      if (pagina === 1) {
        const t = parseInt(String(data?.total ?? regs.length), 10);
        total = Number.isFinite(t) && t > 0 ? t : regs.length;
      }
      if (!regs.length) break;
      out.push(...regs);
      acumulados += regs.length;
      if (regs.length < rp) break;
      pagina++;
    }
    return out;
  };

  const [porAtivacao, porCadastro, porCancelamento] = await Promise.all([
    buscarPorCampo("data_ativacao"),
    buscarPorCampo("data_cadastro_sistema"),
    buscarPorCampo("data_cancelamento"),
  ]);

  // Deduplica priorizando contratos ativados (A) sobre pré-contratos (P) e cancelados (C/D/N)
  const dedupMap = new Map<string, Record<string, unknown>>();
  for (const r of porAtivacao) {
    const status = String((r as any).status ?? "").toUpperCase();
    if (status !== "A") continue;
    const id = String((r as any).id ?? "").trim();
    if (id) dedupMap.set(id, r);
  }
  for (const r of porCadastro) {
    const status = String((r as any).status ?? "").toUpperCase();
    const id = String((r as any).id ?? "").trim();
    if (!id || dedupMap.has(id)) continue;
    if (status === "P" || status === "A") dedupMap.set(id, r);
  }
  // Inclui contratos cuja data_cancelamento caiu no período (capturando vendas
  // canceladas cuja ativação ocorreu fora da janela selecionada)
  for (const r of porCancelamento) {
    const id = String((r as any).id ?? "").trim();
    if (!id || dedupMap.has(id)) continue;
    dedupMap.set(id, r);
  }
  const contratos = Array.from(dedupMap.values());
  console.log(`[pap] vendedor=${sellerId} ${startDate}→${endDate}: ativacao=${porAtivacao.length} cadastro=${porCadastro.length} cancelamento=${porCancelamento.length} dedup=${contratos.length}`);

  // 2) Carregar condomínios + planos em paralelo, e clientes apenas dos necessários
  const idsClientesContratos = contratos
    .map((r) => String((r as any).id_cliente ?? "").trim())
    .filter(Boolean);
  const [condominiosMap, planosMap, clientesData] = await Promise.all([
    carregarCondominiosMap(apiToken),
    carregarPlanosMap(apiToken),
    buscarDadosClientes(apiToken, idsClientesContratos),
  ]);
  const clienteCondMap = clientesData.condMap;
  const clienteNomeMap = clientesData.nomeMap;

  const vendas: VendaDetalhe[] = [];
  let totalValor = 0;
  let ativas = 0;
  let canceladas = 0;
  const porCondominio = new Map<string, { vendas: number; totalValor: number }>();

  {
    const regs = contratos;
    for (const r of regs) {
      const idVdContrato = String((r as any).id_vd_contrato ?? "").trim();
      const planoInfo = idVdContrato && idVdContrato !== "0" ? planosMap.get(idVdContrato) : undefined;
      const valor =
        (planoInfo?.valor ?? 0) ||
        num((r as any).valor) ||
        num((r as any).valor_mensal) ||
        num((r as any).valor_plano) ||
        num((r as any).valor_servico) ||
        num((r as any).mensalidade) ||
        num((r as any).valor_contrato);

      const idCliente = String((r as any).id_cliente ?? "").trim();
      const nomeCliente =
        primeiroTexto(r, ["razao", "razao_social", "cliente", "nome", "fantasia"]) ||
        (idCliente ? clienteNomeMap.get(idCliente) ?? "" : "") ||
        (idCliente ? `Cliente #${idCliente}` : "Cliente não informado");

      const idCondContrato = String(
        (r as any).id_condominio ?? (r as any).condominio_id ?? (r as any).id_cliente_condominio ?? "",
      ).trim();
      const idCondFinal = idCondContrato && idCondContrato !== "0"
        ? idCondContrato
        : (clienteCondMap.get(idCliente) ?? "");
      const nomeCondominio =
        (idCondFinal && condominiosMap.get(idCondFinal)) ||
        primeiroTexto(r, ["condominio", "nome_condominio", "cliente_condominio", "condominio_nome"]) ||
        "Sem condomínio";

      const status = String((r as any).status ?? "").toUpperCase();
      const dataCancel =
        normalizeIxcDate((r as any).data_cancelamento) ||
        normalizeIxcDate((r as any).data_desativacao) ||
        normalizeIxcDate((r as any).data_cancela) ||
        normalizeIxcDate((r as any).data_inativacao) ||
        "";
      // Contratos não-ativos SEM data de cancelamento (tipicamente status "P"
      // aguardando instalação) são considerados ativos para fins de qualidade
      // de venda — o contrato ainda não foi efetivado, mas também não foi cancelado.
      const isAtivoEfetivo = status === "A" || (!dataCancel && status !== "C" && status !== "D" && status !== "N");
      if (isAtivoEfetivo) ativas++;
      else canceladas++;

      totalValor += valor;
      const agg = porCondominio.get(nomeCondominio) ?? { vendas: 0, totalValor: 0 };
      agg.vendas += 1;
      agg.totalValor += valor;
      porCondominio.set(nomeCondominio, agg);

      vendas.push({
        id: String((r as any).id ?? "").trim(),
        idCliente,
        nome: nomeCliente,
        plano: planoInfo?.nome || primeiroTexto(r, ["contrato", "plano", "nome_plano"]) || "Plano não informado",
        condominio: nomeCondominio,
        mensalidade: valor,
        status,
        dataReferencia:
          normalizeIxcDate((r as any).data_ativacao) ||
          normalizeIxcDate((r as any).data) ||
          normalizeIxcDate((r as any).data_cadastro_sistema) ||
          "",
        dataCancelamento:
          normalizeIxcDate((r as any).data_cancelamento) ||
          normalizeIxcDate((r as any).data_desativacao) ||
          normalizeIxcDate((r as any).data_cancela) ||
          normalizeIxcDate((r as any).data_inativacao) ||
          "",
      });
    }
  }

  const count = vendas.length;
  const porCondominioOrdenado = Array.from(porCondominio.entries())
    .map(([condominio, v]) => ({ condominio, vendas: v.vendas, totalValor: v.totalValor }))
    .sort((a, b) => b.vendas - a.vendas);

  return {
    count,
    totalValor,
    ticketMedio: count > 0 ? totalValor / count : 0,
    ativas,
    canceladas,
    porCondominio: porCondominioOrdenado,
    vendas,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const apiToken = Deno.env.get("DEVLEM1_API_TOKEN");
  if (!apiToken) {
    return new Response(JSON.stringify({ error: "DEVLEM1_API_TOKEN not configured" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const { sellerId, startDate, endDate } = await req.json();
    if (!sellerId || !startDate || !endDate) {
      return new Response(JSON.stringify({ error: "sellerId, startDate, endDate são obrigatórios" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const cacheKey = `${sellerId}|${startDate}|${endDate}|v5`;
    const now = Date.now();
    const cached = cache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return new Response(JSON.stringify({ ...cached.payload, cached: true }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const payload = await buscarVendas(apiToken, String(sellerId), String(startDate), String(endDate));
    cache.set(cacheKey, { payload, expiresAt: now + CACHE_TTL_MS });

    return new Response(JSON.stringify({ ...payload, cached: false }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("[comercial-vendedor-pap] error:", message);
    return new Response(JSON.stringify({ error: message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
