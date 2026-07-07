// Edge function: agrega recebimentos do IXC no período (relatório de recebimentos).
// Filtra fn_areceber por baixa_data entre startDate e endDate, status = 'R' (recebido).
// Retorna: { clientes, titulosRecebidos, totalRecebido }

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DEVLEM1_BASE_URL = "https://sistemak2.com.br/webservice/v1";
const CACHE_TTL_MS = 15 * 60 * 1000;

interface FilialAgg { id: string; clientes: number; titulos: number; total: number; }
interface TipoRecebAgg { tipo: string; nome: string; titulos: number; total: number; }
interface ContaBancariaAgg { carteiraId: string; banco: string; empresa: string; agencia: string; conta: string; titular: string; nome: string; titulos: number; total: number; }
interface Payload {
  clientes: number;
  titulosRecebidos: number;
  totalRecebido: number;
  porFilial?: FilialAgg[];
  porTipoRecebimento?: TipoRecebAgg[];
  porContaBancaria?: ContaBancariaAgg[];
}
interface CacheEntry {
  expiresAt: number;
  payload: Payload;
}
const cache = new Map<string, CacheEntry>();

interface IxcResp {
  total: string | number;
  registros: Array<Record<string, unknown>>;
}

type DateField = "baixa_data" | "pagamento_data" | "credito_data";

const FIVE_FILIAL_ID = "9";
const FIVE_CARTEIRAS = new Set(["12", "28"]);

const campoDataParam = (dateField: DateField, date: string, boundary: "start" | "end") => {
  if (dateField === "baixa_data") return `${date} ${boundary === "start" ? "00:00:00" : "23:59:59"}`;
  return date;
};

const minDate = (a: string, b: string) => (a > b ? b : a);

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

// Mapeamento de códigos do IXC -> nome amigável do tipo de recebimento.
// IXC usa o campo `tipo_doc` (ou variações) com códigos de 1 caractere.
const TIPO_RECEB_MAP: Record<string, string> = {
  B: "Boleto",
  D: "Dinheiro",
  H: "Cheque",
  X: "Cartão de crédito",
  C: "Cartão de crédito",
  E: "Cartão de débito",
  P: "Pix",
  T: "Transferência",
  O: "Depósito",
  K: "Débito em conta",
  R: "Crédito",
  N: "Nenhum",
};

const normalizarTipoReceb = (raw: unknown): { tipo: string; nome: string } => {
  const s = String(raw ?? "").trim();
  if (!s) return { tipo: "?", nome: "Não informado" };
  if (s.toLowerCase() === "gateway") return { tipo: "BOL", nome: "Boletos" };
  // se já vier o nome completo
  if (s.length > 2) {
    return { tipo: s.toUpperCase().slice(0, 3), nome: s };
  }
  const up = s.toUpperCase();
  return { tipo: up, nome: TIPO_RECEB_MAP[up] ?? `Outro (${up})` };
};

const primeiroTexto = (obj: Record<string, unknown> | undefined, campos: string[]) => {
  if (!obj) return "";
  for (const campo of campos) {
    const valor = String(obj[campo] ?? "").trim();
    if (valor) return valor;
  }
  return "";
};

const montarNomeConta = (carteiraId: string, banco: string, empresa: string, agencia: string, conta: string, titular: string) => {
  const bancoLimpo = banco || "Banco não informado";
  const empresaLimpa = empresa || titular || "Empresa não informada";
  const partes = [bancoLimpo, empresaLimpa];
  if (agencia) partes.push(`Ag. ${agencia}`);
  if (conta) partes.push(`Conta corrente ${conta}`);
  return `${partes.join(" • ")} — Carteira ${carteiraId}`;
};

