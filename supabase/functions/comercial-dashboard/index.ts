import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

// Edge function: agrega métricas do Dashboard Comercial direto no backend.
// - Filtra por data NO SERVIDOR IXC (grid_param) para evitar baixar histórico inteiro.
// - Cache em memória de 2 min por (startDate|endDate|rankingStartDate|rankingEndDate).

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DEVLEM1_BASE_URL = "https://sistemak2.com.br/webservice/v1";
const CACHE_TTL_MS = 2 * 60 * 1000;
const INSTALADAS_DB_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const supabaseAdmin = SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
  : null;

interface CacheEntry {
  expiresAt: number;
  payload: unknown;
}
const cache = new Map<string, CacheEntry>();

interface AggregateInput {
  startDate: string;
  endDate: string;
  rankingStartDate: string;
  rankingEndDate: string;
  mode?: "summary" | "full" | "instaladasAguardando" | "comparativoCondominios" | "historicoSummary" | "papHistorico";
  targetCondominios?: string[];
}

function normalizeMode(mode: string | null | undefined): AggregateInput["mode"] {
  if (
    mode === "full" ||
    mode === "instaladasAguardando" ||
    mode === "comparativoCondominios" ||
    mode === "historicoSummary" ||
    mode === "papHistorico"
  ) return mode;
  return "summary";
}

interface QtdAgg {
  nome: string;
  qtd: number;
}

interface InstaladasCachePayload {
  instaladasAguardandoCount: number;
  instaladasAguardandoTotalValor: number;
  instaladasAguardandoTicketMedio: number;
  instaladasAguardandoPorCondominio: QtdAgg[];
  instaladasAguardandoPorPlano: QtdAgg[];
  anoMesReferenciaInstaladas: string;
  generatedAt: string;
}

const STATUS_LABELS: Record<string, string> = {
  N: "Novo",
  P: "Pendente",
  EP: "Em progresso",
  S: "Solucionado",
};

const STATUS_VALIDOS = new Set(["novo", "pendente", "em progresso", "solucionado"]);
const STATUS_COD_VALIDOS = new Set([
  "osag", "osab", "osex", "osen", "osas", "osrag",
  "n", "p", "ep", "s",
  "f", "c", "t", "en", "as", "ag", "rag", "ex", "an",
]);
const OS_AGENDAMENTO_STATUS_VALIDOS = new Set([
  "osab",
  "osdeslocamento",
  "osan",
  "osex",
  "osen",
  "osas",
  "osrag",
  "osag",
  "ab",
  "an",
  "ex",
  "en",
  "as",
  "rag",
  "ag",
  "d",
  "des",
  "aberta",
  "deslocamento",
  "analise",
  "execucao",
  "encaminhada",
  "assumida",
  "aguardando agendamento",
  "agendada",
]);
const OS_ASSUNTO_AGENDAMENTO = "ativacao de servico";
const OS_ASSUNTO_AGENDAMENTO_REGEX = /ativacao\s+de\s+servico|instalacao/;

const normalizarTexto = (s: unknown) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

const normalizeIxcDate = (value: unknown): string | undefined => {
  if (!value) return undefined;
  const s = String(value).substring(0, 10);
  if (!s || s === "0000-00-00") return undefined;
  return s;
};

