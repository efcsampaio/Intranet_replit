import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import devlem1 from "@/services/devlem1";
import { supabase } from "@/integrations/supabase/client";
import { useSalesGoals } from "./useSalesGoals";

// ===== DIAGNÓSTICO ÚNICO: testa vários endpoints candidatos para "Atendimentos" =====
let __ranEndpointDiag = false;
async function rodarDiagnosticoEndpoints() {
  if (__ranEndpointDiag) return;
  __ranEndpointDiag = true;

  const candidatos = [
    "/su_ticket",
    "/su_oss_chamado",
    "/su_atendimento",
    "/atendimento",
    "/ticket",
    "/su_ticket_assunto",
    "/su_oss_assunto",
  ];

  console.log("====== [DIAG ENDPOINTS] início ======");

  for (const endpoint of candidatos) {
    // Tentativa 1: POST com ixcsoft: listar (padrão IXC para "listar")
    try {
      const body = {
        qtype: "id", query: "", session: "1",
        sortname: "id", sortorder: "desc",
        rp: "5", page: "1", grid_param: "[]",
      };
      const { data, error } = await supabase.functions.invoke("devlem1-proxy", {
        body: { endpoint, method: "POST", body, headers: { ixcsoft: "listar" } },
      });
      if (error) {
        console.log(`[DIAG] POST listar ${endpoint} → ERRO invoke:`, error.message);
      } else {
        const isErr = (data as Record<string, unknown>)?.type === "error";
        const total = (data as Record<string, unknown>)?.total;
        const regs = (data as { registros?: unknown[] })?.registros;
        console.log(
          `[DIAG] POST listar ${endpoint} → ${isErr ? "ERRO IXC: " + ((data as Record<string, unknown>).message ?? "") : `OK total=${total} registros.length=${regs?.length}`}`
        );
        if (regs && regs[0]) {
          console.log(`  campos:`, Object.keys(regs[0] as Record<string, unknown>).slice(0, 30));
          console.log(`  primeiro:`, JSON.stringify(regs[0], null, 2).slice(0, 1500));
        }
      }
    } catch (e) {
      console.log(`[DIAG] POST listar ${endpoint} → EXCEPTION:`, (e as Error).message);
    }
  }

  console.log("====== [DIAG ENDPOINTS] fim ======");
}

export interface IxcContrato {
  id: string;
  id_contrato?: string | null;
  id_cliente: string;
  id_vendedor: string | null;
  id_vendedor_ativ: string | null;
  id_responsavel: string | null;
  status: string | null;
  data: string | null;
  data_base?: string | null;
  data_ativacao: string | null;
  data_cadastro_sistema: string | null;
  data_primeira_assinatura?: string | null;
  id_filial: string | null;
  id_vd_contrato: string | null;
  contrato: string | null;
  comissao: string | null;
}

export interface IxcFuncionario {
  id: string;
  nome: string;
  razao?: string;
  nome_fantasia?: string;
  funcionario?: string;
}

export interface IxcVendedor {
  id: string | number;
  nome: string;
  vendedor?: string;
  status?: string;
}

export interface IxcAtendimento {
  id: string | number;
  id_assunto?: string | null;
  assunto?: string | null;
  descricao_assunto?: string | null;
  status?: string | null;
  novo_status?: string | null;
  situacao?: string | null;
  origem?: string | null;
  origem_os_aberta?: string | null;
  prioridade?: string | null;
  data_abertura?: string | null;
  criado_em?: string | null;
  data_criacao?: string | null;
  data_cadastro?: string | null;
  data_ultima_atualizacao?: string | null;
  ultima_alteracao?: string | null;
  setor?: string | null;
  departamento?: string | null;
  tipo?: string | null;
  protocolo?: string | null;
  cliente?: string | null;
  cliente_nome?: string | null;
  razao_social?: string | null;
  diagnostico?: string | null;
  mensagem?: string | null;
}

export interface IxcAssunto {
  id: string | number;
  assunto?: string | null;
  descricao?: string | null;
}