const bancoEmpresaDaDescricaoConta = (descricao: string) => {
  const partes = descricao
    .split(/\s+-\s+|\s+–\s+|\s+—\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  return {
    banco: partes[0] ?? "",
    empresa: partes.slice(1).join(" - "),
  };
};

async function buscarCarteiras(apiToken: string, ids: string[]) {
  const resultado = new Map<string, Record<string, unknown>>();
  await Promise.all(ids.map(async (id) => {
    try {
      const data = await ixcListar(apiToken, "/fn_carteira_cobranca", {
        qtype: "fn_carteira_cobranca.id",
        query: id,
        oper: "=",
        session: "1",
        sortname: "fn_carteira_cobranca.id",
        sortorder: "asc",
        rp: "1",
        page: "1",
      });
      const registro = Array.isArray(data?.registros) ? data.registros[0] : undefined;
      if (registro) resultado.set(id, registro);
    } catch (error) {
      console.warn(`[financeiro-recebimentos] carteira ${id} não localizada:`, error instanceof Error ? error.message : error);
    }
  }));
  return resultado;
}

async function buscarContas(apiToken: string, ids: string[]) {
  const resultado = new Map<string, Record<string, unknown>>();
  const idsUnicos = Array.from(new Set(ids.filter(Boolean)));
  await Promise.all(idsUnicos.map(async (id) => {
    try {
      const data = await ixcListar(apiToken, "/contas", {
        qtype: "contas.id",
        query: id,
        oper: "=",
        session: "1",
        sortname: "contas.id",
        sortorder: "asc",
        rp: "1",
        page: "1",
      });
      const registro = Array.isArray(data?.registros) ? data.registros[0] : undefined;
      if (registro) resultado.set(id, registro);
    } catch (error) {
      console.warn(`[financeiro-recebimentos] conta ${id} não localizada:`, error instanceof Error ? error.message : error);
    }
  }));
  return resultado;
}

async function agregarRecebimentos(
  apiToken: string,
  startDate: string,
  endDate: string,
  dateField: DateField = "baixa_data",
) {
  // O relatório de recebimentos do IXC considera a data de recebimento/pagamento.
  // Como a API não aceita >=/<= em campos datetime, usamos um range fechado por hora.
  // IXC trata datetime com OP ">=" e "<=" inclusivos. Usamos o range completo do dia.
  const grid = JSON.stringify([
    { TB: `fn_areceber.${dateField}`, OP: ">=", P: campoDataParam(dateField, startDate, "start") },
    { TB: `fn_areceber.${dateField}`, OP: "<=", P: campoDataParam(dateField, endDate, "end") },
    { TB: "fn_areceber.status", OP: "=", P: "R" },
  ]);

  const rp = 5000;
  let pagina = 1;
  let totalGeral = Number.POSITIVE_INFINITY;
  let acumulados = 0;

  let titulosRecebidos = 0;
  let totalRecebido = 0;
  const clientesSet = new Set<string>();
  const filiais = new Map<string, { clientes: Set<string>; titulos: number; total: number }>();
  const fiveTituloIds = new Set<string>();
  const fiveClientes = new Set<string>();
  let fiveTotal = 0;
  const tipos = new Map<string, { nome: string; titulos: number; total: number }>();
  const contas = new Map<string, { banco: string; empresa: string; agencia: string; conta: string; titular: string; titulos: number; total: number }>();

  while (acumulados < totalGeral && pagina <= 30) {
    const data = await ixcListar(apiToken, "/fn_areceber", {
      qtype: "fn_areceber.id",
      query: "",
      session: "1",
      sortname: `fn_areceber.${dateField}`,
      sortorder: "desc",
      rp: String(rp),
      page: String(pagina),
      grid_param: grid,
    });

    const registros = Array.isArray(data?.registros) ? data.registros : [];
    if (pagina === 1) {
      const t = parseInt(String(data?.total ?? registros.length), 10);
      totalGeral = Number.isFinite(t) && t > 0 ? t : registros.length;
      if (registros[0]) {
        console.log("[diag] amostra registro 0:", JSON.stringify(registros[0]));
      }
    }
    if (registros.length === 0) break;

    for (const r of registros) {
      titulosRecebidos += 1;
      const valor = num((r as any).pagamento_valor) || num((r as any).valor_recebido) || num((r as any).valor);
      totalRecebido += valor;
      const cli = String((r as any).id_cliente ?? "").trim();
      if (cli) clientesSet.add(cli);

      const filialId = String((r as any).filial_id ?? (r as any).id_filial ?? (r as any).filial ?? "").trim() || "0";
      const carteiraId = String(
        (r as any).id_carteira_cobranca ??
        (r as any).carteira_cobranca_id ??
        (r as any).id_carteira ??
        (r as any).carteira ??
        ""
      ).trim();
      const tituloId = String((r as any).id ?? "").trim();
      const entraFive = filialId === FIVE_FILIAL_ID || FIVE_CARTEIRAS.has(carteiraId);
      if (entraFive) {
        if (tituloId) fiveTituloIds.add(tituloId);
        if (cli) fiveClientes.add(cli);
        fiveTotal += valor;
      }
      let f = filiais.get(filialId);
      if (!f) {
        f = { clientes: new Set<string>(), titulos: 0, total: 0 };
        filiais.set(filialId, f);
      }
      f.titulos += 1;
      f.total += valor;
      if (cli) f.clientes.add(cli);

      // tipo de recebimento — IXC retorna em `tipo_recebimento` (texto: Gateway/Boleto/Pix/etc)
      // Detecta Pix explicitamente via `recebido_via_pix=S` ou `pix_txid`.
      const recebidoPix = String((r as any).recebido_via_pix ?? "").toUpperCase() === "S"
        || String((r as any).pix_txid ?? "").trim() !== "";
      let tipoRaw: string;
      if (recebidoPix) {
        tipoRaw = "Pix";
      } else {
        tipoRaw = String(
          (r as any).tipo_recebimento ??
          (r as any).tipo_doc ??
          (r as any).tipo_documento ??
          (r as any).forma_pagamento ??
          ""
        ).trim();
        if (!tipoRaw) {
          // fallback: usa forma_recebimento (1 letra) ou marca como "Não informado"
          const fr = String((r as any).forma_recebimento ?? "").trim().toUpperCase();
          tipoRaw = fr || "Não informado";
        }
      }
      const { tipo, nome } = normalizarTipoReceb(tipoRaw);
      let t = tipos.get(tipo);
      if (!t) {
        t = { nome, titulos: 0, total: 0 };
        tipos.set(tipo, t);
      }
      t.titulos += 1;
      t.total += valor;

      if (carteiraId) {
        let c = contas.get(carteiraId);
        if (!c) {
          c = {
            banco: primeiroTexto(r, ["banco", "nome_banco", "banco_nome"]),
            empresa: primeiroTexto(r, ["empresa", "nome_empresa", "razao_social", "filial", "nome_filial"]),
            agencia: primeiroTexto(r, ["agencia", "agencia_conta", "numero_agencia"]),
            conta: primeiroTexto(r, ["conta", "numero_conta", "conta_corrente"]),
            titular: primeiroTexto(r, ["titular", "nome_titular", "titular_conta", "beneficiario"]),
            titulos: 0,
            total: 0,
          };
          contas.set(carteiraId, c);
        }
        c.titulos += 1;
        c.total += valor;
      }
    }

    acumulados += registros.length;
    if (registros.length < rp) break;
    pagina += 1;
  }

  if (dateField === "credito_data" && fiveTituloIds.size > 0) {
    filiais.set(FIVE_FILIAL_ID, {
      clientes: fiveClientes,
      titulos: fiveTituloIds.size,
      total: fiveTotal,
    });
  }

  const porFilial: FilialAgg[] = Array.from(filiais.entries()).map(([id, v]) => ({
    id,
    clientes: v.clientes.size,
    titulos: v.titulos,
    total: v.total,
  }));

  const porTipoRecebimento: TipoRecebAgg[] = Array.from(tipos.entries())
    .map(([tipo, v]) => ({ tipo, nome: v.nome, titulos: v.titulos, total: v.total }))
    .sort((a, b) => b.total - a.total);

  const detalhesCarteiras = await buscarCarteiras(apiToken, Array.from(contas.keys()));
  const detalhesContas = await buscarContas(
    apiToken,
    Array.from(detalhesCarteiras.values()).map((detalhe) => primeiroTexto(detalhe, ["id_conta", "conta_id"])),
  );
  const contasPorCarteira: ContaBancariaAgg[] = Array.from(contas.entries())
    .map(([carteiraId, v]) => {
      const detalhe = detalhesCarteiras.get(carteiraId);
      const contaId = primeiroTexto(detalhe, ["id_conta", "conta_id"]);
      const detalheConta = detalhesContas.get(contaId);
      const descricaoConta = primeiroTexto(detalheConta, ["conta", "descricao", "nome"]);
      const parsedConta = bancoEmpresaDaDescricaoConta(descricaoConta);
      const banco = parsedConta.banco || primeiroTexto(detalheConta, ["banco", "nome_banco", "descricao_banco", "razao_banco", "cod_banco"]) || primeiroTexto(detalhe, ["banco", "nome_banco", "descricao_banco", "id_banco", "banco_nome"]) || v.banco;
      const empresa = parsedConta.empresa || primeiroTexto(detalheConta, ["empresa", "nome_empresa", "razao_social", "filial", "nome_filial", "titular", "nome_titular", "beneficiario"]) || primeiroTexto(detalhe, ["empresa", "nome_empresa", "razao_social", "filial", "nome_filial", "titular", "nome_titular", "titular_conta", "beneficiario", "nome"]) || v.empresa || v.titular;
      const agencia = primeiroTexto(detalheConta, ["agencia", "agencia_conta", "numero_agencia"]) || primeiroTexto(detalhe, ["agencia", "agencia_conta", "numero_agencia"]) || v.agencia;
      const conta = primeiroTexto(detalheConta, ["numero_conta", "conta_corrente", "n_conta"]) || primeiroTexto(detalhe, ["numero_conta", "conta_corrente", "n_conta"]) || v.conta;
      const titular = primeiroTexto(detalhe, ["titular", "nome_titular", "titular_conta", "beneficiario", "nome"]) || v.titular;
      return {
        carteiraId,
        banco,
        empresa,
        agencia,
        conta,
        titular,
        nome: montarNomeConta(carteiraId, banco, empresa, agencia, conta, titular),
        titulos: v.titulos,
        total: v.total,
      };
    });

  const contasAgrupadas = new Map<string, ContaBancariaAgg & { carteiras: string[] }>();
  for (const conta of contasPorCarteira) {
    const chave = [conta.banco, conta.empresa || conta.titular, conta.agencia, conta.conta]
      .map((p) => String(p ?? "").trim().toUpperCase())
      .join("|");
    const atual = contasAgrupadas.get(chave);
    if (atual) {
      atual.titulos += conta.titulos;
      atual.total += conta.total;
      atual.carteiras.push(conta.carteiraId);
      atual.carteiraId = atual.carteiras.join(", ");
      atual.nome = montarNomeConta(atual.carteiraId, atual.banco, atual.empresa, atual.agencia, atual.conta, atual.titular);
    } else {
      contasAgrupadas.set(chave, { ...conta, carteiras: [conta.carteiraId] });
    }
  }

  const porContaBancaria: ContaBancariaAgg[] = Array.from(contasAgrupadas.values())
    .map(({ carteiras: _carteiras, ...conta }) => conta)
    .sort((a, b) => b.total - a.total);

  console.log(`[diag] campo=${dateField} resultado: clientes=${clientesSet.size} titulos=${titulosRecebidos} total=${totalRecebido} filiais=${porFilial.length} tipos=${porTipoRecebimento.length} contas=${porContaBancaria.length}`);
  return {
    clientes: clientesSet.size,
    titulosRecebidos,
    totalRecebido,
    porFilial,
    porTipoRecebimento,
    porContaBancaria,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const { requireRole } = await import("../_shared/require-role.ts");
  const auth = await requireRole(req, ["admin", "financeiro", "supervisor"]);
  if (!auth.ok) return auth.response;

  const apiToken = Deno.env.get("DEVLEM1_API_TOKEN");
  if (!apiToken) {
    return new Response(
      JSON.stringify({ error: "DEVLEM1_API_TOKEN not configured" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  try {
    const { startDate, endDate, dateField, debug } = await req.json();
    if (!startDate || !endDate) {
      return new Response(
        JSON.stringify({ error: "startDate e endDate são obrigatórios (YYYY-MM-DD)" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const allowedFields: DateField[] = ["baixa_data", "pagamento_data", "credito_data"];
    const selectedField: DateField = allowedFields.includes(dateField) ? dateField : "credito_data";

    const hojeSP = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    const effectiveEndDate = selectedField === "credito_data" ? minDate(endDate, hojeSP) : endDate;
    const cacheKey = `v16|${selectedField}|${startDate}|${effectiveEndDate}|${hojeSP}`;
    const now = Date.now();
    const cached = cache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return new Response(
        JSON.stringify({ ...cached.payload, cached: true }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (debug) {
      const comparacao = Object.fromEntries(
        await Promise.all(
          allowedFields.map(async (field) => [field, await agregarRecebimentos(apiToken, startDate, field === "credito_data" ? effectiveEndDate : endDate, field)]),
        ),
      );

      return new Response(
        JSON.stringify({ selectedField, comparacao }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const payload = await agregarRecebimentos(apiToken, startDate, effectiveEndDate, selectedField);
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
