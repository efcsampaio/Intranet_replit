import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import devlem1 from "@/services/devlem1";
import { useSalesGoals } from "./useSalesGoals";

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
  [key: string]: unknown;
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

export function useComercialDashboard({ startDate, endDate: endDateProp, rankingStartDate, rankingEndDate, currentUserId, role }: ComercialDashboardFilters) {
  // Recalcula sempre o "hoje" para nunca ficar defasado em relação ao IXC
  const hojeStr = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const [anoHoje, mesHoje] = hojeStr.split("-");
  const ultimoDiaMesStr = `${anoHoje}-${mesHoje}-${String(new Date(Number(anoHoje), Number(mesHoje), 0).getDate()).padStart(2, "0")}`;
  const endDate = endDateProp < hojeStr ? endDateProp : hojeStr;
  const contratosQuery = useQuery({
    queryKey: ["ixc_contratos_comercial", startDate, endDate, rankingStartDate],
    queryFn: async () => {
      // Janela mínima necessária: menor entre startDate, rankingStartDate
      // e 1º dia do mês atual (% de meta sempre considera o mês corrente).
      const primeiroDiaMesStr = `${hojeStr.substring(0, 7)}-01`;
      const menorData = [startDate, rankingStartDate, primeiroDiaMesStr]
        .filter(Boolean)
        .sort()[0];
      const ate = endDate;

      // Buscamos contratos por DOIS campos no servidor IXC (data_ativacao e
      // data_cadastro_sistema), pois alguns cálculos usam data_base. Padrão
      // idêntico ao edge function comercial-dashboard que sabemos funcionar.
      // Antes vinham 5000 contratos sem filtro → 6–9s segurando "Vendas".
      const fetchPorCampo = async (campo: "data_ativacao" | "data_cadastro_sistema") => {
        const rp = 1000;
        let pagina = 1;
        const acc: Array<Record<string, unknown>> = [];
        let totalApi = Number.POSITIVE_INFINITY;
        while (acc.length < totalApi && pagina <= 10) {
          const data = await devlem1.contratos({
            rp,
            pagina,
            qtype: campo,
            query: "",
            sortname: campo,
            sortorder: "desc",
            grid_param: JSON.stringify([
              { TB: `cliente_contrato.${campo}`, OP: ">=", P: menorData },
              { TB: `cliente_contrato.${campo}`, OP: "<=", P: ate },
            ]),
          });
          const registros = Array.isArray(data?.registros) ? data.registros : [];
          if (pagina === 1) {
            const t = parseInt(String(data?.total ?? registros.length), 10);
            totalApi = Number.isFinite(t) && t > 0 ? t : registros.length;
          }
          if (registros.length === 0) break;
          acc.push(...(registros as Array<Record<string, unknown>>));
          if (registros.length < rp) break;
          pagina += 1;
        }
        return acc;
      };

      const [porAtivacao, porCadastro] = await Promise.all([
        fetchPorCampo("data_ativacao"),
        fetchPorCampo("data_cadastro_sistema"),
      ]);

      const mapa = new Map<string, Record<string, unknown>>();
      for (const c of [...porAtivacao, ...porCadastro]) {
        const id = String(c.id ?? "");
        if (id) mapa.set(id, c);
      }
      return Array.from(mapa.values());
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
        return registros ?? [];
      } catch (err) {
        console.error("[Comercial] Erro ao buscar vendedores:", err);
        return [];
      }
    },
    staleTime: 5 * 60 * 1000,
  });

  const usuariosQuery = useQuery({
    queryKey: ["ixc_usuarios_comercial"],
    queryFn: async () => {
      try {
        const { registros } = await devlem1.usuarios({ rp: 1000 });
        return registros ?? [];
      } catch (err) {
        console.error("[Comercial] Erro ao buscar usuários:", err);
        return [];
      }
    },
    staleTime: 5 * 60 * 1000,
  });

  const atendimentosQuery = useQuery({
    queryKey: ["ixc_atendimentos_su_ticket", startDate, endDate, rankingStartDate, rankingEndDate],
    queryFn: async () => {
      try {
        const dezDiasAtrasStr = (() => {
          const d = new Date();
          d.setDate(d.getDate() - 10);
          return d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
        })();
        const menorDataNecessaria = [startDate, rankingStartDate, dezDiasAtrasStr].sort()[0];
        let pagina = 1;
        const rp = 10000;
        let totalApi = Number.POSITIVE_INFINITY;
        const todosList: Array<Record<string, unknown>> = [];

        const STATUS_LABELS: Record<string, string> = {
          N: "Novo",
          P: "Pendente",
          EP: "Em progresso",
          S: "Solucionado",
        };

        const normalizarRegistro = (item: Record<string, unknown>) => ({
          ...item,
          assunto: String(item.assunto ?? item.titulo ?? ""),
          descricao_assunto: String(item.descricao_assunto ?? item.descricao ?? item.titulo ?? ""),
          novo_status: String(item.novo_status ?? STATUS_LABELS[String(item.su_status ?? "")] ?? item.su_status ?? ""),
          criado_em: String(item.criado_em ?? item.data_abertura ?? item.data_criacao ?? item.data_cadastro ?? ""),
          mensagem: String(item.mensagem ?? item.menssagem ?? ""),
        });

        // IXC /su_ticket NÃO aceita grid_param de data — paginamos por id desc
        // (≈ data desc) e cortamos client-side assim que a página passa do período.
        // (Tentativa anterior de enviar grid_param fazia a IXC devolver lista vazia,
        // zerando o card de Vendas.)
        while (todosList.length < totalApi) {
          const data = await devlem1.atendimentos({
            rp,
            pagina,
            sortname: "id",
            sortorder: "desc",
          });

          const registrosBrutos = Array.isArray(data?.registros)
            ? data.registros
            : Array.isArray(data)
              ? data
              : [];

          const registros = (registrosBrutos as Array<Record<string, unknown>>).map(normalizarRegistro);

          if (pagina === 1) {
            totalApi = parseInt(String(data?.total ?? (data as { qnt_total?: string | number })?.qnt_total ?? registros.length), 10);
            if (!Number.isFinite(totalApi) || totalApi <= 0) totalApi = registros.length;
          }

          if (registros.length === 0) break;

          // Como vem ordenado por id desc (≈ data desc), guardamos só o necessário
          // para atender os cards e o filtro independente dos rankings.
          const datasPagina = registros
            .map((item) => String((item as Record<string, unknown>).criado_em ?? (item as Record<string, unknown>).data_abertura ?? (item as Record<string, unknown>).data_criacao ?? (item as Record<string, unknown>).data_cadastro ?? "").substring(0, 10))
            .filter((d) => d && d !== "0000-00-00")
            .sort();

          const dentroDoPeriodo = registros.filter((item) => {
            const d = String((item as Record<string, unknown>).criado_em ?? (item as Record<string, unknown>).data_abertura ?? (item as Record<string, unknown>).data_criacao ?? (item as Record<string, unknown>).data_cadastro ?? "").substring(0, 10);
            return d && d !== "0000-00-00" && d >= menorDataNecessaria;
          });
          todosList.push(...dentroDoPeriodo);

          const maiorDataPagina = datasPagina[datasPagina.length - 1];
          if (maiorDataPagina && maiorDataPagina < menorDataNecessaria) {
            break;
          }

          if (todosList.length >= totalApi || registros.length < rp) break;
          pagina += 1;
        }

        return todosList;
      } catch (err) {
        console.error("[su_ticket] Erro:", err);
        return [];
      }
    },
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const assuntosQuery = useQuery({
    queryKey: ["ixc_su_ticket_assunto_instalacao"],
    queryFn: async () => {
      try {
        const data = await devlem1.ticketAssuntos({ rp: 1000, pagina: 1 });
        const lista = Array.isArray(data?.registros)
          ? data.registros
          : Array.isArray(data)
            ? (data as unknown as Array<Record<string, unknown>>)
            : [];

        const normalizar = (s: string) =>
          String(s ?? "")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase();

        const assuntosInstalacao = (lista as Array<Record<string, unknown>>).filter((a) => {
          const texto = normalizar(
            String(a.descricao ?? "") + " " + String(a.assunto ?? "") + " " + String(a.titulo ?? "")
          );
          return texto.includes("instala");
        });

        const idsInstalacao = new Set<string>(
          assuntosInstalacao
            .map((a) => String(a.id ?? a.id_assunto ?? "").trim())
            .filter((x) => x !== "")
        );


        return idsInstalacao;
      } catch (err) {
        console.error("[su_ticket_assunto] Erro:", err);
        return new Set<string>();
      }
    },
    staleTime: 10 * 60 * 1000,
  });

  const ordensAgendamentoHojeQuery = useQuery({
    queryKey: ["ixc_ordens_servico_instalacao_hoje", hojeStr],
    queryFn: async () => {
      try {
        const data = await devlem1.ordensServico({
          qtype: "data_agenda",
          rp: 5000,
          pagina: 1,
          sortname: "data_agenda",
          sortorder: "desc",
          grid_param: JSON.stringify([
            { TB: "su_oss_chamado.data_agenda", OP: ">=", P: `${hojeStr} 00:00:00` },
            { TB: "su_oss_chamado.data_agenda", OP: "<=", P: `${hojeStr} 23:59:59` },
          ]),
        });

        return data.registros ?? [];
      } catch (err) {
        console.error("[Comercial] Erro ao buscar OS agendadas de hoje:", err);
        return [];
      }
    },
    staleTime: 2 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const ordensAgendamentoPeriodoQuery = useQuery({
    queryKey: ["ixc_ordens_servico_instalacao_restante_mes", hojeStr, ultimoDiaMesStr],
    queryFn: async () => {
      try {
        const PAGE_SIZE = 5000;
        const acumulado: Array<Record<string, unknown>> = [];
        let pagina = 1;
        let total = Infinity;

        while (pagina <= 5 && acumulado.length < total) {
          const data = await devlem1.ordensServico({
            qtype: "data_agenda",
            rp: PAGE_SIZE,
            pagina,
            sortname: "data_agenda",
            sortorder: "desc",
            grid_param: JSON.stringify([
              { TB: "su_oss_chamado.data_agenda", OP: ">=", P: `${hojeStr} 00:00:00` },
              { TB: "su_oss_chamado.data_agenda", OP: "<=", P: `${ultimoDiaMesStr} 23:59:59` },
            ]),
          });
          const registros = (data.registros ?? []) as Array<Record<string, unknown>>;
          total = Number(data.total ?? 0) || registros.length;
          acumulado.push(...registros);
          if (registros.length < PAGE_SIZE) break;
          pagina += 1;
        }

        return acumulado;
      } catch (err) {
        console.error("[Comercial] Erro ao buscar OS agendadas do período:", err);
        return [];
      }
    },
    staleTime: 2 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const assuntosOrdensServicoQuery = useQuery({
    queryKey: ["ixc_su_oss_assunto_instalacao"],
    queryFn: async () => {
      try {
        const data = await devlem1.assuntosOrdensServico({
          qtype: "id",
          rp: 1000,
          pagina: 1,
          sortname: "id",
          sortorder: "asc",
        });

        return data.registros ?? [];
      } catch (err) {
        console.error("[Comercial] Erro ao buscar assuntos de OS:", err);
        return [];
      }
    },
    staleTime: 10 * 60 * 1000,
  });

  const clientesQuery = useQuery({
    queryKey: ["ixc_clientes_comercial"],
    queryFn: async () => {
      try {
        const PAGE_SIZE = 5000;
        const MAX_PAGES = 20; // até 100k clientes
        const acumulado: Array<Record<string, unknown>> = [];
        let pagina = 1;
        let total = Infinity;

        while (pagina <= MAX_PAGES && acumulado.length < total) {
          const resp = await devlem1.clientes({
            rp: PAGE_SIZE,
            pagina,
            sortname: "id",
            sortorder: "asc",
          });
          const registros = (resp?.registros ?? []) as Array<Record<string, unknown>>;
          total = Number(resp?.total ?? 0) || registros.length;
          acumulado.push(...registros);
          if (registros.length < PAGE_SIZE) break;
          pagina += 1;
        }

        return acumulado;
      } catch (err) {
        console.error("[Comercial] Erro ao buscar clientes:", err);
        return [];
      }
    },
    staleTime: 10 * 60 * 1000,
  });

  const planosVendaQuery = useQuery({
    queryKey: ["ixc_planos_venda_comercial"],
    queryFn: async () => {
      try {
        const { registros } = await devlem1.planosVenda({
          rp: 1000,
          sortname: "id",
          sortorder: "asc",
        });
        return registros ?? [];
      } catch (err) {
        console.error("[Comercial] Erro ao buscar planos de venda:", err);
        return [];
      }
    },
    staleTime: 10 * 60 * 1000,
  });

  const condominiosQuery = useQuery({
    queryKey: ["ixc_condominios_comercial"],
    queryFn: async () => {
      try {
        const { registros } = await devlem1.condominios({
          rp: 1000,
          sortname: "id",
          sortorder: "asc",
        });
        return registros ?? [];
      } catch (err) {
        console.error("[Comercial] Erro ao buscar condomínios:", err);
        return [];
      }
    },
    staleTime: 10 * 60 * 1000,
  });

  const [year, month] = endDate.split("-").map(Number);
  const salesGoalsQuery = useSalesGoals(year, month);

  const data = useMemo(() => {
    const contratosBase = (contratosQuery.data ?? []) as unknown as IxcContrato[];
    const preContratos = (preContratosQuery.data ?? []) as unknown as IxcContrato[];
    const contratosAtivos = contratosBase;
    const funcionarios = (funcionariosQuery.data ?? []) as unknown as IxcFuncionario[];
    const vendedoresIxc = (vendedoresQuery.data ?? []) as unknown as IxcVendedor[];
    const usuariosIxc = (usuariosQuery.data ?? []) as unknown as Array<Record<string, unknown>>;
    const goals = salesGoalsQuery.data ?? [];
    const atendimentos = (atendimentosQuery.data ?? []) as unknown as IxcAtendimento[];
    const idsAssuntoInstalacao = (assuntosQuery.data ?? new Set<string>()) as Set<string>;
    const ordensAgendamentoHoje = (ordensAgendamentoHojeQuery.data ?? []) as Array<Record<string, unknown>>;
    const ordensAgendamentoPeriodo = (ordensAgendamentoPeriodoQuery.data ?? []) as Array<Record<string, unknown>>;
    const assuntosOrdensServico = (assuntosOrdensServicoQuery.data ?? []) as Array<Record<string, unknown>>;
    const clientes = (clientesQuery.data ?? []) as unknown as Array<Record<string, unknown>>;
    const condominios = (condominiosQuery.data ?? []) as unknown as Array<Record<string, unknown>>;
    const planosVenda = (planosVendaQuery.data ?? []) as unknown as Array<Record<string, unknown>>;

    // Mapa id_vd_contrato -> valor do plano (R$)
    const planoValorMap = new Map<string, number>();
    for (const p of planosVenda) {
      const id = p?.id != null ? String(p.id) : "";
      if (!id) continue;
      const valor = parseFloat(String(p.valor_contrato ?? p.valor ?? "0"));
      if (Number.isFinite(valor) && valor > 0) planoValorMap.set(id, valor);
    }

    const clienteNomeMap = new Map<string, string>();
    const clienteIdCondominioMap = new Map<string, string>();
    const clienteBairroMap = new Map<string, string>();
    for (const c of clientes) {
      const id = c?.id != null ? String(c.id) : "";
      if (!id) continue;
      const nome = String(
        c.razao ?? c.fantasia ?? c.nome ?? c.razao_social ?? c.cliente ?? `#${id}`
      );
      clienteNomeMap.set(id, nome);

      const idCondom = String(c.id_condominio ?? "").trim();
      if (idCondom && idCondom !== "0") clienteIdCondominioMap.set(id, idCondom);

      const bairro = String(c.bairro ?? "").trim();
      if (bairro) clienteBairroMap.set(id, bairro);
    }

    // Mapa id_condominio -> nome
    const condominioNomeMap = new Map<string, string>();
    for (const cond of condominios) {
      const id = cond?.id != null ? String(cond.id) : "";
      if (!id) continue;
      const nome = String(cond.condominio ?? cond.nome ?? "").trim();
      if (nome) condominioNomeMap.set(id, nome);
    }

    // Mapa id_cliente -> nome condomínio (com fallback p/ bairro)
    const clienteCondominioMap = new Map<string, string>();
    for (const [idCli, idCondom] of clienteIdCondominioMap.entries()) {
      const nome = condominioNomeMap.get(idCondom);
      if (nome) clienteCondominioMap.set(idCli, nome);
    }
    for (const [idCli, bairro] of clienteBairroMap.entries()) {
      if (!clienteCondominioMap.has(idCli)) clienteCondominioMap.set(idCli, bairro);
    }

    const assuntoOsMap = new Map<string, string>();
    for (const assunto of assuntosOrdensServico) {
      const id = String(assunto.id ?? assunto.id_assunto ?? "").trim();
      const nome = String(assunto.assunto ?? assunto.descricao ?? assunto.titulo ?? "").trim();
      if (id && nome) assuntoOsMap.set(id, nome);
    }

    function getDataAbertura(a: IxcAtendimento): string | undefined {
      const rec = a as Record<string, unknown>;
      const raw =
        a.data_abertura ??
        a.criado_em ??
        (rec.data_criacao as string | undefined) ??
        (rec.data_cadastro as string | undefined);
      if (!raw) return undefined;
      const d = String(raw).substring(0, 10);
      return d === "0000-00-00" ? undefined : d;
    }

    const getAtendimentoBackofficeId = (a: IxcAtendimento) => {
      const rec = a as Record<string, unknown>;
      // Campo "Colaborador responsável" do ticket de instalação (backoffice)
      for (const raw of [
        rec.id_responsavel_tecnico,
        rec.id_funcionario_responsavel,
        rec.id_funcionario,
        rec.id_usuarios,
        rec.updated_user,
      ]) {
        const id = String(raw ?? "").trim();
        if (id && id !== "0") return id;
      }
      return "";
    };

    const normalizarTexto = (s: string) =>
      String(s)
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();

    const STATUS_VALIDOS = new Set(["novo", "pendente", "em progresso", "solucionado"]);
    // Códigos de OS / status que aparecem no XLS de instalações do IXC
    const STATUS_COD_VALIDOS = new Set([
      "osag", "osab", "osex", "osen", "osas", "osrag",
      "n", "p", "ep", "s",
      "f", "c", "t", "en", "as", "ag", "rag", "ex", "an",
    ]);

    const getAssuntoNormalizado = (a: IxcAtendimento) => {
      const rec = a as Record<string, unknown>;
      return normalizarTexto(String(rec.assunto ?? rec.titulo ?? rec.descricao_assunto ?? ""));
    };

    const getStatusNormalizado = (a: IxcAtendimento) => {
      const rec = a as Record<string, unknown>;
      const raw = String(rec.novo_status ?? rec.su_status ?? rec.status ?? "");
      const labelMap: Record<string, string> = {
        N: "Novo",
        P: "Pendente",
        EP: "Em progresso",
        S: "Solucionado",
      };
      return normalizarTexto(labelMap[raw] ?? raw);
    };

    const matchInstalacao = (a: IxcAtendimento) => {
      const rec = a as Record<string, unknown>;
      const idAssunto = String(rec.id_assunto ?? "").trim();
      const byId = idsAssuntoInstalacao.size > 0 && idAssunto !== "" && idsAssuntoInstalacao.has(idAssunto);
      const byText = getAssuntoNormalizado(a) === "instalacao";
      return byId || byText;
    };

    const getStatusCodNorm = (a: IxcAtendimento) => {
      const rec = a as Record<string, unknown>;
      return normalizarTexto(String(rec.status_os_cod ?? rec.status_os ?? rec.su_status ?? rec.status ?? ""));
    };

    const isStatusValido = (a: IxcAtendimento) =>
      STATUS_VALIDOS.has(getStatusNormalizado(a)) || STATUS_COD_VALIDOS.has(getStatusCodNorm(a));

    const vendasPeriodoNovoLista = atendimentos.filter((a) => {
      // 1) Assunto = Instalação por id_assunto OU texto exato
      if (!matchInstalacao(a)) return false;

      // 2) Status válidos (label OU código de OS)
      if (!isStatusValido(a)) return false;

      // 3) Data de abertura no período
      const dataAb = getDataAbertura(a);
      if (!dataAb) return false;
      if (dataAb < startDate || dataAb > endDate) return false;

      return true;
    });

    // === Diagnóstico: instalação no período, mas REJEITADAS pelo filtro de status ===
    const rejeitadasPorStatus = atendimentos.filter((a) => {
      if (!matchInstalacao(a)) return false;
      const dataAb = getDataAbertura(a);
      if (!dataAb || dataAb < startDate || dataAb > endDate) return false;
      return !isStatusValido(a);
    });

    // === Diagnóstico: lista de IDs presentes no card (para diff com XLS) ===

    const onlyById = atendimentos.filter((a) => {
      const rec = a as Record<string, unknown>;
      const idAssunto = String(rec.id_assunto ?? "").trim();
      const byId = idsAssuntoInstalacao.has(idAssunto);
      const byText = getAssuntoNormalizado(a) === "instalacao";
      return byId && !byText;
    }).length;

    // Mapa id_cliente -> melhor contrato (preferência: pré-contrato P, senão contrato A mais recente)
    const contratoPorCliente = new Map<string, IxcContrato>();
    const pickMaisRecente = (a: IxcContrato, b: IxcContrato) => {
      const da = String(a.data_base ?? a.data ?? a.data_cadastro_sistema ?? "");
      const db = String(b.data_base ?? b.data ?? b.data_cadastro_sistema ?? "");
      return db > da ? b : a;
    };
    for (const c of [...preContratos, ...contratosBase]) {
      const idCli = String(c.id_cliente ?? "").trim();
      if (!idCli) continue;
      const atual = contratoPorCliente.get(idCli);
      if (!atual) {
        contratoPorCliente.set(idCli, c);
      } else {
        contratoPorCliente.set(idCli, pickMaisRecente(atual, c));
      }
    }

    const vendasPeriodoNovoListaEnriquecida = vendasPeriodoNovoLista.map((a) => {
      const rec = a as Record<string, unknown>;
      const idCliente = rec.id_cliente != null ? String(rec.id_cliente) : "";
      const clienteNome =
        (rec.cliente_nome as string) ??
        (rec.cliente as string) ??
        (rec.razao as string) ??
        clienteNomeMap.get(idCliente) ??
        (idCliente ? `#${idCliente}` : "—");

      const contratoCli = idCliente ? contratoPorCliente.get(idCliente) : undefined;
      const plano = String(contratoCli?.contrato ?? "").trim() || "Sem plano";
      const idVd = String(contratoCli?.id_vd_contrato ?? "").trim();
      const valor = idVd && idVd !== "0" ? (planoValorMap.get(idVd) ?? 0) : 0;

      const idCondom = clienteIdCondominioMap.get(idCliente);
      const condominioNome = idCondom ? (condominioNomeMap.get(idCondom) ?? "") : "";
      const condominio =
        condominioNome || clienteCondominioMap.get(idCliente) || "Sem condomínio";

      return {
        ...a,
        cliente_nome: clienteNome,
        assunto: a.assunto || a.descricao_assunto || "—",
        plano_nome: plano,
        plano_valor: valor,
        condominio,
      } as IxcAtendimento;
    });

    const vendasPeriodoNovoCount = vendasPeriodoNovoListaEnriquecida.length;
    const totalAt = atendimentos.length;
    const aposAssunto = atendimentos.filter((a) => getAssuntoNormalizado(a) === "instalacao").length;
    const aposAssuntoStatus = atendimentos.filter(
      (a) => getAssuntoNormalizado(a) === "instalacao" && STATUS_VALIDOS.has(getStatusNormalizado(a))
    ).length;

    const distAssunto = new Map<string, number>();
    atendimentos.forEach((a) => {
      const v = getAssuntoNormalizado(a) || "sem_assunto";
      distAssunto.set(v, (distAssunto.get(v) ?? 0) + 1);
    });
    const topAssuntos = [...distAssunto.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);

    const distStatus = new Map<string, number>();
    atendimentos.forEach((a) => {
      const rec = a as Record<string, unknown>;
      const s = String(rec.novo_status ?? rec.su_status ?? rec.status ?? "sem_status");
      distStatus.set(s, (distStatus.get(s) ?? 0) + 1);
    });


    // Mapa de vendedores IXC (tabela /vendedor) para o ranking PAP
    const vendedorIxcMap = new Map<string, IxcVendedor>();
    for (const v of vendedoresIxc) {
      if (v && v.id) vendedorIxcMap.set(String(v.id), v);
    }

    // Filtrar por período no cliente (IXC não aceita grid_param em /cliente_contrato)
    const contratosNoPeriodo = contratosAtivos.filter((c) =>
      isDateWithinPeriod(getDataAtivacaoContrato(c), startDate, endDate)
    );


    const vendedorMap = new Map<string, string>();
    const usuarioMap = new Map<string, string>();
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
    for (const usuario of usuariosIxc) {
      if (usuario?.id == null) continue;
      const idStr = String(usuario.id);
      const nome = String(
        usuario.funcionario ?? usuario.nome ?? usuario.usuario ?? usuario.login ?? usuario.email ?? `Usuário #${idStr}`
      );
      usuarioMap.set(idStr, nome);
    }

    const vendasEfetivadas = contratosNoPeriodo
      .filter((c) => c.status === "A")
      .map((c) => {
        const idCliente = String(c.id_cliente ?? "").trim();
        const condominio = clienteCondominioMap.get(idCliente) ?? "";
        const idCondReal = clienteIdCondominioMap.get(idCliente);
        const condominioReal = idCondReal ? (condominioNomeMap.get(idCondReal) ?? "") : "";
        const cliente_nome = clienteNomeMap.get(idCliente) ?? (idCliente ? `#${idCliente}` : "—");
        const plano_nome = String(c.contrato ?? "").trim() || "Sem plano";
        const idVd = String(c.id_vd_contrato ?? "").trim();
        const planoValorLookup = idVd && idVd !== "0" ? (planoValorMap.get(idVd) ?? 0) : 0;
        const fallbackValor = parseFloat(String((c as unknown as Record<string, unknown>).valor_contrato ?? (c as unknown as Record<string, unknown>).valor_plano ?? "0"));
        const plano_valor = planoValorLookup > 0 ? planoValorLookup : (Number.isFinite(fallbackValor) ? fallbackValor : 0);
        return {
          ...c,
          condominio,
          condominio_real: condominioReal,
          cliente_nome,
          plano_nome,
          plano_valor,
        } as IxcContrato & { condominio: string; condominio_real: string; cliente_nome: string; plano_nome: string; plano_valor: number };
      });


    // Debug PAP: dados brutos

    // Vendas do dia: mesma lógica de "Vendas no período" (atendimentos de Instalação
    // com status válido), porém fixando a data de abertura no dia atual.
    const vendasDoDia = atendimentos.filter((a) => {
      if (!matchInstalacao(a)) return false;
      if (!isStatusValido(a)) return false;
      const dataAb = getDataAbertura(a);
      if (!dataAb) return false;
      return dataAb === hojeStr;
    });


    // Instalações do dia: contratos ativados hoje
    const instalacoesDoDia = contratosAtivos.filter((c) => getDataAtivacaoContrato(c) === hojeStr);
    const instalacoesDoDiaCount = instalacoesDoDia.length;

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

    const equipeBackofficePadronizada = ["Adila", "Jeniffer", "Analia", "Laressa"];
    const normalizeNome = (s: string) =>
      s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
    const resolveBackofficeCanonico = (nomeRaw: string): string => {
      const n = normalizeNome(nomeRaw);
      if (!n) return "";
      for (const canon of equipeBackofficePadronizada) {
        const cn = normalizeNome(canon);
        if (n.includes(cn) || cn.includes(n)) return canon;
      }
      if (n.includes("jennifer")) return "Jeniffer";
      return "";
    };

    const getNomePap = (id: string) =>
      String(
        vendedorIxcMap.get(id)?.nome ??
        vendedorIxcMap.get(id)?.vendedor ??
        vendedorMap.get(id) ??
        `#${id}`
      );
    const PAP_NOMES = ["ordilei", "douglas", "shirle", "shirley", "jenifer", "jeniffer", "jennifer", "kelly", "jean", "mauricio"];
    const isPapName = (nome: string) => {
      const n = normalizeNome(nome);
      if (!n) return false;
      return PAP_NOMES.some((pn) => n.includes(pn));
    };
    const getNomeBackoffice = (id: string) =>
      String(vendedorMap.get(id) ?? usuarioMap.get(id) ?? `#${id}`);
    const getNomeBackofficeAtendimento = (a: IxcAtendimento) => {
      const rec = a as Record<string, unknown>;
      for (const raw of [
        rec.funcionario_responsavel,
        rec.colaborador_responsavel,
        rec.nome_funcionario_responsavel,
        rec.nome_colaborador_responsavel,
        rec.usuario_responsavel,
        rec.responsavel,
        rec.nome_responsavel,
      ]) {
        const nome = String(raw ?? "").trim();
        if (nome && nome !== "0") return nome;
      }

      const id = getAtendimentoBackofficeId(a);
      if (!id) return "";

      const nomePorMapa = getNomeBackoffice(id);
      return nomePorMapa.startsWith("#") ? "" : nomePorMapa;
    };

    // A mesma venda pode ter um PAP (quem fecha na rua) e um backoffice
    // (quem finaliza com o cliente). Por isso ambos rankings usam a MESMA base
    // de vendas do período, mas cada um lê um campo diferente do contrato.
    const rankingMap = new Map<string, IxcContrato>();
    for (const c of preContratos) {
      if (c.status !== "P") continue;
      if (!isDateWithinPeriod(getDataBaseContrato(c), rankingStartDate, rankingEndDate)) continue;
      const chave = getChaveContrato(c);
      if (chave) rankingMap.set(chave, c);
    }
    for (const c of contratosAtivos) {
      if (c.status !== "A") continue;
      if (!isDateWithinPeriod(getDataAtivacaoContrato(c), rankingStartDate, rankingEndDate)) continue;
      const chave = getChaveContrato(c);
      if (chave && !rankingMap.has(chave)) rankingMap.set(chave, c);
    }
    const vendasRankingPeriodo = Array.from(rankingMap.values());

    // Backoffice: segue o período independente do ranking, não o período dos cards.
    const vendasBackofficeRankingPeriodo = atendimentos.filter((a) => {
      if (!matchInstalacao(a)) return false;
      if (!isStatusValido(a)) return false;
      const dataAb = getDataAbertura(a);
      return Boolean(dataAb && dataAb >= rankingStartDate && dataAb <= rankingEndDate);
    });

    // Janela "ativos nos últimos 10 dias" — quem não tiver venda nesse intervalo
    // é removido do ranking, independente do período selecionado.
    const dezDiasAtras = (() => {
      const d = new Date();
      d.setDate(d.getDate() - 10);
      return d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    })();
    const hojeRefStr = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

    // Backoffices ativos nos últimos 10 dias
    const backofficesAtivos10d = new Set<string>();
    for (const a of atendimentos) {
      if (!matchInstalacao(a)) continue;
      if (!isStatusValido(a)) continue;
      const d = getDataAbertura(a);
      if (!d || d < dezDiasAtras || d > hojeRefStr) continue;
      const idRaw = getAtendimentoBackofficeId(a);
      const nome = getNomeBackofficeAtendimento(a);
      const canon = resolveBackofficeCanonico(nome) || (idRaw ? resolveBackofficeCanonico(getNomeBackoffice(idRaw)) : "");
      if (canon) backofficesAtivos10d.add(canon);
    }

    // Agrupa pelo usuário que finalizou o atendimento. IDs fora do time de
    // backoffice são consolidados em "Sem responsável definido".
    const rankingBackofficeVendasPeriodo = (() => {
      const mapa = new Map<string, number>();
      // Inicializa apenas a equipe ativa nos últimos 10 dias com 0 para garantir
      // que apareça mesmo sem vendas no período selecionado.
      for (const nome of equipeBackofficePadronizada) {
        if (backofficesAtivos10d.has(nome)) mapa.set(nome, 0);
      }

      for (const a of vendasBackofficeRankingPeriodo) {
        const idRaw = getAtendimentoBackofficeId(a);
        const nome = getNomeBackofficeAtendimento(a);
        const id = resolveBackofficeCanonico(nome) || (idRaw ? resolveBackofficeCanonico(getNomeBackoffice(idRaw)) : "") || "__sem__";
        mapa.set(id, (mapa.get(id) ?? 0) + 1);
      }
      return Array.from(mapa.entries())
        .map(([id, count]) => ({
          sellerId: id,
          sellerName:
            id === "__sem__"
              ? "Sem responsável definido"
              : id.startsWith("id:")
                ? getNomeBackoffice(id.replace("id:", ""))
                : id,
          totalSales: count,
        }))
        .filter((r) => !(r.sellerId === "__sem__" && r.totalSales === 0))
        .filter((r) => r.sellerId === "__sem__" || backofficesAtivos10d.has(r.sellerId))
        .sort((a, b) => {
          if (b.totalSales !== a.totalSales) return b.totalSales - a.totalSales;
          return a.sellerName.localeCompare(b.sellerName);
        });
    })();

    // PAPs ativos nos últimos 10 dias
    const papsAtivos10d = new Set<string>();
    for (const c of contratosAtivos) {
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
      const id = c.id_vendedor_ativ ? String(c.id_vendedor_ativ) : "";
      if (!id || id === "0" || id === "1") continue;
      if (!isPapName(getNomePap(id))) continue;
      papsAtivos10d.add(id);
    }

    // PAP: vendedor de rua = campo "Vendedor ativação" (id_vendedor_ativ).
    // Ignora vendedor padrão (id 1) e nomes fora da equipe PAP.
    // Inicializa toda equipe PAP com 0 para que apareçam mesmo sem vendas.
    const rankingVendedoresPap = (() => {
      const contagem = new Map<string, number>();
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
        .map(([id, total]) => ({
          sellerId: id,
          sellerName: getNomePap(id),
          totalSales: total,
        }))
        .filter((r) => papsAtivos10d.has(r.sellerId))
        .sort((a, b) => {
          if (b.totalSales !== a.totalSales) return b.totalSales - a.totalSales;
          return a.sellerName.localeCompare(b.sellerName);
        });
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

    // ============================================================
    // INSTALADAS + AGUARDANDO
    // Regra: instalações executadas no período selecionado + OS de ativação
    // agendadas de hoje até o fim do mês atual.
    // ============================================================
    const anoMesAtual = hojeStr.substring(0, 7);

    const contratosInstaladosNoPeriodo = contratosAtivos.filter((c) => {
      const dataAtivacao = String(c.data_ativacao ?? "").substring(0, 10);
      if (!dataAtivacao || dataAtivacao === "0000-00-00") return false;
      return dataAtivacao >= startDate && dataAtivacao <= endDate;
    });

    // FONTE 2 — Aguardando: OS de ativação de serviço com data_agenda no
    // período selecionado, obrigatoriamente dentro do mês de referência.
    const getDataAgendamentoOs = (os: Record<string, unknown>): string | undefined => {
      const raw = os.data_agenda ?? os.data_reservada ?? os.data_agendamento ?? os.data_abertura;
      if (!raw) return undefined;
      const s = String(raw);
      const match = s.match(/^(\d{4}-\d{2}-\d{2})/);
      const d = match ? match[1] : s.replace("T", " ").substring(0, 10).trim();
      return !d || d === "0000-00-00" ? undefined : d;
    };

    const isOsAtivacaoServico = (os: Record<string, unknown>) => {
      const idAssunto = String(os.id_assunto ?? "").trim();
      const assunto = normalizarTexto(
        String(assuntoOsMap.get(idAssunto) ?? os.assunto ?? os.assunto_os ?? os.descricao_assunto ?? os.titulo ?? os.mensagem ?? ""),
      );
      return /ativacao\s+de\s+servico|instalacao/.test(assunto);
    };

    const getChaveInstalacaoDia = (item: Record<string, unknown>) => {
      const idContrato = String(item.id_contrato ?? item.id_cliente_contrato ?? "").trim();
      if (idContrato && idContrato !== "0") return `contrato:${idContrato}`;
      const idCliente = String(item.id_cliente ?? item.cliente_id ?? "").trim();
      if (idCliente && idCliente !== "0") return `cliente:${idCliente}`;
      return `registro:${String(item.id ?? item.id_os ?? crypto.randomUUID()).trim()}`;
    };

    const ordensAguardandoNoPeriodo = ordensAgendamentoPeriodo.filter((os) => {
      if (!isOsAtivacaoServico(os)) return false;
      const dAg = getDataAgendamentoOs(os);
      return Boolean(dAg && dAg.substring(0, 7) === anoMesAtual && dAg >= hojeStr && dAg <= ultimoDiaMesStr);
    });

    const getValorPlanoContrato = (c: IxcContrato): number => {
      const idVd = String(c.id_vd_contrato ?? "").trim();
      if (idVd && idVd !== "0") {
        const v = planoValorMap.get(idVd);
        if (v && v > 0) return v;
      }
      const rec = c as unknown as Record<string, unknown>;
      const fallback = parseFloat(String(rec.valor_contrato ?? rec.valor_plano ?? "0"));
      return Number.isFinite(fallback) ? fallback : 0;
    };

    const instaladasAguardandoLista: IxcAtendimento[] = [
      ...contratosInstaladosNoPeriodo.map((c) => {
        const idCliente = c.id_cliente != null ? String(c.id_cliente) : "";
        const clienteNome = clienteNomeMap.get(idCliente) ?? (idCliente ? `#${idCliente}` : "—");
        const dataAtivacao = String(c.data_ativacao ?? "").substring(0, 10);
        const plano = String(c.contrato ?? "").trim() || "Sem plano";
        const condominio = clienteCondominioMap.get(idCliente) ?? "Não informado";
        const idCondReal = clienteIdCondominioMap.get(idCliente);
        const condominioReal = idCondReal ? (condominioNomeMap.get(idCondReal) ?? "") : "";
        const valorPlano = getValorPlanoContrato(c);
        return {
          id: c.id,
          id_contrato: c.id_contrato,
          id_cliente: idCliente,
          assunto: "Instalação (instalada)",
          novo_status: "Instalada",
          cliente_nome: clienteNome,
          data_reservada: dataAtivacao,
          criado_em: dataAtivacao,
          plano,
          condominio,
          condominio_real: condominioReal,
          valor_plano: valorPlano,
        } as unknown as IxcAtendimento;
      }),
      ...ordensAguardandoNoPeriodo.map((os) => {
        const idCliente = String(os.id_cliente ?? os.cliente_id ?? "").trim();
        const clienteNome = clienteNomeMap.get(idCliente) ?? (idCliente ? `#${idCliente}` : "—");
        const dAg = getDataAgendamentoOs(os) ?? "";
        const contratoCli = idCliente ? contratoPorCliente.get(idCliente) : undefined;
        const plano = String(os.contrato ?? contratoCli?.contrato ?? "").trim() || "Sem plano";
        const condominio = clienteCondominioMap.get(idCliente) ?? "Não informado";
        const idCondRealPc = clienteIdCondominioMap.get(idCliente);
        const condominioRealPc = idCondRealPc ? (condominioNomeMap.get(idCondRealPc) ?? "") : "";
        const valorPlano = contratoCli ? getValorPlanoContrato(contratoCli) : 0;
        return {
          id: os.id ?? os.id_os ?? getChaveInstalacaoDia(os),
          id_contrato: os.id_contrato ?? os.id_cliente_contrato,
          id_cliente: idCliente,
          assunto: "Instalação (aguardando)",
          novo_status: "Aguardando",
          os_status_original: os.status,
          os_status_os_original: os.status_os,
          os_status_cod_original: os.status_os_cod,
          os_situacao_original: os.situacao,
          os_novo_status_original: os.novo_status,
          cliente_nome: clienteNome,
          data_reservada: dAg,
          criado_em: dAg,
          plano,
          condominio,
          condominio_real: condominioRealPc,
          valor_plano: valorPlano,
        } as unknown as IxcAtendimento;
      }),
    ];

    const instaladasAguardandoCount = instaladasAguardandoLista.length;
    const instaladasAguardandoTotalValor = instaladasAguardandoLista.reduce(
      (sum, item) => sum + (Number((item as Record<string, unknown>).valor_plano) || 0),
      0
    );
    const itensComValor = instaladasAguardandoLista.filter(
      (item) => (Number((item as Record<string, unknown>).valor_plano) || 0) > 0
    ).length;
    const instaladasAguardandoTicketMedio =
      itensComValor > 0 ? instaladasAguardandoTotalValor / itensComValor : 0;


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
    const ordensInstalacaoAgendadasHoje = ordensAgendamentoHoje.filter((os) => {
      return isOsAtivacaoServico(os);
    });
    const chavesAgendadasHoje = new Set(ordensInstalacaoAgendadasHoje.map(getChaveInstalacaoDia));
    const instalacoesExecutadasForaDaAgenda = instalacoesDoDia.filter(
      (c) => !chavesAgendadasHoje.has(getChaveInstalacaoDia(c as unknown as Record<string, unknown>)),
    ).length;
    const agendamentosDoDiaCount = ordensInstalacaoAgendadasHoje.length + instalacoesExecutadasForaDaAgenda;

    // % da meta agora usa "Instaladas + Aguardando no período" (data_reservada no mês atual).
    const instalacoesPeriodoCount = totalVendas;
    const metaGlobal = goals.find((g) => g.seller_id === null);
    const metaMes = metaGlobal?.goal_value ?? 0;
    const percentualMeta = metaMes > 0 ? (instaladasAguardandoCount / metaMes) * 100 : 0;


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
      agendamentosDoDiaCount,
      instalacoesDoDia,
      vendasNoPeriodoCount,
      vendasCombinadasPeriodo,
      totalVendasMesAtual,
      vendasPeriodoNovoCount,
      // Alias semântico usado no card de meta e no PDF: contratos ativados no período selecionado.
      instalacoesNoPeriodoCount: totalVendas,
      vendasPeriodoNovoLista: vendasPeriodoNovoListaEnriquecida,
      // Novo card: Instaladas + Aguardando no período (data_reservada no mês atual)
      instaladasAguardandoCount,
      instaladasAguardandoLista,
      instaladasAguardandoTotalValor,
      instaladasAguardandoTicketMedio,
      anoMesReferenciaInstaladas: anoMesAtual,
    };
  }, [contratosQuery.data, preContratosQuery.data, funcionariosQuery.data, vendedoresQuery.data, usuariosQuery.data, salesGoalsQuery.data, atendimentosQuery.data, assuntosQuery.data, ordensAgendamentoHojeQuery.data, ordensAgendamentoPeriodoQuery.data, assuntosOrdensServicoQuery.data, clientesQuery.data, condominiosQuery.data, planosVendaQuery.data, currentUserId, role, startDate, endDate, rankingStartDate, rankingEndDate, hojeStr]);

  return {
    data,
    loading: contratosQuery.isLoading || preContratosQuery.isLoading || funcionariosQuery.isLoading || vendedoresQuery.isLoading || usuariosQuery.isLoading || salesGoalsQuery.isLoading || atendimentosQuery.isLoading || ordensAgendamentoHojeQuery.isLoading || ordensAgendamentoPeriodoQuery.isLoading || assuntosOrdensServicoQuery.isLoading || clientesQuery.isLoading || condominiosQuery.isLoading || planosVendaQuery.isLoading,
    error: contratosQuery.error || preContratosQuery.error || funcionariosQuery.error || vendedoresQuery.error || usuariosQuery.error || salesGoalsQuery.error || atendimentosQuery.error || ordensAgendamentoHojeQuery.error || ordensAgendamentoPeriodoQuery.error || assuntosOrdensServicoQuery.error || clientesQuery.error || condominiosQuery.error || planosVendaQuery.error,
  };
}