async function ixcListar(
  apiToken: string,
  endpoint: string,
  body: Record<string, string>,
): Promise<{ total: string | number; registros: Array<Record<string, unknown>> }> {
  const url = `${DEVLEM1_BASE_URL}${endpoint}`;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(body)) params.append(k, v);

  const res = await fetch(url, {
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

// grid_param helper — IXC espera array JSON serializado
function gridParam(filters: Array<{ TB: string; OP: string; P: string }>): string {
  return JSON.stringify(filters);
}

function getDataBaseContrato(c: Record<string, unknown>): string | undefined {
  return (
    normalizeIxcDate(c.data_base) ??
    normalizeIxcDate(c.data) ??
    normalizeIxcDate(c.data_cadastro_sistema) ??
    normalizeIxcDate(c.data_primeira_assinatura)
  );
}
function getDataAtivacaoContrato(c: Record<string, unknown>): string | undefined {
  return normalizeIxcDate(c.data_ativacao);
}
function getChaveContrato(c: Record<string, unknown>): string {
  return String(c.id_contrato ?? c.id ?? "").trim();
}
function isDateWithin(date: string | undefined, start: string, end: string) {
  return Boolean(date && date >= start && date <= end);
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

const addMs = (ms: number) => new Date(Date.now() + ms).toISOString();

async function sha256(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function readInstaladasDbCache(cacheKey: string): Promise<{ payload: InstaladasCachePayload; sourceHash: string } | null> {
  if (!supabaseAdmin) return null;
  const { data, error } = await supabaseAdmin
    .from("comercial_instaladas_cache")
    .select("payload, source_hash, expires_at")
    .eq("cache_key", cacheKey)
    .maybeSingle();
  if (error || !data) return null;
  if (new Date(String(data.expires_at)).getTime() <= Date.now()) return null;
  return { payload: data.payload as InstaladasCachePayload, sourceHash: String(data.source_hash ?? "") };
}

async function upsertInstaladasDbCache(cacheKey: string, mesReferencia: string, sourceHash: string, payload: InstaladasCachePayload) {
  if (!supabaseAdmin) return;
  await supabaseAdmin
    .from("comercial_instaladas_cache")
    .upsert({
      cache_key: cacheKey,
      mes_referencia: mesReferencia,
      payload,
      source_hash: sourceHash,
      expires_at: addMs(INSTALADAS_DB_CACHE_TTL_MS),
      refreshed_at: new Date().toISOString(),
    })
    .then(({ error }) => {
      if (error) console.error("[comercial-dashboard] cache persistente instaladas:", error.message);
    });
}

// Pagina contratos com filtro de data NO SERVIDOR IXC
async function fetchContratosComFiltro(
  apiToken: string,
  campo: "data_ativacao" | "data_cadastro_sistema",
  startDate: string,
  endDate: string,
): Promise<Array<Record<string, unknown>>> {
  const rp = 5000;
  const todos: Array<Record<string, unknown>> = [];
  let pagina = 1;
  let total = Number.POSITIVE_INFINITY;

  while (todos.length < total && pagina <= 10) {
    const data = await ixcListar(apiToken, "/cliente_contrato", {
      qtype: campo,
      query: "",
      session: "1",
      sortname: campo,
      sortorder: "desc",
      rp: String(rp),
      page: String(pagina),
      grid_param: gridParam([
        { TB: `cliente_contrato.${campo}`, OP: ">=", P: startDate },
        { TB: `cliente_contrato.${campo}`, OP: "<=", P: endDate },
      ]),
    });
    const registros = Array.isArray(data?.registros) ? data.registros : [];
    if (pagina === 1) {
      const t = parseInt(String(data?.total ?? registros.length), 10);
      total = Number.isFinite(t) && t > 0 ? t : registros.length;
    }
    if (registros.length === 0) break;
    todos.push(...registros);
    if (registros.length < rp) break;
    pagina += 1;
  }
  return todos;
}

async function fetchContratosPeriodoBasico(apiToken: string, startDate: string, endDate: string) {
  const [contratosAtivacao, contratosCadastro] = await Promise.all([
    fetchContratosComFiltro(apiToken, "data_ativacao", startDate, endDate),
    fetchContratosComFiltro(apiToken, "data_cadastro_sistema", startDate, endDate),
  ]);

  const contratoMap = new Map<string, Record<string, unknown>>();
  for (const c of [...contratosAtivacao, ...contratosCadastro]) {
    const id = String(c.id ?? "");
    if (id) contratoMap.set(id, c);
  }
  return Array.from(contratoMap.values());
}

function contarVendasPeriodoBasico(contratos: Array<Record<string, unknown>>, startDate: string, endDate: string) {
  const mapaPeriodo = new Map<string, Record<string, unknown>>();
  for (const c of contratos) {
    if (String(c.status ?? "") !== "P") continue;
    if (!isDateWithin(getDataBaseContrato(c), startDate, endDate)) continue;
    const k = getChaveContrato(c);
    if (k) mapaPeriodo.set(k, c);
  }
  for (const c of contratos) {
    if (String(c.status ?? "") !== "A") continue;
    if (!isDateWithin(getDataAtivacaoContrato(c), startDate, endDate)) continue;
    const k = getChaveContrato(c);
    if (k && !mapaPeriodo.has(k)) mapaPeriodo.set(k, c);
  }
  return mapaPeriodo.size;
}

async function fetchAtendimentosPeriodoComFiltro(
  apiToken: string,
  startDate: string,
  endDate: string,
): Promise<Array<Record<string, unknown>>> {
  // IXC /su_ticket não aceita grid_param de data — paginamos por id desc
  // e paramos quando ultrapassamos o startDate (ids maiores ≈ datas mais recentes).
  const rp = 10000;
  const todos: Array<Record<string, unknown>> = [];
  let pagina = 1;
  let total = Number.POSITIVE_INFINITY;

  while (todos.length < total && pagina <= 20) {
    const data = await ixcListar(apiToken, "/su_ticket", {
      qtype: "id",
      query: "",
      session: "1",
      sortname: "id",
      sortorder: "desc",
      rp: String(rp),
      page: String(pagina),
      grid_param: "[]",
    });
    const registros = Array.isArray(data?.registros) ? data.registros : [];
    if (pagina === 1) {
      const t = parseInt(String(data?.total ?? registros.length), 10);
      total = Number.isFinite(t) && t > 0 ? t : registros.length;
    }
    if (registros.length === 0) break;

    const dentro = registros.filter((item) => {
      const d = String(
        (item as Record<string, unknown>).criado_em ??
          (item as Record<string, unknown>).data_abertura ??
          (item as Record<string, unknown>).data_criacao ??
          (item as Record<string, unknown>).data_cadastro ??
          "",
      ).substring(0, 10);
      return d && d !== "0000-00-00" && d >= startDate && d <= endDate;
    });
    todos.push(...dentro);

    const datas = registros
      .map((item) =>
        String(
          (item as Record<string, unknown>).criado_em ??
            (item as Record<string, unknown>).data_abertura ??
            (item as Record<string, unknown>).data_criacao ??
            (item as Record<string, unknown>).data_cadastro ??
            "",
        ).substring(0, 10),
      )
      .filter((d) => d && d !== "0000-00-00")
      .sort();
    const menor = datas[0];
    if (menor && menor < startDate) break;
    if (registros.length < rp) break;
    pagina += 1;
  }
  return todos;
}

async function fetchOrdensServicoAgendamentoHoje(
  apiToken: string,
  hojeStr: string,
): Promise<Array<Record<string, unknown>>> {
  const rp = 5000;
  const todos: Array<Record<string, unknown>> = [];
  let pagina = 1;
  let total = Number.POSITIVE_INFINITY;
  const inicioDia = `${hojeStr} 00:00:00`;
  const fimDia = `${hojeStr} 23:59:59`;

  while (todos.length < total && pagina <= 10) {
    const data = await ixcListar(apiToken, "/su_oss_chamado", {
      qtype: "data_agenda",
      query: "",
      session: "1",
      sortname: "data_agenda",
      sortorder: "desc",
      rp: String(rp),
      page: String(pagina),
      grid_param: gridParam([
        { TB: "su_oss_chamado.data_agenda", OP: ">=", P: inicioDia },
        { TB: "su_oss_chamado.data_agenda", OP: "<=", P: fimDia },
      ]),
    });
    const registros = Array.isArray(data?.registros) ? data.registros : [];
    if (pagina === 1) {
      const t = parseInt(String(data?.total ?? registros.length), 10);
      total = Number.isFinite(t) && t > 0 ? t : registros.length;
    }
    if (registros.length === 0) break;
    todos.push(...registros);
    if (registros.length < rp) break;
    pagina += 1;
  }
  return todos;
}

async function fetchOrdensServicoAgendamentoPeriodo(
  apiToken: string,
  startDate: string,
  endDate: string,
): Promise<Array<Record<string, unknown>>> {
  const rp = 5000;
  const todos: Array<Record<string, unknown>> = [];
  let pagina = 1;
  let total = Number.POSITIVE_INFINITY;

  while (todos.length < total && pagina <= 10) {
    const data = await ixcListar(apiToken, "/su_oss_chamado", {
      qtype: "data_agenda",
      query: "",
      session: "1",
      sortname: "data_agenda",
      sortorder: "desc",
      rp: String(rp),
      page: String(pagina),
      grid_param: gridParam([
        { TB: "su_oss_chamado.data_agenda", OP: ">=", P: `${startDate} 00:00:00` },
        { TB: "su_oss_chamado.data_agenda", OP: "<=", P: `${endDate} 23:59:59` },
      ]),
    });
    const registros = Array.isArray(data?.registros) ? data.registros : [];
    if (pagina === 1) {
      const t = parseInt(String(data?.total ?? registros.length), 10);
      total = Number.isFinite(t) && t > 0 ? t : registros.length;
    }
    if (registros.length === 0) break;
    todos.push(...registros);
    if (registros.length < rp) break;
    pagina += 1;
  }
  return todos;
}

async function carregarClientesCondominiosEPlanos(apiToken: string, idsClientesFiltro?: Set<string>) {
  const [condominiosResp, planosResp] = await Promise.all([
    ixcListar(apiToken, "/cliente_condominio", { qtype: "id", query: "", session: "1", sortname: "id", sortorder: "asc", rp: "5000", page: "1", grid_param: "[]" }).catch(() => ({ registros: [] })),
    ixcListar(apiToken, "/vd_contratos", { qtype: "id", query: "", session: "1", sortname: "id", sortorder: "asc", rp: "5000", page: "1", grid_param: "[]" }).catch(() => ({ registros: [] })),
  ]);

  const condominioNomeMap = new Map<string, string>();
  for (const cond of condominiosResp.registros ?? []) {
    const id = String(cond.id ?? "").trim();
    const nome = String(cond.condominio ?? cond.nome ?? cond.descricao ?? "").trim();
    if (id && nome) condominioNomeMap.set(id, nome);
  }

  const clienteCondominioMap = new Map<string, string>();
  const idsPendentes = idsClientesFiltro ? new Set([...idsClientesFiltro].filter(Boolean)) : undefined;
  let page = 1;
  while (page <= 20 && (!idsPendentes || idsPendentes.size > 0)) {
    const clientesResp = await ixcListar(apiToken, "/cliente", { qtype: "id", query: "", session: "1", sortname: "id", sortorder: "asc", rp: "5000", page: String(page), grid_param: "[]" }).catch(() => ({ registros: [] }));
    const registros = clientesResp.registros ?? [];
    if (registros.length === 0) break;
    for (const cli of registros) {
      const id = String(cli.id ?? "").trim();
      if (!id || (idsPendentes && !idsPendentes.has(id))) continue;
      const idCondom = String(cli.id_condominio ?? "").trim();
      const nomeCond = idCondom && idCondom !== "0" ? condominioNomeMap.get(idCondom) : "";
      const bairro = String(cli.bairro ?? "").trim();
      if (nomeCond) clienteCondominioMap.set(id, nomeCond);
      else if (bairro) clienteCondominioMap.set(id, bairro);
      idsPendentes?.delete(id);
    }
    if (registros.length < 5000) break;
    page += 1;
  }

  const planoInfoMap = new Map<string, { nome: string; valor: number }>();
  for (const p of planosResp.registros ?? []) {
    const id = String(p.id ?? "").trim();
    if (!id) continue;
    const nome = String(p.nome ?? p.contrato ?? p.descricao ?? p.plano ?? `Plano #${id}`).trim();
    const valor = num(p.valor_contrato) || num(p.valor) || num(p.valor_plano);
    planoInfoMap.set(id, { nome, valor });
  }

  return { clienteCondominioMap, planoInfoMap };
}

async function carregarClienteCondominioMap(apiToken: string, idsClientesFiltro: Set<string>) {
  const condominiosResp = await ixcListar(apiToken, "/cliente_condominio", { qtype: "id", query: "", session: "1", sortname: "id", sortorder: "asc", rp: "5000", page: "1", grid_param: "[]" }).catch(() => ({ registros: [] }));
  const condominioNomeMap = new Map<string, string>();
  for (const cond of condominiosResp.registros ?? []) {
    const id = String(cond.id ?? "").trim();
    const nome = String(cond.condominio ?? cond.nome ?? cond.descricao ?? "").trim();
    if (id && nome) condominioNomeMap.set(id, nome);
  }

  const clienteCondominioMap = new Map<string, string>();
  const idsPendentes = new Set([...idsClientesFiltro].filter(Boolean));
  let page = 1;
  while (page <= 20 && idsPendentes.size > 0) {
    const clientesResp = await ixcListar(apiToken, "/cliente", { qtype: "id", query: "", session: "1", sortname: "id", sortorder: "asc", rp: "5000", page: String(page), grid_param: "[]" }).catch(() => ({ registros: [] }));
    const registros = clientesResp.registros ?? [];
    if (registros.length === 0) break;
    for (const cli of registros) {
      const id = String(cli.id ?? "").trim();
      if (!id || !idsPendentes.has(id)) continue;
      const idCondom = String(cli.id_condominio ?? "").trim();
      const nomeCond = idCondom && idCondom !== "0" ? condominioNomeMap.get(idCondom) : "";
      const bairro = String(cli.bairro ?? "").trim();
      if (nomeCond) clienteCondominioMap.set(id, nomeCond);
      else if (bairro) clienteCondominioMap.set(id, bairro);
      idsPendentes.delete(id);
    }
    if (registros.length < 5000) break;
    page += 1;
  }

  return clienteCondominioMap;
}

async function carregarCondominiosNomeMap(apiToken: string) {
  const condominiosResp = await ixcListar(apiToken, "/cliente_condominio", { qtype: "id", query: "", session: "1", sortname: "id", sortorder: "asc", rp: "5000", page: "1", grid_param: "[]" }).catch(() => ({ registros: [] }));
  const condominioNomeMap = new Map<string, string>();
  for (const cond of condominiosResp.registros ?? []) {
    const id = String(cond.id ?? cond.id_condominio ?? "").trim();
    const nome = String(cond.condominio ?? cond.nome ?? cond.descricao ?? cond.razao ?? cond.fantasia ?? "").trim();
    if (id && nome) condominioNomeMap.set(id, nome);
  }
  return condominioNomeMap;
}

async function carregarCondominiosPorNomeNormalizado(apiToken: string) {
  const condominiosResp = await ixcListar(apiToken, "/cliente_condominio", { qtype: "id", query: "", session: "1", sortname: "id", sortorder: "asc", rp: "5000", page: "1", grid_param: "[]" }).catch(() => ({ registros: [] }));
  const map = new Map<string, string[]>();
  for (const cond of condominiosResp.registros ?? []) {
    const id = String(cond.id ?? cond.id_condominio ?? "").trim();
    const nome = String(cond.condominio ?? cond.nome ?? cond.descricao ?? cond.razao ?? cond.fantasia ?? "").trim();
    const chave = normalizarTexto(nome);
    if (!id || !chave) continue;
    const ids = map.get(chave) ?? [];
    ids.push(id);
    map.set(chave, ids);
  }
  return map;
}

async function contarContratosAtivadosPorCondominio(apiToken: string, idCondominio: string, startDate: string, endDate: string) {
  const data = await ixcListar(apiToken, "/cliente_contrato", {
    qtype: "cliente_contrato.id_condominio",
    query: idCondominio,
    session: "1",
    sortname: "cliente_contrato.data_ativacao",
    sortorder: "desc",
    rp: "1",
    page: "1",
    grid_param: gridParam([
      { TB: "cliente_contrato.id_condominio", OP: "=", P: idCondominio },
      { TB: "cliente_contrato.status", OP: "=", P: "A" },
      { TB: "cliente_contrato.data_ativacao", OP: ">=", P: startDate },
      { TB: "cliente_contrato.data_ativacao", OP: "<=", P: endDate },
    ]),
  });
  const total = parseInt(String(data?.total ?? "0"), 10);
  if (Number.isFinite(total)) return total;
  return Array.isArray(data?.registros) ? data.registros.length : 0;
}

async function carregarEntradasCondominiosPeriodo(apiToken: string, targetCondominios: string[], startDate: string, endDate: string) {
  const targets = new Set(targetCondominios.map(normalizarTexto).filter(Boolean));
  const entradasPorCondominio = new Map<string, number>();
  if (targets.size === 0) return entradasPorCondominio;
  const [contratosAtivacaoResp, contratosCadastroResp] = await Promise.all([
    ixcListar(apiToken, "/cliente_contrato", { qtype: "id", query: "", session: "1", sortname: "data_ativacao", sortorder: "desc", rp: "5000", page: "1", grid_param: "[]" }),
    ixcListar(apiToken, "/cliente_contrato", { qtype: "id", query: "", session: "1", sortname: "data_cadastro_sistema", sortorder: "desc", rp: "1000", page: "1", grid_param: "[]" }),
  ]);
  const contratosAtivacao = contratosAtivacaoResp.registros ?? [];
  const contratosCadastro = contratosCadastroResp.registros ?? [];
  const condominioNomeMap = await carregarCondominiosNomeMap(apiToken);

  const anoMesAtual = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }).substring(0, 7);
  const instaladasMes = contratosAtivacao.filter((c) => {
    const d = getDataAtivacaoContrato(c);
    return c.status === "A" && Boolean(d && d.substring(0, 7) === anoMesAtual);
  });
  const isPreAguardando = (pc: Record<string, unknown>) => {
    const sc = String(pc.status_contrato ?? "").toLowerCase();
    if (sc.includes("pré-contrato") || sc.includes("pre-contrato") || sc.includes("pre_contrato")) return true;
    const d = String(pc.data_ativacao ?? "").substring(0, 10);
    return !d || d === "0000-00-00";
  };
  const preMesDedup = (() => {
    const vistos = new Set<string>();
    const out: Array<Record<string, unknown>> = [];
    for (const pc of contratosCadastro) {
      if (!isPreAguardando(pc)) continue;
      const d = getDataBaseContrato(pc);
      if (!d || d.substring(0, 7) !== anoMesAtual) continue;
      const k = getChaveContrato(pc);
      if (k && vistos.has(k)) continue;
      if (k) vistos.add(k);
      out.push(pc);
    }
    return out;
  })();
  const entradas = [...instaladasMes, ...preMesDedup];
  const idsClientesEntradas = new Set(entradas.map((item) => String(item.id_cliente ?? "").trim()).filter(Boolean));
  const clienteCondominioMap = await carregarClienteCondominioMap(apiToken, idsClientesEntradas);

  for (const item of entradas) {
    const idCliente = String(item.id_cliente ?? "").trim();
    const nomePorCliente = idCliente ? clienteCondominioMap.get(idCliente) : undefined;
    const chavePorCliente = normalizarTexto(nomePorCliente);
    if (targets.has(chavePorCliente)) {
      entradasPorCondominio.set(chavePorCliente, (entradasPorCondominio.get(chavePorCliente) ?? 0) + 1);
      continue;
    }
    const idCondominio = String(item.id_condominio ?? item.condominio_id ?? item.id_cliente_condominio ?? "").trim();
    const nome =
      (idCondominio && idCondominio !== "0" ? condominioNomeMap.get(idCondominio) : "") ||
      String(item.condominio ?? item.nome_condominio ?? item.cliente_condominio ?? item.condominio_nome ?? "").trim() ||
      "Não informado";
    const chaveNormalizada = normalizarTexto(nome);
    if (!targets.has(chaveNormalizada)) continue;
    entradasPorCondominio.set(chaveNormalizada, (entradasPorCondominio.get(chaveNormalizada) ?? 0) + 1);
  }

  return entradasPorCondominio;
}

async function aggregate(apiToken: string, input: AggregateInput) {
  const { startDate, endDate, rankingStartDate, rankingEndDate } = input;
  const isFullMode = input.mode === "full";
  const isInstaladasAguardandoMode = input.mode === "instaladasAguardando";

  if (input.mode === "historicoSummary") {
    const contratos = await fetchContratosPeriodoBasico(apiToken, startDate, endDate);
    const vendasNoPeriodoCount = contarVendasPeriodoBasico(contratos, startDate, endDate);
    const instalacoesNoPeriodoCount = contratos.filter((c) =>
      String(c.status ?? "") === "A" && isDateWithin(getDataAtivacaoContrato(c), startDate, endDate)
    ).length;

    return {
      mode: "historicoSummary",
      instalacoesNoPeriodoCount,
      vendasNoPeriodoCount,
      generatedAt: new Date().toISOString(),
    };
  }

  if (input.mode === "papHistorico") {
    const [contratos, vendedoresResp, funcionariosResp] = await Promise.all([
      fetchContratosPeriodoBasico(apiToken, rankingStartDate, rankingEndDate),
      ixcListar(apiToken, "/vendedor", {
        qtype: "id", query: "", session: "1",
        sortname: "id", sortorder: "asc",
        rp: "1000", page: "1", grid_param: "[]",
      }),
      ixcListar(apiToken, "/funcionarios", {
        qtype: "id", query: "", session: "1",
        sortname: "id", sortorder: "asc",
        rp: "1000", page: "1", grid_param: "[]",
      }).catch(() => ixcListar(apiToken, "/funcionario", {
        qtype: "id", query: "", session: "1",
        sortname: "id", sortorder: "asc",
        rp: "1000", page: "1", grid_param: "[]",
      })),
    ]);

    const vendedorIxcMap = new Map<string, Record<string, unknown>>();
    for (const v of vendedoresResp.registros ?? []) {
      if (v?.id != null) vendedorIxcMap.set(String(v.id), v);
    }
    const vendedorMap = new Map<string, string>();
    for (const f of funcionariosResp.registros ?? []) {
      if (f?.id == null) continue;
      const idStr = String(f.id);
      vendedorMap.set(idStr, String(f.funcionario || f.nome || f.razao || f.nome_fantasia || `Vendedor #${idStr}`));
    }

    const normalizeName = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
    const PAP_NOMES = ["ordilei", "douglas", "shirle", "shirley", "jenifer", "jeniffer", "jennifer", "kelly", "jean", "mauricio"];
    const getNomePap = (id: string) => String(
      vendedorIxcMap.get(id)?.nome ??
      vendedorIxcMap.get(id)?.vendedor ??
      vendedorMap.get(id) ??
      `#${id}`,
    );
    const isPapName = (nome: string) => {
      const n = normalizeName(nome);
      return Boolean(n) && PAP_NOMES.some((pn) => n.includes(pn));
    };

    const contagem = new Map<string, number>();
    const rankingMap = new Map<string, Record<string, unknown>>();
    const dataByKey = new Map<string, string | undefined>();
    for (const c of contratos) {
      const k = getChaveContrato(c);
      if (String(c.status ?? "") === "P" && isDateWithin(getDataBaseContrato(c), rankingStartDate, rankingEndDate)) {
        if (k) {
          rankingMap.set(k, c);
          dataByKey.set(k, getDataBaseContrato(c));
        }
      }
      if (String(c.status ?? "") === "A" && isDateWithin(getDataAtivacaoContrato(c), rankingStartDate, rankingEndDate)) {
        if (k && !rankingMap.has(k)) {
          rankingMap.set(k, c);
          dataByKey.set(k, getDataAtivacaoContrato(c));
        }
      }
    }

    // Mensal: total time PAP + por vendedor
    const monthlyTotal = new Map<string, number>(); // "YYYY-MM" -> total
    const monthlyBySeller = new Map<string, Map<string, number>>(); // sellerId -> (YYYY-MM -> count)

    for (const [k, c] of rankingMap.entries()) {
      const id = c.id_vendedor_ativ ? String(c.id_vendedor_ativ) : "";
      if (!id || id === "0" || id === "1" || !isPapName(getNomePap(id))) continue;
      contagem.set(id, (contagem.get(id) ?? 0) + 1);

      const dt = dataByKey.get(k);
      if (dt && dt.length >= 7) {
        const ym = dt.substring(0, 7);
        monthlyTotal.set(ym, (monthlyTotal.get(ym) ?? 0) + 1);
        if (!monthlyBySeller.has(id)) monthlyBySeller.set(id, new Map());
        const m = monthlyBySeller.get(id)!;
        m.set(ym, (m.get(ym) ?? 0) + 1);
      }
    }

    return {
      mode: "papHistorico",
      rankingVendedoresPap: Array.from(contagem.entries())
        .map(([id, totalSales]) => ({ sellerId: id, sellerName: getNomePap(id), totalSales }))
        .sort((a, b) => b.totalSales - a.totalSales || a.sellerName.localeCompare(b.sellerName)),
      monthlyTotalPap: Array.from(monthlyTotal.entries())
        .map(([month, total]) => ({ month, total }))
        .sort((a, b) => a.month.localeCompare(b.month)),
      monthlyBySeller: Array.from(monthlyBySeller.entries()).map(([sellerId, m]) => ({
        sellerId,
        sellerName: getNomePap(sellerId),
        points: Array.from(m.entries())
          .map(([month, total]) => ({ month, total }))
          .sort((a, b) => a.month.localeCompare(b.month)),
      })),
      generatedAt: new Date().toISOString(),
    };
  }

  const shouldLoadVendasDia = !isInstaladasAguardandoMode;
  const shouldLoadAgendamentosDia = !isInstaladasAguardandoMode;
  const shouldLoadAguardandoRestanteMes = true;
  const shouldLoadAssuntosOs = shouldLoadAgendamentosDia || shouldLoadAguardandoRestanteMes;

  if (input.mode === "comparativoCondominios") {
    const targetCondominios = Array.isArray(input.targetCondominios)
      ? input.targetCondominios.map((x) => String(x ?? "").trim()).filter(Boolean).slice(0, 12)
      : [];
    const targets = new Set(targetCondominios.map(normalizarTexto).filter(Boolean));
    const entradasPorCondominio = new Map<string, number>();
    if (targets.size > 0) {
      // Busca contratos ATIVADOS no período (filtro server-side) e mapeia condomínio.
      const contratosAtivacao = await fetchContratosComFiltro(apiToken, "data_ativacao", startDate, endDate);
      const ativadasNoPeriodo = contratosAtivacao.filter(
        (c) => String(c.status ?? "") === "A" && isDateWithin(getDataAtivacaoContrato(c), startDate, endDate),
      );
      const condominioNomeMap = await carregarCondominiosNomeMap(apiToken);
      const idsClientes = new Set(
        ativadasNoPeriodo.map((c) => String(c.id_cliente ?? "").trim()).filter(Boolean),
      );
      const clienteCondominioMap = await carregarClienteCondominioMap(apiToken, idsClientes);
      for (const item of ativadasNoPeriodo) {
        const idCliente = String(item.id_cliente ?? "").trim();
        const nomePorCliente = idCliente ? clienteCondominioMap.get(idCliente) : undefined;
        const chavePorCliente = normalizarTexto(nomePorCliente);
        if (chavePorCliente && targets.has(chavePorCliente)) {
          entradasPorCondominio.set(chavePorCliente, (entradasPorCondominio.get(chavePorCliente) ?? 0) + 1);
          continue;
        }
        const idCondominio = String(
          (item as any).id_condominio ?? (item as any).condominio_id ?? (item as any).id_cliente_condominio ?? "",
        ).trim();
        const nome =
          (idCondominio && idCondominio !== "0" ? condominioNomeMap.get(idCondominio) : "") ||
          String((item as any).condominio ?? (item as any).nome_condominio ?? (item as any).cliente_condominio ?? (item as any).condominio_nome ?? "").trim();
        const chaveNormalizada = normalizarTexto(nome);
        if (!chaveNormalizada || !targets.has(chaveNormalizada)) continue;
        entradasPorCondominio.set(chaveNormalizada, (entradasPorCondominio.get(chaveNormalizada) ?? 0) + 1);
      }
    }
    return {
      mode: "comparativoCondominios",
      instaladasAguardandoPorCondominio: targetCondominios.map((nome) => ({
        nome,
        qtd: entradasPorCondominio.get(normalizarTexto(nome)) ?? 0,
      })),
      generatedAt: new Date().toISOString(),
    };
  }


  // Período expandido para cobrir tanto data_ativacao quanto data_cadastro_sistema/ranking
  const minStart = [startDate, rankingStartDate].sort()[0];
  const maxEnd = [endDate, rankingEndDate].sort().reverse()[0];

  // Garante que a janela de atendimentos sempre inclua os últimos 10 dias,
  // necessário para detectar backoffices/PAPs ativos recentemente mesmo quando
  // o período selecionado é curto (ex.: "Hoje").
  const dezDiasAtrasStr = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 10);
    return d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  })();
  const hojeAtendStr = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const atendStart = [minStart, dezDiasAtrasStr].sort()[0];
  const atendEnd = [maxEnd, hojeAtendStr].sort().reverse()[0];

  const [
    contratosAtivacao,
    contratosCadastro,
    vendedoresResp,
    funcionariosResp,
    usuariosResp,
    assuntosResp,
    assuntosOsResp,
    atendimentos,
  ] = await Promise.all([
    fetchContratosComFiltro(apiToken, "data_ativacao", atendStart, atendEnd),
    fetchContratosComFiltro(apiToken, "data_cadastro_sistema", atendStart, atendEnd),
    isFullMode ? ixcListar(apiToken, "/vendedor", {
      qtype: "id", query: "", session: "1",
      sortname: "id", sortorder: "asc",
      rp: "1000", page: "1", grid_param: "[]",
    }) : Promise.resolve({ registros: [] }),
    isFullMode ? ixcListar(apiToken, "/funcionarios", {
      qtype: "id", query: "", session: "1",
      sortname: "id", sortorder: "asc",
      rp: "1000", page: "1", grid_param: "[]",
    }).catch(() =>
      ixcListar(apiToken, "/funcionario", {
        qtype: "id", query: "", session: "1",
        sortname: "id", sortorder: "asc",
        rp: "1000", page: "1", grid_param: "[]",
      }),
    ) : Promise.resolve({ registros: [] }),
    isFullMode ? ixcListar(apiToken, "/usuarios", {
      qtype: "id", query: "", session: "1",
      sortname: "id", sortorder: "asc",
      rp: "1000", page: "1", grid_param: "[]",
    }).catch(() => ({ registros: [] })) : Promise.resolve({ registros: [] }),
    shouldLoadVendasDia ? ixcListar(apiToken, "/su_ticket_assunto", {
      qtype: "id", query: "", session: "1",
      sortname: "id", sortorder: "asc",
      rp: "1000", page: "1", grid_param: "[]",
    }) : Promise.resolve({ registros: [] }),
    shouldLoadAssuntosOs ? ixcListar(apiToken, "/su_oss_assunto", {
      qtype: "id", query: "", session: "1",
      sortname: "id", sortorder: "asc",
      rp: "1000", page: "1", grid_param: "[]",
    }).catch(() => ({ registros: [] })) : Promise.resolve({ registros: [] }),
    isFullMode ? fetchAtendimentosPeriodoComFiltro(apiToken, atendStart, atendEnd) : Promise.resolve([]),
  ]);

  // Dedup contratos por id (mesmo registro pode vir nas duas buscas)
  const contratoMap = new Map<string, Record<string, unknown>>();
  for (const c of [...contratosAtivacao, ...contratosCadastro]) {
    const id = String(c.id ?? "");
    if (id) contratoMap.set(id, c);
  }
  const contratos = Array.from(contratoMap.values());
  // Para esta agregação, o conjunto serve tanto como "contratos" (status A) quanto "preContratos" (status P)
  const preContratos = contratos;

  const vendedoresIxc = vendedoresResp.registros ?? [];
  const funcionarios = funcionariosResp.registros ?? [];
  const usuariosIxc = usuariosResp.registros ?? [];
  const assuntos = assuntosResp.registros ?? [];
  const assuntosOs = assuntosOsResp.registros ?? [];
  const assuntoOsMap = new Map<string, string>();
  for (const a of assuntosOs) {
    const id = String(a.id ?? a.id_assunto ?? "").trim();
    const nome = String(a.assunto ?? a.descricao ?? a.titulo ?? "").trim();
    if (id && nome) assuntoOsMap.set(id, nome);
  }

  const usuarioMap = new Map<string, string>();
  for (const u of usuariosIxc) {
    if (u?.id == null) continue;
    const idStr = String(u.id);
    const nome = String(
      u.funcionario || u.nome || u.usuario || u.login || u.email || `Usuário #${idStr}`,
    );
    usuarioMap.set(idStr, nome);
  }

  const vendedorIxcMap = new Map<string, Record<string, unknown>>();
  for (const v of vendedoresIxc) {
    if (v?.id != null) vendedorIxcMap.set(String(v.id), v);
  }

  const vendedorMap = new Map<string, string>();
  for (const f of funcionarios) {
    if (f?.id == null) continue;
    const idStr = String(f.id);
    const nome = String(f.funcionario || f.nome || f.razao || f.nome_fantasia || `Vendedor #${idStr}`);
    vendedorMap.set(idStr, nome);
  }

  const idsAssuntoInstalacao = new Set<string>();
  for (const a of assuntos) {
    const texto = normalizarTexto(`${a.descricao ?? ""} ${a.assunto ?? ""} ${a.titulo ?? ""}`);
    if (texto.includes("instala")) {
      const id = String(a.id ?? a.id_assunto ?? "").trim();
      if (id) idsAssuntoInstalacao.add(id);
    }
  }

  const hojeStr = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const [anoHoje, mesHoje] = hojeStr.split("-");
  const ultimoDiaMesStr = `${anoHoje}-${mesHoje}-${String(new Date(Number(anoHoje), Number(mesHoje), 0).getDate()).padStart(2, "0")}`;
  const ordensAgendamentoHoje = shouldLoadAgendamentosDia ? await fetchOrdensServicoAgendamentoHoje(apiToken, hojeStr).catch(() => []) : [];
  const ordensAgendamentoRestanteMes = shouldLoadAguardandoRestanteMes ? await fetchOrdensServicoAgendamentoPeriodo(apiToken, hojeStr, ultimoDiaMesStr).catch(() => []) : [];
  const atendimentosVendasDia = isFullMode || !shouldLoadVendasDia
    ? []
    : await fetchAtendimentosPeriodoComFiltro(apiToken, hojeStr, hojeStr).catch(() => []);

  const contratosNoPeriodo = contratos.filter((c) =>
    isDateWithin(getDataAtivacaoContrato(c), startDate, endDate),
  );
  const vendasEfetivadas = contratosNoPeriodo.filter((c) => c.status === "A");
  const totalVendas = vendasEfetivadas.length;
  const instalacoesNoPeriodoCount = totalVendas;

  const instalacoesDoDiaCount = contratos.filter(
    (c) => getDataAtivacaoContrato(c) === hojeStr,
  ).length;
  const agendamentosDoDiaCount = ordensAgendamentoHoje.filter((os) => {
    const idAssuntoOs = String(os.id_assunto ?? "").trim();
    const assunto = normalizarTexto(assuntoOsMap.get(idAssuntoOs) ?? os.assunto ?? os.assunto_os ?? os.descricao_assunto ?? os.titulo ?? os.mensagem ?? "");
    // Mantém a contagem da agenda original do dia, mesmo após a OS ser executada/solucionada.
    return OS_ASSUNTO_AGENDAMENTO_REGEX.test(assunto);
  }).length;

  const isOsAtivacaoServico = (os: Record<string, unknown>) => {
    const idAssuntoOs = String(os.id_assunto ?? "").trim();
    const assunto = normalizarTexto(assuntoOsMap.get(idAssuntoOs) ?? os.assunto ?? os.assunto_os ?? os.descricao_assunto ?? os.titulo ?? os.mensagem ?? "");
    return OS_ASSUNTO_AGENDAMENTO_REGEX.test(assunto);
  };
  const getDataAgendamentoOs = (os: Record<string, unknown>) => normalizeIxcDate(os.data_agenda ?? os.data_reservada ?? os.data_agendamento ?? os.data_abertura);

  const matchInstalacao = (a: Record<string, unknown>) => {
    const idAssunto = String(a.id_assunto ?? "").trim();
    const byId = idsAssuntoInstalacao.size > 0 && idAssunto !== "" && idsAssuntoInstalacao.has(idAssunto);
    const byText = normalizarTexto(a.assunto ?? a.titulo ?? a.descricao_assunto ?? "") === "instalacao";
    return byId || byText;
  };
  const isStatusValido = (a: Record<string, unknown>) => {
    const raw = String(a.novo_status ?? a.su_status ?? a.status ?? "");
    const label = normalizarTexto(STATUS_LABELS[raw] ?? raw);
    const cod = normalizarTexto(a.status_os_cod ?? a.status_os ?? a.su_status ?? a.status ?? "");
    return STATUS_VALIDOS.has(label) || STATUS_COD_VALIDOS.has(cod);
  };
  const getDataAbertura = (a: Record<string, unknown>) => {
    const raw = a.data_abertura ?? a.criado_em ?? a.data_criacao ?? a.data_cadastro;
    if (!raw) return undefined;
    const d = String(raw).substring(0, 10);
    return d === "0000-00-00" ? undefined : d;
  };
  const getAtendimentoBackofficeId = (a: Record<string, unknown>) => {
    // Campo "Colaborador responsável" do ticket de instalação (backoffice que finaliza com o cliente)
    for (const raw of [
      a.id_responsavel_tecnico,
      a.id_funcionario_responsavel,
      a.id_funcionario,
      a.id_usuarios,
      a.updated_user,
    ]) {
      const id = String(raw ?? "").trim();
      if (id && id !== "0") return id;
    }
    return "";
  };

  const vendasPeriodoNovoLista = atendimentos.filter((a) => {
    if (!matchInstalacao(a)) return false;
    if (!isStatusValido(a)) return false;
    const d = getDataAbertura(a);
    return Boolean(d && d >= startDate && d <= endDate);
  });
  const vendasDiaBase = isFullMode ? vendasPeriodoNovoLista : atendimentosVendasDia;
  const vendasDoDiaCount = vendasDiaBase.filter((a) => {
    if (!matchInstalacao(a)) return false;
    if (!isStatusValido(a)) return false;
    return getDataAbertura(a) === hojeStr;
  }).length;
  const vendasPeriodoNovoCount = vendasPeriodoNovoLista.length;

  const mapaPeriodo = new Map<string, Record<string, unknown>>();
  for (const c of preContratos) {
    if (c.status !== "P") continue;
    if (!isDateWithin(getDataBaseContrato(c), startDate, endDate)) continue;
    const k = getChaveContrato(c);
    if (k) mapaPeriodo.set(k, c);
  }
  for (const c of contratos) {
    if (c.status !== "A") continue;
    if (!isDateWithin(getDataAtivacaoContrato(c), startDate, endDate)) continue;
    const k = getChaveContrato(c);
    if (k && !mapaPeriodo.has(k)) mapaPeriodo.set(k, c);
  }
  const vendasNoPeriodoCount = mapaPeriodo.size;

  const primeiroDiaMes = `${hojeStr.substring(0, 7)}-01`;
  const mapaMes = new Map<string, Record<string, unknown>>();
  for (const c of preContratos) {
    if (c.status !== "P") continue;
    const d = getDataBaseContrato(c);
    if (!d || d < primeiroDiaMes || d > hojeStr) continue;
    const k = getChaveContrato(c);
    if (k) mapaMes.set(k, c);
  }
  for (const c of contratos) {
    if (c.status !== "A") continue;
    const d = getDataAtivacaoContrato(c);
    if (!d || d < primeiroDiaMes || d > hojeStr) continue;
    const k = getChaveContrato(c);
    if (k && !mapaMes.has(k)) mapaMes.set(k, c);
  }
  const totalVendasMesAtual = mapaMes.size;

  const anoMesAtual = hojeStr.substring(0, 7);
  const instaladasCacheKey = `instaladas-aguardando|os-agenda-v2|${startDate}|${endDate}|${hojeStr}|${ultimoDiaMesStr}`;
  const instaladasMes = contratos.filter((c) => c.status === "A" && isDateWithin(getDataAtivacaoContrato(c), startDate, endDate));
  const aguardandoOs = (() => {
    const out: Array<Record<string, unknown>> = [];
    for (const os of ordensAgendamentoRestanteMes) {
      if (!isOsAtivacaoServico(os)) continue;
      const d = getDataAgendamentoOs(os);
      if (!d || d.substring(0, 7) !== anoMesAtual || d < hojeStr || d > ultimoDiaMesStr) continue;
      out.push(os);
    }
    return out;
  })();
  const instaladasAguardandoCount = instaladasMes.length + aguardandoOs.length;

  const instaladasAguardandoBase = [...instaladasMes, ...aguardandoOs];
  const instaladasSourceHash = await sha256(JSON.stringify(
    instaladasAguardandoBase
      .map((item) => ({
        id: getChaveContrato(item),
        status: item.status,
        cliente: item.id_cliente,
        plano: item.id_vd_contrato,
        ativacao: getDataAtivacaoContrato(item),
        base: getDataBaseContrato(item),
        valor: item.valor_contrato ?? item.valor_plano,
      }))
      .sort((a, b) => String(a.id).localeCompare(String(b.id))),
  ));
  const cachedInstaladas = await readInstaladasDbCache(instaladasCacheKey);
  let instaladasAguardandoPorCondominio = cachedInstaladas?.payload.instaladasAguardandoPorCondominio ?? [];
  let instaladasAguardandoPorPlano = cachedInstaladas?.payload.instaladasAguardandoPorPlano ?? [];
  let instaladasAguardandoTotalValor = cachedInstaladas?.payload.instaladasAguardandoTotalValor ?? 0;
  let instaladasAguardandoTicketMedio = cachedInstaladas?.payload.instaladasAguardandoTicketMedio ?? 0;

  if (!cachedInstaladas || cachedInstaladas.sourceHash !== instaladasSourceHash) {
  const idsClientesInstaladas = new Set(
    instaladasAguardandoBase.map((item) => String(item.id_cliente ?? "").trim()).filter(Boolean),
  );
  const { clienteCondominioMap, planoInfoMap } = await carregarClientesCondominiosEPlanos(apiToken, idsClientesInstaladas);
  const agruparTop = (items: Array<Record<string, unknown>>, getNome: (item: Record<string, unknown>) => string): QtdAgg[] => {
    const m = new Map<string, number>();
    for (const item of items) {
      const nome = getNome(item).trim() || "Não informado";
      m.set(nome, (m.get(nome) ?? 0) + 1);
    }
    return Array.from(m.entries()).map(([nome, qtd]) => ({ nome, qtd })).sort((a, b) => b.qtd - a.qtd || a.nome.localeCompare(b.nome, "pt-BR"));
  };
  instaladasAguardandoPorCondominio = agruparTop(instaladasAguardandoBase, (item) => {
        const idCliente = String(item.id_cliente ?? "").trim();
        return clienteCondominioMap.get(idCliente) ?? "Não informado";
      });
  instaladasAguardandoPorPlano = agruparTop(instaladasAguardandoBase, (item) => {
        const idPlano = String(item.id_vd_contrato ?? "").trim();
        return (idPlano && planoInfoMap.get(idPlano)?.nome) || String(item.contrato ?? "Sem plano");
      });
  instaladasAguardandoTotalValor = 0;
  let instaladasAguardandoItensComValor = 0;
  for (const item of instaladasAguardandoBase) {
    const idPlano = String(item.id_vd_contrato ?? "").trim();
    const valor = (idPlano && planoInfoMap.get(idPlano)?.valor) || num(item.valor_contrato) || num(item.valor_plano);
    if (valor > 0) {
      instaladasAguardandoTotalValor += valor;
      instaladasAguardandoItensComValor += 1;
    }
  }
  instaladasAguardandoTicketMedio = instaladasAguardandoItensComValor > 0 ? instaladasAguardandoTotalValor / instaladasAguardandoItensComValor : 0;
  await upsertInstaladasDbCache(instaladasCacheKey, anoMesAtual, instaladasSourceHash, {
    instaladasAguardandoCount,
    instaladasAguardandoTotalValor,
    instaladasAguardandoTicketMedio,
    instaladasAguardandoPorCondominio,
    instaladasAguardandoPorPlano,
    anoMesReferenciaInstaladas: anoMesAtual,
    generatedAt: new Date().toISOString(),
  });
  }

  if (input.mode === "instaladasAguardando") {
    return {
      mode: "instaladasAguardando",
      instaladasAguardandoCount,
      instaladasAguardandoTotalValor,
      instaladasAguardandoTicketMedio,
      instaladasAguardandoPorCondominio,
      instaladasAguardandoPorPlano,
      anoMesReferenciaInstaladas: anoMesAtual,
      generatedAt: new Date().toISOString(),
    };
  }

  if (!isFullMode) {
    return {
      mode: "summary",
      totalVendas,
      instalacoesNoPeriodoCount,
      vendasNoPeriodoCount,
      vendasDoDiaCount,
      instalacoesDoDiaCount,
      agendamentosDoDiaCount,
      instaladasAguardandoCount,
      instaladasAguardandoTotalValor,
      instaladasAguardandoTicketMedio,
      instaladasAguardandoPorCondominio,
      instaladasAguardandoPorPlano,
      totalVendasMesAtual,
      anoMesReferenciaInstaladas: anoMesAtual,
      generatedAt: new Date().toISOString(),
    };
  }

  // Ranking inclui pré-contratos (status P) cadastrados no período
  // + contratos ATIVADOS (status A) no período — MESMA lógica e MESMO dedup
  // do card "Vendas no período" (sem fallback de chave) para garantir que a
  // soma do ranking bata exatamente com o card.
  const rankingMap = new Map<string, Record<string, unknown>>();
  for (const c of preContratos) {
    if (c.status !== "P") continue;
    if (!isDateWithin(getDataBaseContrato(c), rankingStartDate, rankingEndDate)) continue;
    const k = getChaveContrato(c);
    if (k) rankingMap.set(k, c);
  }
  for (const c of contratos) {
    if (c.status !== "A") continue;
    if (!isDateWithin(getDataAtivacaoContrato(c), rankingStartDate, rankingEndDate)) continue;
    const k = getChaveContrato(c);
    if (k && !rankingMap.has(k)) rankingMap.set(k, c);
  }
  const vendasRankingPeriodo = Array.from(rankingMap.values());

  const montarRankingPorCampo = (lista: Array<Record<string, unknown>>, campo: string) => {
    const m = new Map<string, number>();
    for (const c of lista) {
      const v = c[campo];
      if (!v) continue;
      const k = String(v);
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return Array.from(m.entries())
      .map(([id, count]) => ({
        sellerId: id,
        sellerName: vendedorMap.get(id) ?? `#${id}`,
        totalSales: count,
      }))
      .sort((a, b) => b.totalSales - a.totalSales);
  };

  const getNomePap = (id: string) => String(
    vendedorIxcMap.get(id)?.nome ??
    vendedorIxcMap.get(id)?.vendedor ??
    vendedorMap.get(id) ??
    `#${id}`,
  );
  const BACKOFFICE_NOMES = ["adila", "jeniffer", "jennifer", "analia", "laressa"];
  const normalizeName = (s: string) =>
    s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  const isBackofficeName = (nome: string) => {
    const n = normalizeName(nome);
    return BACKOFFICE_NOMES.some((bn) => n.includes(normalizeName(bn)));
  };
  const getNomeBackoffice = (id: string) => String(
    vendedorMap.get(id) ?? usuarioMap.get(id) ?? `#${id}`,
  );
  const getNomeBackofficeAtendimento = (a: Record<string, unknown>) => {
    for (const raw of [
      a.funcionario_responsavel,
      a.colaborador_responsavel,
      a.nome_funcionario_responsavel,
      a.nome_colaborador_responsavel,
      a.usuario_responsavel,
      a.responsavel,
      a.nome_responsavel,
    ]) {
      const nome = String(raw ?? "").trim();
      if (nome && nome !== "0") return nome;
    }

    const id = getAtendimentoBackofficeId(a);
    if (!id) return "";

    const nomePorMapa = getNomeBackoffice(id);
    return nomePorMapa.startsWith("#") ? "" : nomePorMapa;
  };

  // Backoffice: precisa acompanhar exatamente o card "Vendas no período".
  // Por isso usa a mesma base de atendimentos de instalação do card e agrupa
  // pelo usuário que finalizou o atendimento. IDs fora do time entram em
  // "Sem responsável definido".
  // Backoffice deve seguir o período do RANKING (rankingStartDate/rankingEndDate),
  // não o período do card "Vendas no período".
  const vendasBackofficeRankingPeriodo = atendimentos.filter((a) => {
    if (!matchInstalacao(a)) return false;
    if (!isStatusValido(a)) return false;
    const d = getDataAbertura(a);
    return Boolean(d && d >= rankingStartDate && d <= rankingEndDate);
  });
  // Janela "ativos nos últimos 10 dias" — quem não tiver venda nesse intervalo
  // é removido do ranking, independente do período selecionado.
  const dezDiasAtras = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 10);
    return d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  })();
  const hojeRefStr = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

  // Mapa de nomes da equipe backoffice padronizados (canônicos)
  const equipePadronizada = ["Adila", "Jeniffer", "Analia", "Laressa"];
  // Resolve qualquer nome encontrado para o nome canônico da equipe.
  const resolveBackofficeCanonico = (nomeRaw: string): string => {
    const n = normalizeName(nomeRaw);
    for (const canon of equipePadronizada) {
      const cn = normalizeName(canon);
      if (n.includes(cn) || cn.includes(n)) return canon;
    }
    // tenta variações conhecidas
    if (n.includes("jennifer")) return "Jeniffer";
    return "";
  };

  // Backoffices ativos nos últimos 10 dias (usando nome canônico)
  const backofficesAtivos10d = new Set<string>();
  for (const a of atendimentos) {
    if (!matchInstalacao(a)) continue;
    if (!isStatusValido(a)) continue;
    const d = getDataAbertura(a);
    if (!d || d < dezDiasAtras || d > hojeRefStr) continue;
    const idRaw = getAtendimentoBackofficeId(a);
    const nome = getNomeBackofficeAtendimento(a);
    let canon = "";
    if (nome) canon = resolveBackofficeCanonico(nome);
    if (!canon && idRaw) {
      const nomeMapa = getNomeBackoffice(idRaw);
      canon = resolveBackofficeCanonico(nomeMapa);
    }
    if (canon) backofficesAtivos10d.add(canon);
  }

  const rankingBackofficeVendasPeriodo = (() => {
    const contagem = new Map<string, number>();
    // Inicializa apenas os backoffices ativos nos últimos 10 dias com 0,
    // garantindo que apareçam mesmo sem vendas no período selecionado.
    for (const nome of equipePadronizada) {
      if (backofficesAtivos10d.has(nome)) contagem.set(nome, 0);
    }

    for (const a of vendasBackofficeRankingPeriodo) {
      const idRaw = getAtendimentoBackofficeId(a);
      const nome = getNomeBackofficeAtendimento(a);
      let canon = "";
      if (nome) canon = resolveBackofficeCanonico(nome);
      if (!canon && idRaw) {
        const nomeMapa = getNomeBackoffice(idRaw);
        canon = resolveBackofficeCanonico(nomeMapa);
      }
      const id = canon || "__sem__";
      contagem.set(id, (contagem.get(id) ?? 0) + 1);
    }
    return Array.from(contagem.entries())
      .map(([id, totalSales]) => ({
        sellerId: id,
        sellerName: id === "__sem__" ? "Sem responsável definido" : id,
        totalSales,
      }))
      // Esconde "Sem responsável definido" se for 0
      .filter((r) => !(r.sellerId === "__sem__" && r.totalSales === 0))
      // Remove quem não teve nenhuma venda nos últimos 10 dias
      .filter((r) => r.sellerId === "__sem__" || backofficesAtivos10d.has(r.sellerId))
      .sort((a, b) => {
        if (b.totalSales !== a.totalSales) return b.totalSales - a.totalSales;
        return a.sellerName.localeCompare(b.sellerName);
      });
  })();


  // PAP: vendedor de rua = campo "Vendedor ativação" (id_vendedor_ativ)
  // localizado na aba "Taxas de ativação" do contrato.
  // - id_vendedor_ativ = 1 (Vendedor padrão) representa vendas orgânicas/balcão
  //   e NÃO conta como PAP.
  // - Apenas a equipe PAP cadastrada abaixo aparece no ranking.
  const PAP_NOMES = ["ordilei", "douglas", "shirle", "shirley", "jenifer", "jeniffer", "jennifer", "kelly", "jean", "mauricio"];
  const isPapName = (nome: string) => {
    const n = normalizeName(nome);
    if (!n) return false;
    return PAP_NOMES.some((pn) => n.includes(pn));
  };
  // PAPs ativos nos últimos 10 dias (qualquer venda atribuída no período)
  const papsAtivos10d = new Set<string>();
  for (const c of contratos) {
    if (c.status !== "A") continue;
    const d = getDataAtivacaoContrato(c);
    if (!d || d < dezDiasAtras || d > hojeRefStr) continue;
    const id = c.id_vendedor_ativ ? String(c.id_vendedor_ativ) : "";
    if (!id || id === "0" || id === "1") continue;
    if (!isPapName(getNomePap(id))) continue;
    papsAtivos10d.add(id);
  }
  for (const c of preContratos) {
    if (c.status !== "P") continue;
    const d = getDataBaseContrato(c);
    if (!d || d < dezDiasAtras || d > hojeRefStr) continue;
    const id = (c as any).id_vendedor_ativ ? String((c as any).id_vendedor_ativ) : "";
    if (!id || id === "0" || id === "1") continue;
    if (!isPapName(getNomePap(id))) continue;
    papsAtivos10d.add(id);
  }

  const rankingVendedoresPap = (() => {
    const contagem = new Map<string, number>();
    // Inicializa com TODA a equipe PAP encontrada nos cadastros (vendedores IXC + funcionários),
    // garantindo que vendedores sem vendas no período apareçam com 0.
    const idsPap = new Set<string>();
    for (const [id] of vendedorIxcMap.entries()) {
      if (!id || id === "0" || id === "1") continue;
      if (isPapName(getNomePap(id))) idsPap.add(id);
    }
    for (const [id] of vendedorMap.entries()) {
      if (!id || id === "0" || id === "1") continue;
      if (isPapName(getNomePap(id))) idsPap.add(id);
    }
    for (const id of idsPap) contagem.set(id, 0);

    for (const c of vendasRankingPeriodo) {
      const idRaw = c.id_vendedor_ativ;
      const id = idRaw ? String(idRaw) : "";
      if (!id || id === "0" || id === "1") continue;
      const nome = getNomePap(id);
      if (!isPapName(nome)) continue;
      contagem.set(id, (contagem.get(id) ?? 0) + 1);
    }
    return Array.from(contagem.entries())
      .map(([id, total]) => ({ sellerId: id, sellerName: getNomePap(id), totalSales: total }))
      // Remove quem não teve nenhuma venda nos últimos 10 dias
      .filter((r) => papsAtivos10d.has(r.sellerId))
      .sort((a, b) => {
        if (b.totalSales !== a.totalSales) return b.totalSales - a.totalSales;
        return a.sellerName.localeCompare(b.sellerName);
      });
  })();

  const vendasPorVendedor = new Map<string, number>();
  for (const venda of vendasEfetivadas) {
    const id = (venda.id_vendedor || venda.id_vendedor_ativ);
    if (!id) continue;
    const k = String(id);
    vendasPorVendedor.set(k, (vendasPorVendedor.get(k) ?? 0) + 1);
  }
  const rankingVendedores = Array.from(vendasPorVendedor.entries())
    .map(([id, count]) => ({
      sellerId: id,
      sellerName: vendedorMap.get(id) ?? `Vendedor #${id}`,
      totalSales: count,
    }))
    .sort((a, b) => b.totalSales - a.totalSales);

  return {
    mode: "full",
    totalVendas,
    instalacoesNoPeriodoCount,
    vendasNoPeriodoCount,
    vendasDoDiaCount,
    instalacoesDoDiaCount,
    agendamentosDoDiaCount,
    vendasPeriodoNovoCount,
    instaladasAguardandoCount,
    instaladasAguardandoTotalValor,
    instaladasAguardandoTicketMedio,
    instaladasAguardandoPorCondominio,
    instaladasAguardandoPorPlano,
    totalVendasMesAtual,
    rankingVendedores,
    rankingBackofficeVendasPeriodo,
    rankingVendedoresPap,
    anoMesReferenciaInstaladas: anoMesAtual,
    generatedAt: new Date().toISOString(),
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
    let input: AggregateInput;
    if (req.method === "GET") {
      const u = new URL(req.url);
      input = {
        startDate: u.searchParams.get("startDate") ?? "",
        endDate: u.searchParams.get("endDate") ?? "",
        rankingStartDate: u.searchParams.get("rankingStartDate") ?? "",
        rankingEndDate: u.searchParams.get("rankingEndDate") ?? "",
        mode: normalizeMode(u.searchParams.get("mode")),
      };
    } else {
      input = await req.json();
    }

    if (!input.startDate || !input.endDate || !input.rankingStartDate || !input.rankingEndDate) {
      return new Response(
        JSON.stringify({ error: "startDate, endDate, rankingStartDate, rankingEndDate são obrigatórios (YYYY-MM-DD)" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Inclui a data de hoje (timezone São Paulo) na chave para que os contadores
    // "do dia" zerem automaticamente na virada do dia, sem servir cache antigo.
    const hojeSP = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    const targetsCacheKey = input.mode === "comparativoCondominios" && Array.isArray(input.targetCondominios)
      ? input.targetCondominios.map(normalizarTexto).filter(Boolean).sort().join(",")
      : "";
    const cacheKey = `${input.mode ?? "summary"}|${input.startDate}|${input.endDate}|${input.rankingStartDate}|${input.rankingEndDate}|${targetsCacheKey}|${hojeSP}`;
    const now = Date.now();
    const cached = cache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return new Response(
        JSON.stringify({ ...cached.payload as object, cached: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const payload = await aggregate(apiToken, input);
    cache.set(cacheKey, { payload, expiresAt: now + CACHE_TTL_MS });

    return new Response(
      JSON.stringify({ ...payload, cached: false }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("[comercial-dashboard] error:", message);
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
