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
  const hojeStr = new Date().toISOString().split("T")[0];
  const endDate = endDateProp < hojeStr ? endDateProp : hojeStr;
  console.log("[Comercial] Período usado na query → startDate:", startDate, "| endDate (prop):", endDateProp, "| endDate (efetivo):", endDate, "| hoje:", hojeStr);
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
    queryKey: ["ixc_atendimentos_su_ticket", startDate, endDate],
    queryFn: async () => {
      try {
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
            console.log("[su_ticket] total informado pela API:", data?.total ?? (data as { qnt_total?: string | number })?.qnt_total);
            console.log("[su_ticket] registros recebidos:", registros.length);
            if (registros[0]) {
              console.log("[su_ticket] Campos:", Object.keys(registros[0]));
              console.log("[su_ticket] Primeiro registro:", JSON.stringify(registros[0], null, 2));
            }
            console.log("[su_ticket] Total real na API:", totalApi);
          }

          if (registros.length === 0) break;

          todosList.push(...registros);
          console.log(`[su_ticket] Página ${pagina}: +${registros.length} → total acumulado: ${todosList.length}`);

          const datasPagina = registros
            .map((item) => String((item as Record<string, unknown>).criado_em ?? (item as Record<string, unknown>).data_abertura ?? (item as Record<string, unknown>).data_criacao ?? (item as Record<string, unknown>).data_cadastro ?? "").substring(0, 10))
            .filter((d) => d && d !== "0000-00-00")
            .sort();

          const menorDataPagina = datasPagina[0];
          const maiorDataPagina = datasPagina[datasPagina.length - 1];
          if (menorDataPagina && maiorDataPagina && maiorDataPagina < startDate) {
            console.log(`[su_ticket] Parando na página ${pagina} porque os registros já estão anteriores ao período (${menorDataPagina} → ${maiorDataPagina}).`);
            break;
          }

          if (todosList.length >= totalApi || registros.length < rp) break;
          pagina += 1;
        }

        console.log("[su_ticket] Total final recebido:", todosList.length);
        return todosList;
      } catch (err) {
        console.error("[su_ticket] Erro:", err);
        return [];
      }
    },
    staleTime: 30 * 1000,
    refetchInterval: 60 * 1000,
    refetchOnWindowFocus: true,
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

        console.log("[su_ticket_assunto] Total:", lista.length);
        console.log("[su_ticket_assunto] Assuntos instalação:", assuntosInstalacao);
        console.log("[su_ticket_assunto] IDs instalação:", [...idsInstalacao]);

        return idsInstalacao;
      } catch (err) {
        console.error("[su_ticket_assunto] Erro:", err);
        return new Set<string>();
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
          console.log(`[Comercial Clientes] página ${pagina}: +${registros.length} (acumulado ${acumulado.length}/${total})`);
          if (registros.length < PAGE_SIZE) break;
          pagina += 1;
        }

        console.log("[Comercial Clientes] TOTAL carregado:", acumulado.length);
        if (acumulado[0]) console.log("[Comercial Clientes] exemplo keys:", Object.keys(acumulado[0]));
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
        console.log("[Comercial PlanosVenda] recebidos:", registros?.length);
        if (registros?.[0]) console.log("[Comercial PlanosVenda] exemplo:", JSON.stringify(registros[0]));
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
        console.log("[Comercial Condomínios] recebidos:", registros?.length);
        if (registros?.[0]) console.log("[Comercial Condomínios] exemplo:", JSON.stringify(registros[0]));
        return registros ?? [];
      } catch (err) {
        console.error("[Comercial] Erro ao buscar condomínios:", err);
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
    const idsAssuntoInstalacao = (assuntosQuery.data ?? new Set<string>()) as Set<string>;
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
    console.log("[Comercial PlanosVenda] map size:", planoValorMap.size);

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
    console.log("[Comercial Clientes] map size:", clienteNomeMap.size, "| com id_condominio:", clienteIdCondominioMap.size);

    // Mapa id_condominio -> nome
    const condominioNomeMap = new Map<string, string>();
    for (const cond of condominios) {
      const id = cond?.id != null ? String(cond.id) : "";
      if (!id) continue;
      const nome = String(cond.condominio ?? cond.nome ?? "").trim();
      if (nome) condominioNomeMap.set(id, nome);
    }
    console.log("[Comercial Condomínios] map size:", condominioNomeMap.size);

    // Mapa id_cliente -> nome condomínio (com fallback p/ bairro)
    const clienteCondominioMap = new Map<string, string>();
    for (const [idCli, idCondom] of clienteIdCondominioMap.entries()) {
      const nome = condominioNomeMap.get(idCondom);
      if (nome) clienteCondominioMap.set(idCli, nome);
    }
    for (const [idCli, bairro] of clienteBairroMap.entries()) {
      if (!clienteCondominioMap.has(idCli)) clienteCondominioMap.set(idCli, bairro);
    }
    console.log("[Comercial] cliente->condomínio map size:", clienteCondominioMap.size);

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
    console.log("[Diff Instalações] Rejeitadas pelo status (instalação no período):", rejeitadasPorStatus.length);
    console.log(
      "[Diff Instalações] Detalhes rejeitadas:",
      rejeitadasPorStatus.slice(0, 20).map((a) => {
        const rec = a as Record<string, unknown>;
        return {
          id: a.id,
          assunto: a.assunto,
          id_assunto: rec.id_assunto,
          novo_status: rec.novo_status,
          su_status: rec.su_status,
          status: rec.status,
          status_os: rec.status_os,
          status_os_cod: rec.status_os_cod,
          data_abertura: rec.data_abertura ?? rec.criado_em,
        };
      })
    );

    // === Diagnóstico: lista de IDs presentes no card (para diff com XLS) ===
    console.log(
      "[VendasPeriodoNovo] IDs no card:",
      vendasPeriodoNovoLista.map((a) => String(a.id)).sort((x, y) => Number(x) - Number(y))
    );

    const onlyById = atendimentos.filter((a) => {
      const rec = a as Record<string, unknown>;
      const idAssunto = String(rec.id_assunto ?? "").trim();
      const byId = idsAssuntoInstalacao.has(idAssunto);
      const byText = getAssuntoNormalizado(a) === "instalacao";
      return byId && !byText;
    }).length;
    console.log("[VendasPeriodoNovo] IDs assuntos instalação:", [...idsAssuntoInstalacao]);
    console.log("[VendasPeriodoNovo] Atendimentos de instalação só por id_assunto (não texto):", onlyById);

    const vendasPeriodoNovoListaEnriquecida = vendasPeriodoNovoLista.map((a) => {
      const rec = a as Record<string, unknown>;
      const idCliente = rec.id_cliente != null ? String(rec.id_cliente) : "";
      const clienteNome =
        (rec.cliente_nome as string) ??
        (rec.cliente as string) ??
        (rec.razao as string) ??
        clienteNomeMap.get(idCliente) ??
        (idCliente ? `#${idCliente}` : "—");

      return {
        ...a,
        cliente_nome: clienteNome,
        assunto: a.assunto || a.descricao_assunto || "—",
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

    console.log("[VendasPeriodoNovo] Total bruto:", totalAt);
    console.log("[VendasPeriodoNovo] Após filtro assunto = 'instalacao':", aposAssunto);
    console.log("[VendasPeriodoNovo] Após filtro assunto + status:", aposAssuntoStatus);
    console.log("[VendasPeriodoNovo] Final (+ período):", vendasPeriodoNovoCount);
    console.log("[VendasPeriodoNovo] Top assuntos:", topAssuntos);
    console.log("[VendasPeriodoNovo] Distribuição status:", Object.fromEntries(distStatus));
    console.log(
      "[VendasPeriodoNovo] Amostra:",
      vendasPeriodoNovoListaEnriquecida.slice(0, 5).map((a) => ({
        id: a.id,
        assunto: a.assunto,
        descricao_assunto: a.descricao_assunto,
        novo_status: a.novo_status,
        status: a.status,
        criado_em: a.criado_em,
        data_abertura: a.data_abertura,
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

    // Vendas do dia: mesma lógica de "Vendas no período" (atendimentos de Instalação
    // com status válido), porém fixando a data de abertura no dia atual.
    const vendasDoDia = atendimentos.filter((a) => {
      if (!matchInstalacao(a)) return false;
      if (!isStatusValido(a)) return false;
      const dataAb = getDataAbertura(a);
      if (!dataAb) return false;
      return dataAb === hojeStr;
    });

    console.log("[Comercial] vendasDoDia (instalações abertas hoje):", vendasDoDia.length);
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

    // ============================================================
    // INSTALADAS + AGUARDANDO NO PERÍODO (MÊS ATUAL)
    // Soma duas fontes (regra de negócio):
    //  FONTE 1 — INSTALADAS: contratos com data_ativacao no mês atual
    //            (mesma base do card "INSTALAÇÕES NO PERÍODO")
    //  FONTE 2 — AGUARDANDO: pré-contratos (status_contrato = "Pré-contrato"
    //            ou registros sem data_ativacao) com data_base no mês atual
    //  Dedup: se o cliente já está em INSTALADAS, remove de AGUARDANDO.
    //  Atendimentos /su_ticket NÃO entram mais neste card.
    // ============================================================
    const hojeRefMeta = new Date();
    const anoMesAtual = `${hojeRefMeta.getFullYear()}-${String(hojeRefMeta.getMonth() + 1).padStart(2, "0")}`;

    // FONTE 1 — Instaladas (contratos ativados no mês atual)
    const contratosInstaladosMesAtual = contratosAtivos.filter((c) => {
      const dataAtivacao = String(c.data_ativacao ?? "").substring(0, 10);
      if (!dataAtivacao || dataAtivacao === "0000-00-00") return false;
      return dataAtivacao.substring(0, 7) === anoMesAtual;
    });

    // FONTE 2 — Aguardando (pré-contratos agendados no mês atual)
    // Usa data_base do pré-contrato (mesmo campo das "Vendas do dia/período")
    const getDataAgendamentoPreContrato = (pc: IxcContrato): string | undefined => {
      const rec = pc as unknown as Record<string, unknown>;
      const raw =
        (rec.data_base as string | undefined) ??
        (rec.data as string | undefined) ??
        (rec.data_cadastro_sistema as string | undefined);
      if (!raw) return undefined;
      // Normaliza: extrai YYYY-MM-DD ignorando hora e timezone
      const s = String(raw);
      const match = s.match(/^(\d{4}-\d{2}-\d{2})/);
      const d = match ? match[1] : s.replace("T", " ").substring(0, 10).trim();
      return !d || d === "0000-00-00" ? undefined : d;
    };

    // Considera "pré-contrato" qualquer registro que ainda não foi ativado
    // (sem data_ativacao válida). Cobre os campos textuais e o critério prático.
    const isPreContratoAguardando = (pc: IxcContrato): boolean => {
      const rec = pc as unknown as Record<string, unknown>;
      const statusContrato = String(rec.status_contrato ?? "").toLowerCase();
      if (statusContrato.includes("pré-contrato") || statusContrato.includes("pre-contrato") || statusContrato.includes("pre_contrato")) {
        return true;
      }
      // Fallback: sem data de ativação válida → ainda aguardando
      const dAtiv = String(pc.data_ativacao ?? "").substring(0, 10);
      return !dAtiv || dAtiv === "0000-00-00";
    };

    const preContratosMesAtual = preContratos.filter((pc) => {
      if (!isPreContratoAguardando(pc)) return false;
      const dAg = getDataAgendamentoPreContrato(pc);
      return Boolean(dAg && dAg.substring(0, 7) === anoMesAtual);
    });

    // Dedup apenas por contrato/negócio exato.
    // Não remover por cliente, pois os relatórios do IXC mostram negócios válidos
    // do mesmo cliente em fontes diferentes no mesmo mês.
    const preContratosMesAtualDedup = (() => {
      const vistos = new Set<string>();
      return preContratosMesAtual.filter((pc) => {
        const chave = getChaveContrato(pc);
        if (!chave) return true;
        if (vistos.has(chave)) return false;
        vistos.add(chave);
        return true;
      });
    })();

    const idsClientesInstalados = new Set<string>(
      contratosInstaladosMesAtual
        .map((c) => (c.id_cliente != null ? String(c.id_cliente) : ""))
        .filter((x) => x !== "")
    );

    const preContratosMesmoClienteInstalado = preContratosMesAtualDedup
      .filter((pc) => {
        const idCli = pc.id_cliente != null ? String(pc.id_cliente) : "";
        return idCli !== "" && idsClientesInstalados.has(idCli);
      })
      .map((pc) => ({
        id: pc.id,
        id_contrato: pc.id_contrato,
        id_cliente: pc.id_cliente,
        data_base: getDataAgendamentoPreContrato(pc),
      }));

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
      ...contratosInstaladosMesAtual.map((c) => {
        const idCliente = c.id_cliente != null ? String(c.id_cliente) : "";
        const clienteNome = clienteNomeMap.get(idCliente) ?? (idCliente ? `#${idCliente}` : "—");
        const dataAtivacao = String(c.data_ativacao ?? "").substring(0, 10);
        const plano = String(c.contrato ?? "").trim() || "Sem plano";
        const condominio = clienteCondominioMap.get(idCliente) ?? "Não informado";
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
          valor_plano: valorPlano,
        } as unknown as IxcAtendimento;
      }),
      ...preContratosMesAtualDedup.map((pc) => {
        const idCliente = pc.id_cliente != null ? String(pc.id_cliente) : "";
        const clienteNome = clienteNomeMap.get(idCliente) ?? (idCliente ? `#${idCliente}` : "—");
        const dAg = getDataAgendamentoPreContrato(pc) ?? "";
        const plano = String(pc.contrato ?? "").trim() || "Sem plano";
        const condominio = clienteCondominioMap.get(idCliente) ?? "Não informado";
        const valorPlano = getValorPlanoContrato(pc);
        return {
          id: pc.id,
          id_contrato: pc.id_contrato,
          id_cliente: idCliente,
          assunto: "Instalação (aguardando)",
          novo_status: "Aguardando",
          cliente_nome: clienteNome,
          data_reservada: dAg,
          criado_em: dAg,
          plano,
          condominio,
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
    console.log("[InstAg VALOR] total R$:", instaladasAguardandoTotalValor, "| ticket médio R$:", instaladasAguardandoTicketMedio, "| itens com valor:", itensComValor, "/", instaladasAguardandoCount);

    console.log("[InstAg DEBUG] Mês atual:", anoMesAtual);
    console.log("[InstAg DEBUG] Instaladas (contratos) no mês:", contratosInstaladosMesAtual.length);
    console.log("[InstAg DEBUG] Pré-contratos brutos no mês:", preContratosMesAtual.length);
    console.log("[InstAg DEBUG] Pré-contratos após dedup:", preContratosMesAtualDedup.length);
    console.log("[InstAg DEBUG] Mesmo cliente em instalada + aguardando (mantidos):", preContratosMesmoClienteInstalado);
    console.log("[InstAg FINAL] lista.length:", instaladasAguardandoLista.length);
    console.log("[InstAg FINAL] count usado no card:", instaladasAguardandoCount);
    console.log(
      "[InstAg DEBUG] Distribuição pré-contratos por data_base (mês):",
      (() => {
        const dist = new Map<string, number>();
        preContratos.forEach((pc) => {
          const d = (getDataAgendamentoPreContrato(pc) ?? "sem_data").substring(0, 7);
          dist.set(d, (dist.get(d) ?? 0) + 1);
        });
        return Object.fromEntries(dist);
      })()
    );
    console.log(
      "[InstAg DEBUG] Pré-contratos COM data mas FORA do mês atual:",
      preContratos
        .filter((pc) => {
          if (!isPreContratoAguardando(pc)) return false;
          const dAg = getDataAgendamentoPreContrato(pc);
          return Boolean(dAg && dAg.substring(0, 7) !== anoMesAtual);
        })
        .map((pc) => {
          const rec = pc as unknown as Record<string, unknown>;
          return {
            id: pc.id,
            id_cliente: pc.id_cliente,
            data_base: rec.data_base,
            data: rec.data,
            data_cadastro_sistema: rec.data_cadastro_sistema,
            status_contrato: rec.status_contrato,
          };
        })
    );
    console.log(
      "[InstAg DEBUG] Pré-contratos SEM data reconhecida:",
      preContratos
        .filter((pc) => isPreContratoAguardando(pc) && !getDataAgendamentoPreContrato(pc))
        .slice(0, 20)
        .map((pc) => {
          const rec = pc as unknown as Record<string, unknown>;
          return {
            id: pc.id,
            id_cliente: pc.id_cliente,
            data_base: rec.data_base,
            data: rec.data,
            data_cadastro_sistema: rec.data_cadastro_sistema,
          };
        })
    );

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

    // % da meta agora usa "Instaladas + Aguardando no período" (data_reservada no mês atual).
    const instalacoesPeriodoCount = totalVendas;
    const metaGlobal = goals.find((g) => g.seller_id === null);
    const metaMes = metaGlobal?.goal_value ?? 0;
    const percentualMeta = metaMes > 0 ? Math.min(100, (instaladasAguardandoCount / metaMes) * 100) : 0;

    console.log(
      "[Comercial Meta] Período selecionado:",
      startDate,
      "a",
      endDate,
      "| instalações período:",
      instalacoesPeriodoCount,
      "| meta:",
      metaMes,
    );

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
  }, [contratosQuery.data, preContratosQuery.data, funcionariosQuery.data, vendedoresQuery.data, salesGoalsQuery.data, atendimentosQuery.data, clientesQuery.data, condominiosQuery.data, planosVendaQuery.data, currentUserId, role, startDate, endDate, rankingStartDate, rankingEndDate]);

  return {
    data,
    loading: contratosQuery.isLoading || preContratosQuery.isLoading || funcionariosQuery.isLoading || vendedoresQuery.isLoading || salesGoalsQuery.isLoading || atendimentosQuery.isLoading || clientesQuery.isLoading || condominiosQuery.isLoading || planosVendaQuery.isLoading,
    error: contratosQuery.error || preContratosQuery.error || funcionariosQuery.error || vendedoresQuery.error || salesGoalsQuery.error || atendimentosQuery.error || clientesQuery.error || condominiosQuery.error || planosVendaQuery.error,
  };
}