interface ComercialDashboardFilters {
  startDate: string;
  endDate: string;
  rankingStartDate: string;
  rankingEndDate: string;
  currentUserId?: string | null;
  role?: string | null;
}

export interface VendedorRanking {
  sellerId: string;
  sellerName: string;
  totalSales: number;
}

const normalizeIxcDate = (value?: string | null) => {
  if (!value) return undefined;

  const normalized = value.substring(0, 10);
  if (normalized === "0000-00-00") return undefined;

  return normalized;
};

function getDataBaseContrato(c: IxcContrato): string | undefined {
  return (
    normalizeIxcDate(c.data_base) ??
    normalizeIxcDate(c.data) ??
    normalizeIxcDate(c.data_cadastro_sistema) ??
    normalizeIxcDate(c.data_primeira_assinatura)
  );
}

function getDataAtivacaoContrato(c: IxcContrato): string | undefined {
  return normalizeIxcDate(c.data_ativacao);
}

function isDateWithinPeriod(date: string | undefined, startDate: string, endDate: string) {
  return Boolean(date && date >= startDate && date <= endDate);
}

function getChaveContrato(c: IxcContrato): string {
  return String(c.id_contrato ?? c.id ?? "").trim();
}

export function useComercialDashboard({ startDate, endDate, rankingStartDate, rankingEndDate, currentUserId, role }: ComercialDashboardFilters) {
  useEffect(() => { rodarDiagnosticoEndpoints(); }, []);

  const contratosQuery = useQuery({
    queryKey: ["ixc_contratos_comercial", startDate, endDate],
    queryFn: async () => {
      // IXC não aceita grid_param em /cliente_contrato — filtramos no cliente
      const resultado = await devlem1.contratos({
        rp: 5000,
        sortname: "data_ativacao",
        sortorder: "desc",
      });

      console.log("[Comercial] total bruto recebido do IXC:", resultado.total, "| registros:", resultado.registros.length);
      console.log("[Comercial] primeiro contrato:", JSON.stringify(resultado.registros[0]));

      return resultado.registros;
    },
  });

  const preContratosQuery = useQuery({
    queryKey: ["ixc_precontratos_dia"],
    queryFn: async () => {
      const resultado = await devlem1.contratos({
        rp: 1000,
        sortname: "data_cadastro_sistema",
        sortorder: "desc",
      });

      console.log("[Comercial] preContratos brutos recebidos:", resultado.registros.length);
      if (resultado.registros[0]) {
        console.log("[Comercial] preContrato exemplo:", JSON.stringify(resultado.registros[0]));
      }

      return resultado.registros;
    },
    staleTime: 2 * 60 * 1000,
  });

  const funcionariosQuery = useQuery({
    queryKey: ["ixc_funcionarios_comercial"],
    queryFn: async () => {
      try {
        const { registros } = await devlem1.funcionarios({ rp: 1000 });
        return registros ?? [];
      } catch (err) {
        console.error("[Comercial] Erro ao buscar funcionários:", err);
        return [];
      }
    },
    staleTime: 5 * 60 * 1000,
  });

  const vendedoresQuery = useQuery({
    queryKey: ["ixc_vendedores_comercial"],
    queryFn: async () => {
      try {
        const { registros } = await devlem1.vendedores({ rp: 1000 });
        console.log("[Comercial] Vendedores IXC recebidos:", registros?.length, "| amostra:", JSON.stringify(registros?.[0]));
        return registros ?? [];
      } catch (err) {
        console.error("[Comercial] Erro ao buscar vendedores:", err);
        return [];
      }
    },
    staleTime: 5 * 60 * 1000,
  });

  const atendimentosQuery = useQuery({
    queryKey: ["ixc_atendimentos_comercial_su_ticket"],
    queryFn: async () => {
      try {
        // /su_ticket não aceita sort por data_abertura — usar id desc
        const { registros } = await devlem1.atendimentos({
          rp: 5000,
          sortname: "id",
          sortorder: "desc",
        });
        const lista = registros ?? [];
        console.log("[su_ticket] Total bruto recebido:", lista.length);
        if (lista[0]) {
          const first = lista[0] as Record<string, unknown>;
          console.log("[su_ticket] Primeiro registro completo:", JSON.stringify(first, null, 2));
          console.log("[su_ticket] Todos os campos disponíveis:", Object.keys(first));
          console.log(
            "[su_ticket] Campos de data:",
            Object.keys(first).filter((k) =>
              k.includes("data") || k.includes("criado") || k.includes("abertura")
            )
          );
          const sample = lista.slice(0, 200) as Array<Record<string, unknown>>;
          console.log("[su_ticket] 'status' únicos:", [...new Set(sample.map((a) => a.status))]);
          console.log("[su_ticket] 'novo_status' únicos:", [...new Set(sample.map((a) => a.novo_status))]);
          console.log("[su_ticket] 'situacao' únicos:", [...new Set(sample.map((a) => a.situacao))]);
          console.log("[su_ticket] 'assunto' únicos (top 10):", [...new Set(sample.map((a) => a.assunto))].slice(0, 10));
          console.log("[su_ticket] 'id_assunto' únicos (top 10):", [...new Set(sample.map((a) => a.id_assunto))].slice(0, 10));
        }
        return lista;
      } catch (err) {
        console.error("[Comercial] Erro ao buscar atendimentos /su_ticket:", err);
        return [];
      }
    },
    staleTime: 2 * 60 * 1000,
  });

  const assuntosQuery = useQuery({
    queryKey: ["ixc_assuntos_atendimento"],
    queryFn: async () => {
      try {
        const { registros } = await devlem1.assuntosAtendimento({ rp: 1000 });
        console.log("[Comercial Assuntos] recebidos:", registros?.length);
        if (registros?.[0]) console.log("[Comercial Assuntos] exemplo:", JSON.stringify(registros[0]));
        return registros ?? [];
      } catch (err) {
        console.error("[Comercial] Erro ao buscar assuntos:", err);
        return [];
      }
    },
    staleTime: 10 * 60 * 1000,
  });

  const clientesQuery = useQuery({
    queryKey: ["ixc_clientes_comercial"],
    queryFn: async () => {
      try {
        const { registros } = await devlem1.clientes({
          rp: 5000,
          sortname: "id",
          sortorder: "desc",
        });
        console.log("[Comercial Clientes] recebidos:", registros?.length);
        if (registros?.[0]) console.log("[Comercial Clientes] exemplo keys:", Object.keys(registros[0]));
        return registros ?? [];
      } catch (err) {
        console.error("[Comercial] Erro ao buscar clientes:", err);
        return [];
      }
    },
    staleTime: 10 * 60 * 1000,
  });

  const parsedEnd = new Date(endDate);
  const year = parsedEnd.getFullYear();
  const month = parsedEnd.getMonth() + 1;
  const salesGoalsQuery = useSalesGoals(year, month);

  const data = useMemo(() => {
    const contratosBase = (contratosQuery.data ?? []) as unknown as IxcContrato[];
    const preContratos = (preContratosQuery.data ?? []) as unknown as IxcContrato[];
    const contratosAtivos = contratosBase;
    const funcionarios = (funcionariosQuery.data ?? []) as unknown as IxcFuncionario[];
    const vendedoresIxc = (vendedoresQuery.data ?? []) as unknown as IxcVendedor[];
    const goals = salesGoalsQuery.data ?? [];
    const atendimentos = (atendimentosQuery.data ?? []) as unknown as IxcAtendimento[];
    const assuntos = (assuntosQuery.data ?? []) as unknown as IxcAssunto[];
    const clientes = (clientesQuery.data ?? []) as unknown as Array<Record<string, unknown>>;

    // Mapa id_cliente -> nome (razao / fantasia / nome)
    const clienteNomeMap = new Map<string, string>();
    for (const c of clientes) {
      const id = c?.id != null ? String(c.id) : "";
      if (!id) continue;
      const nome = String(
        c.razao ?? c.fantasia ?? c.nome ?? c.razao_social ?? c.cliente ?? `#${id}`
      );
      clienteNomeMap.set(id, nome);
    }
    console.log("[Comercial Clientes] map size:", clienteNomeMap.size);

    // ====== Vendas no período (NOVO) — baseado em Atendimentos do IXC ======
    // O IXC retorna apenas id_assunto (numérico) — precisamos resolver via tabela /su_oss_assunto
    const assuntoMap = new Map<string, string>();
    for (const a of assuntos) {
      if (a?.id) {
        const nome = String(a.assunto ?? a.descricao ?? "").toLowerCase();
        assuntoMap.set(String(a.id), nome);
      }
    }

    // IDs de assuntos que contêm "instala" no nome
    const idsAssuntoInstalacao = new Set<string>();
    for (const [id, nome] of assuntoMap.entries()) {
      if (nome.includes("instala")) idsAssuntoInstalacao.add(id);
    }
    console.log("[VendasPeriodoNovo] assuntos totais:", assuntoMap.size, "| assuntos de instalação:", idsAssuntoInstalacao.size, "| ids:", [...idsAssuntoInstalacao]);

    // Status visíveis na tela "Atendimentos" do IXC: Novo, Pendente, Em progresso, Solucionado
    // A API pode retornar tanto labels (novo_status) quanto códigos (status)
    const STATUS_VALIDOS_LABEL = new Set([
      "novo",
      "pendente",
      "em progresso",
      "solucionado",
      "em andamento",
    ]);
    const STATUS_VALIDOS_CODIGO = new Set([
      "N", "P", "EP", "S", "A", "AN", "AS", "EN", "EX", "AG", "RAG",
    ]);

    const getDataAbertura = (a: IxcAtendimento): string | undefined => {
      const rec = a as unknown as Record<string, string | undefined>;
      const raw =
        a.criado_em ??
        a.data_abertura ??
        rec.data_criacao ??
        rec.data_cadastro ??
        rec.data;
      if (!raw) return undefined;
      const d = String(raw).substring(0, 10);
      return d === "0000-00-00" ? undefined : d;
    };

    // Helper: normalizar texto (remove acentos, lowercase) para busca livre
    const normalizarTexto = (s: string) =>
      s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

    const FILTRO_TEXTO_LIVRE = normalizarTexto("instala");

    // Diagnóstico de filtros
    let cntStatus = 0, cntPeriodo = 0, cntInstala = 0;

    const vendasPeriodoNovoLista = atendimentos.filter((a) => {
      // 1) Status válido — aceita label OU código
      const statusRaw = String(a.novo_status ?? a.status ?? "").trim();
      const statusOk =
        STATUS_VALIDOS_LABEL.has(normalizarTexto(statusRaw)) ||
        STATUS_VALIDOS_CODIGO.has(statusRaw);
      if (!statusOk) return false;
      cntStatus++;

      // 2) Data de abertura no período
      const dataAb = getDataAbertura(a);
      if (!dataAb) return false;
      if (dataAb < startDate || dataAb > endDate) return false;
      cntPeriodo++;

      // 3) Filtro "instala" — equivalente à caixa "Filtrar por" do IXC.
      //    Aceita se: id_assunto pertence a um assunto de instalação
      //    OU qualquer campo textual contém "instala" (sem acento).
      const idAssunto = String(a.id_assunto ?? "").trim();
      const matchPorIdAssunto = idAssunto && idsAssuntoInstalacao.has(idAssunto);

      const rec = a as unknown as Record<string, unknown>;
      const nomeAssuntoResolvido = assuntoMap.get(idAssunto) ?? "";
      const textoGeral = normalizarTexto(
        [
          nomeAssuntoResolvido,
          a.descricao_assunto ?? "",
          a.assunto ?? "",
          rec.cliente_nome ?? "",
          rec.cliente ?? "",
          rec.razao ?? "",
          rec.nome_contato ?? "",
          rec.contato ?? "",
          rec.observacoes ?? "",
          rec.observacao ?? "",
          rec.diagnostico ?? "",
          rec.mensagem ?? "",
          rec.titulo ?? "",
        ]
          .map((v) => String(v ?? ""))
          .join(" ")
      );
      const matchPorTexto = textoGeral.includes(FILTRO_TEXTO_LIVRE);

      if (!matchPorIdAssunto && !matchPorTexto) return false;
      cntInstala++;

      // 4) Origem e Prioridade = Todas → não filtrar
      return true;
    });

    console.log("[VendasPeriodoNovo] Diagnóstico filtros — passou status:", cntStatus, "| +período:", cntPeriodo, "| +instala:", cntInstala);

    // Enriquecer cada atendimento com cliente_nome e assunto resolvidos
    const vendasPeriodoNovoListaEnriquecida = vendasPeriodoNovoLista.map((a) => {
      const rec = a as unknown as Record<string, unknown>;
      const idCliente = rec.id_cliente != null ? String(rec.id_cliente) : "";
      const idAssunto = String(a.id_assunto ?? "").trim();
      const clienteNome =
        (rec.cliente_nome as string) ??
        (rec.cliente as string) ??
        (rec.razao as string) ??
        clienteNomeMap.get(idCliente) ??
        (idCliente ? `#${idCliente}` : "—");
      const assuntoNome =
        a.assunto ||
        a.descricao_assunto ||
        assuntoMap.get(idAssunto) ||
        (idAssunto ? `#${idAssunto}` : "—");
      return {
        ...a,
        cliente_nome: clienteNome,
        assunto: assuntoNome,
      } as IxcAtendimento;
    });

    const vendasPeriodoNovoCount = vendasPeriodoNovoListaEnriquecida.length;

    console.log("[VendasPeriodoNovo] Período:", startDate, "→", endDate);
    console.log("[VendasPeriodoNovo] Total atendimentos recebidos:", atendimentos.length);
    console.log("[VendasPeriodoNovo] Status únicos:", [...new Set(atendimentos.map((a) => a.status))]);
    console.log("[VendasPeriodoNovo] id_assunto únicos (top 20):", [...new Set(atendimentos.map((a) => a.id_assunto))].slice(0, 20));
    console.log("[VendasPeriodoNovo] Total após filtros:", vendasPeriodoNovoCount);
    console.log(
      "[VendasPeriodoNovo] Amostra:",
      vendasPeriodoNovoLista.slice(0, 10).map((a) => ({
        id: a.id,
        status: a.status,
        id_assunto: a.id_assunto,
        nome_assunto: assuntoMap.get(String(a.id_assunto)),
        origem: a.origem ?? a.origem_os_aberta,
        prioridade: a.prioridade,
        data_abertura: getDataAbertura(a),
      }))
    );

    // Mapa de vendedores IXC (tabela /vendedor) para o ranking PAP
    const vendedorIxcMap = new Map<string, IxcVendedor>();
    for (const v of vendedoresIxc) {
      if (v && v.id) vendedorIxcMap.set(String(v.id), v);
    }
    console.log("[Comercial] vendedorIxcMap (tabela Vendedor) tamanho:", vendedorIxcMap.size, "| amostra:", Array.from(vendedorIxcMap.entries()).slice(0, 5).map(([k, v]) => ({ id: k, vendedor: v.vendedor })));

    // Filtrar por período no cliente (IXC não aceita grid_param em /cliente_contrato)
    const contratosNoPeriodo = contratosAtivos.filter((c) =>
      isDateWithinPeriod(getDataAtivacaoContrato(c), startDate, endDate)
    );

    console.log("[Comercial] contratos no período:", contratosNoPeriodo.length, "de", contratosAtivos.length);

    const vendedorMap = new Map<string, string>();
    const funcionarioMap = new Map<string, IxcFuncionario>();
    for (const func of funcionarios) {
      if (func.id) {
        const idStr = String(func.id);
        const f = func as unknown as Record<string, unknown>;
        const nome = String(f.funcionario || f.nome || f.razao || f.nome_fantasia || `Vendedor #${func.id}`);
        vendedorMap.set(idStr, nome);
        funcionarioMap.set(idStr, func);
      }
    }

    // Debug: ver estrutura real do funcionário e sample do map
    if (funcionarios.length > 0) {
      console.log("[Comercial] funcionário exemplo (todos os campos):", JSON.stringify(funcionarios[0]));
      console.log("[Comercial] vendedorMap tamanho:", vendedorMap.size, "| sample:", Array.from(vendedorMap.entries()).slice(0, 3));
    }

    // Debug: IDs usados nos contratos vs IDs no map
    const idsNosContratos = new Set<string>();
    for (const c of contratosAtivos.slice(0, 50)) {
      if (c.id_vendedor) idsNosContratos.add(String(c.id_vendedor));
      if (c.id_vendedor_ativ) idsNosContratos.add(String(c.id_vendedor_ativ));
      if (c.id_responsavel) idsNosContratos.add(String(c.id_responsavel));
    }
    const idsEncontrados = Array.from(idsNosContratos).filter(id => vendedorMap.has(id));
    const idsNaoEncontrados = Array.from(idsNosContratos).filter(id => !vendedorMap.has(id));
    console.log("[Comercial] IDs nos contratos encontrados no map:", idsEncontrados.length, "de", idsNosContratos.size);
    if (idsNaoEncontrados.length > 0) {
      console.log("[Comercial] IDs NÃO encontrados no map (primeiros 5):", idsNaoEncontrados.slice(0, 5));
    }

    const vendasEfetivadas = contratosNoPeriodo.filter((c) => c.status === "A");

    console.log("[Comercial] total contratos no período:", contratosNoPeriodo.length);
    console.log("[Comercial] status encontrados:", [...new Set(contratosNoPeriodo.map((c) => c.status))]);
    console.log("[Comercial] com status A:", vendasEfetivadas.length);

    // Debug PAP: dados brutos
    console.log("[Comercial PAP Debug] preContratos brutos (amostra):", preContratos.slice(0, 3).map(c => ({ id: c.id, status: c.status, id_vendedor_ativ: c.id_vendedor_ativ, data_cadastro_sistema: c.data_cadastro_sistema })));
    console.log("[Comercial PAP Debug] Total preContratos:", preContratos.length);
    console.log("[Comercial PAP Debug] Funcionários brutos (amostra):", funcionarios.slice(0, 3).map(f => JSON.stringify(f)));
    console.log("[Comercial PAP Debug] funcionarioMap tamanho:", funcionarioMap.size, "| amostra:", Array.from(funcionarioMap.entries()).slice(0, 3).map(([k, v]) => ({ id: k, keys: Object.keys(v as unknown as Record<string, unknown>) })));

    const hoje = new Date();
    const hojeStr = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;

    const vendasDoDia = preContratos.filter((c) => {
      if (c.status !== "P") return false;
      const dataCad = c.data_cadastro_sistema?.substring(0, 10);
      if (!dataCad) return false;
      return dataCad === hojeStr;
    });

    console.log("[Comercial] vendasDoDia (pré-contrato hoje):", vendasDoDia.length);
    console.log("[Comercial] hojeStr para vendasDoDia:", hojeStr);

    // Instalações do dia: contratos ativados hoje
    const instalacoesDoDia = contratosAtivos.filter((c) => getDataAtivacaoContrato(c) === hojeStr);
    const instalacoesDoDiaCount = instalacoesDoDia.length;
    console.log("[Comercial] instalacoesDoDia:", instalacoesDoDiaCount);

    // Vendas no período: pré-contratos (status P pela data base) + contratos ativos (status A pela mesma regra de instalações)
    const vendasPreContratosPeriodo = preContratos.filter((c) => {
      if (c.status !== "P") return false;
      return isDateWithinPeriod(getDataBaseContrato(c), startDate, endDate);
    });

    const vendasContratosAtivosPeriodo = contratosAtivos.filter((c) => {
      if (c.status !== "A") return false;
      return isDateWithinPeriod(getDataAtivacaoContrato(c), startDate, endDate);
    });

    const mapaContratosPeriodo = new Map<string, IxcContrato>();
    for (const c of vendasPreContratosPeriodo) {
      const chave = getChaveContrato(c);
      if (!chave) continue;
      mapaContratosPeriodo.set(chave, c);
    }

    for (const c of vendasContratosAtivosPeriodo) {
      const chave = getChaveContrato(c);
      if (!chave || mapaContratosPeriodo.has(chave)) continue;
      mapaContratosPeriodo.set(chave, c);
    }

    const vendasCombinadasPeriodo = Array.from(mapaContratosPeriodo.values());
    const vendasNoPeriodoCount = vendasCombinadasPeriodo.length;

    console.log("[Comercial VendasPeriodo] P no período:", vendasPreContratosPeriodo.length);
    console.log("[Comercial VendasPeriodo] Ativos no período:", vendasContratosAtivosPeriodo.length);
    console.log("[Comercial VendasPeriodo] Contratos únicos no período:", vendasNoPeriodoCount);
    console.log(
      "[Comercial VendasPeriodo] IDs amostra:",
      vendasCombinadasPeriodo.slice(0, 20).map((c) => ({
        id: getChaveContrato(c),
        status: c.status,
        data_base: getDataBaseContrato(c),
      }))
    );

    // Helper: montar ranking por campo
    const funcPorId = (id: string) => vendedorMap.get(id) ?? `#${id}`;

    const montarRankingPorCampo = (
      lista: IxcContrato[],
      campo: keyof IxcContrato
    ): VendedorRanking[] => {
      const mapa = new Map<string, number>();
      for (const c of lista) {
        const val = c[campo];
        if (!val) continue;
        const key = String(val);
        mapa.set(key, (mapa.get(key) ?? 0) + 1);
      }
      return Array.from(mapa.entries())
        .map(([id, count]) => ({
          sellerId: id,
          sellerName: funcPorId(id),
          totalSales: count,
        }))
        .sort((a, b) => b.totalSales - a.totalSales);
    };

    // Rankings: filtrados pelo período próprio dos rankings
    const vendasRankingPeriodo = preContratos.filter((c) => {
      if (c.status !== "P") return false;
      const dataCad = c.data_cadastro_sistema?.substring(0, 10);
      if (!dataCad) return false;
      return dataCad >= rankingStartDate && dataCad <= rankingEndDate;
    });

    console.log("[Comercial] vendasRankingPeriodo:", vendasRankingPeriodo.length, "de", rankingStartDate, "a", rankingEndDate);

    const rankingBackofficeVendasPeriodo = montarRankingPorCampo(vendasRankingPeriodo, "id_responsavel" as keyof IxcContrato);

    // Ranking Vendedores PAP: por id_vendedor_ativ, usando tabela Vendedor do IXC
    const rankingVendedoresPap = (() => {
      const contagem = new Map<string, number>();
      for (const c of vendasRankingPeriodo) {
        const raw = c.id_vendedor_ativ;
        const id = raw ? String(raw) : "";
        if (!id || id === "0" || id === "1") continue;
        contagem.set(id, (contagem.get(id) ?? 0) + 1);
      }

      return Array.from(contagem.entries())
        .map(([id, total]) => {
          const vendedor = vendedorIxcMap.get(id);
          const nome = vendedor?.nome || vendedor?.vendedor || `Vendedor #${id}`;
          return {
            sellerId: id,
            sellerName: nome,
            totalSales: total,
          };
        })
        .sort((a, b) => b.totalSales - a.totalSales);
    })();

    // Visibility rules
    const isSupervisor = role === "admin";
    const isBackoffice = role === "financeiro" || role === "rh";
    const isVendedor = role === "comercial";

    // Se currentUserId não estiver vinculado, não filtrar por vendedor
    const hasUserId = currentUserId !== null && currentUserId !== undefined && currentUserId !== "";

    const isOwn = (c: IxcContrato) =>
      String(c.id_vendedor) === String(currentUserId) ||
      String(c.id_vendedor_ativ) === String(currentUserId);

    // Cards de total
    const vendasParaTotal =
      isSupervisor || isBackoffice || !hasUserId
        ? vendasEfetivadas
        : vendasEfetivadas.filter(isOwn);

    const totalVendas = vendasParaTotal.length;

    // Ranking
    const vendasParaRanking =
      isSupervisor || !hasUserId
        ? vendasEfetivadas
        : vendasEfetivadas.filter(isOwn);

    const vendasPorVendedor = new Map<string, number>();
    for (const venda of vendasParaRanking) {
      const vendedorId = venda.id_vendedor || venda.id_vendedor_ativ;
      if (!vendedorId) continue;
      const key = String(vendedorId);
      vendasPorVendedor.set(key, (vendasPorVendedor.get(key) ?? 0) + 1);
    }

    const rankingVendedores: VendedorRanking[] = Array.from(vendasPorVendedor.entries())
      .map(([id, count]) => ({
        sellerId: id,
        sellerName: vendedorMap.get(id) ?? `Vendedor #${id}`,
        totalSales: count,
      }))
      .sort((a, b) => b.totalSales - a.totalSales);

    // % da Meta Atingida: SEMPRE usa vendas do mês atual (1º do mês até hoje),
    // independente do filtro de período (startDate/endDate)
    const hojeDate = new Date();
    const primeiroDiaMesStr = `${hojeDate.getFullYear()}-${String(hojeDate.getMonth() + 1).padStart(2, "0")}-01`;

    const vendasMesAtualPre = preContratos.filter((c) => {
      if (c.status !== "P") return false;
      const dataBase = getDataBaseContrato(c);
      return Boolean(dataBase && dataBase >= primeiroDiaMesStr && dataBase <= hojeStr);
    });

    const vendasMesAtualAtivos = contratosAtivos.filter((c) => {
      if (c.status !== "A") return false;
      const dataAtiv = getDataAtivacaoContrato(c);
      return Boolean(dataAtiv && dataAtiv >= primeiroDiaMesStr && dataAtiv <= hojeStr);
    });

    const mapaMesAtual = new Map<string, IxcContrato>();
    for (const c of vendasMesAtualPre) {
      const chave = getChaveContrato(c);
      if (chave) mapaMesAtual.set(chave, c);
    }
    for (const c of vendasMesAtualAtivos) {
      const chave = getChaveContrato(c);
      if (chave && !mapaMesAtual.has(chave)) mapaMesAtual.set(chave, c);
    }
    const totalVendasMesAtual = mapaMesAtual.size;

    const metaGlobal = goals.find((g) => g.seller_id === null);
    const metaMes = metaGlobal?.goal_value ?? 0;
    const percentualMeta = metaMes > 0 ? Math.min(100, (totalVendasMesAtual / metaMes) * 100) : 0;

    console.log("[Comercial Meta] Mês atual:", primeiroDiaMesStr, "a", hojeStr, "| total único:", totalVendasMesAtual, "| meta:", metaMes);

    return {
      totalVendas,
      rankingVendedores,
      metaMes,
      percentualMeta,
      vendasEfetivadas: vendasParaTotal,
      goals,
      isSupervisor,
      isBackoffice,
      isVendedor,
      canEditGoal: isSupervisor,
      vendasDoDiaCount: vendasDoDia.length,
      vendasDoDia,
      rankingBackofficeVendasPeriodo,
      rankingVendedoresPap,
      instalacoesDoDiaCount,
      instalacoesDoDia,
      vendasNoPeriodoCount,
      vendasCombinadasPeriodo,
      totalVendasMesAtual,
      vendasPeriodoNovoCount,
      vendasPeriodoNovoLista: vendasPeriodoNovoListaEnriquecida,
    };
  }, [contratosQuery.data, preContratosQuery.data, funcionariosQuery.data, vendedoresQuery.data, salesGoalsQuery.data, atendimentosQuery.data, assuntosQuery.data, clientesQuery.data, currentUserId, role, startDate, endDate, rankingStartDate, rankingEndDate]);

  return {
    data,
    loading: contratosQuery.isLoading || preContratosQuery.isLoading || funcionariosQuery.isLoading || vendedoresQuery.isLoading || salesGoalsQuery.isLoading || atendimentosQuery.isLoading || assuntosQuery.isLoading || clientesQuery.isLoading,
    error: contratosQuery.error || preContratosQuery.error || funcionariosQuery.error || vendedoresQuery.error || salesGoalsQuery.error || atendimentosQuery.error || assuntosQuery.error || clientesQuery.error,
  };
}
