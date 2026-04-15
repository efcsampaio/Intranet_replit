import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import devlem1 from "@/services/devlem1";
import { useSalesGoals } from "./useSalesGoals";

export interface IxcContrato {
  id: string;
  id_cliente: string;
  id_vendedor: string | null;
  id_vendedor_ativ: string | null;
  id_responsavel: string | null;
  status: string | null;
  data: string | null;
  data_ativacao: string | null;
  data_cadastro_sistema: string | null;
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
  vendedor: string;
  status?: string;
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

export function useComercialDashboard({ startDate, endDate, rankingStartDate, rankingEndDate, currentUserId, role }: ComercialDashboardFilters) {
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

  const parsedEnd = new Date(endDate);
  const year = parsedEnd.getFullYear();
  const month = parsedEnd.getMonth() + 1;
  const salesGoalsQuery = useSalesGoals(year, month);

  const data = useMemo(() => {
    const contratos = (contratosQuery.data ?? []) as unknown as IxcContrato[];
    const funcionarios = (funcionariosQuery.data ?? []) as unknown as IxcFuncionario[];
    const vendedoresIxc = (vendedoresQuery.data ?? []) as unknown as IxcVendedor[];
    const goals = salesGoalsQuery.data ?? [];

    // Mapa de vendedores IXC (tabela /vendedor) para o ranking PAP
    const vendedorIxcMap = new Map<string, IxcVendedor>();
    for (const v of vendedoresIxc) {
      if (v && v.id) vendedorIxcMap.set(String(v.id), v);
    }
    console.log("[Comercial] vendedorIxcMap (tabela Vendedor) tamanho:", vendedorIxcMap.size, "| amostra:", Array.from(vendedorIxcMap.entries()).slice(0, 5).map(([k, v]) => ({ id: k, vendedor: v.vendedor })));

    // Filtrar por período no cliente (IXC não aceita grid_param em /cliente_contrato)
    const contratosNoPeriodo = contratos.filter((c) => {
      if (!c.data_ativacao) return false;
      const dataAtivacao = c.data_ativacao.substring(0, 10);
      return dataAtivacao >= startDate && dataAtivacao <= endDate;
    });

    console.log("[Comercial] contratos no período:", contratosNoPeriodo.length, "de", contratos.length);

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
    for (const c of contratos.slice(0, 50)) {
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

    // Vendas do dia: pré-contratos (status P) no período selecionado
    const preContratos = (preContratosQuery.data ?? []) as unknown as IxcContrato[];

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
    const instalacoesDoDia = contratos.filter((c) => {
      const dataAtiv = c.data_ativacao?.substring(0, 10);
      if (!dataAtiv) return false;
      return dataAtiv === hojeStr;
    });
    const instalacoesDoDiaCount = instalacoesDoDia.length;
    console.log("[Comercial] instalacoesDoDia:", instalacoesDoDiaCount);

    // Vendas no período: pré-contratos dentro de startDate/endDate
    const vendasNoPeriodo = preContratos.filter((c) => {
      if (c.status !== "P") return false;
      const dataCad = c.data_cadastro_sistema?.substring(0, 10);
      if (!dataCad) return false;
      return dataCad >= startDate && dataCad <= endDate;
    });
    const vendasNoPeriodoCount = vendasNoPeriodo.length;
    console.log("[Comercial] vendasNoPeriodo:", vendasNoPeriodoCount, "de", startDate, "a", endDate);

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

    // Ranking Vendedores PAP: por id_vendedor_ativ, excluindo ID 1 (vendedor padrão / canais digitais)
    const rankingVendedoresPap = (() => {
      const contagem = new Map<string, number>();
      for (const c of vendasRankingPeriodo) {
        const raw = c.id_vendedor_ativ;
        const id = raw ? String(raw) : "";
        if (!id || id === "0" || id === "1") continue;
        contagem.set(id, (contagem.get(id) ?? 0) + 1);
      }

      // Debug: IDs do ranking PAP vs funcionarioMap
      const papIds = Array.from(contagem.keys());
      const papIdsEncontrados = papIds.filter(id => funcionarioMap.has(id));
      const papIdsNaoEncontrados = papIds.filter(id => !funcionarioMap.has(id));
      console.log("[Comercial PAP] IDs no ranking:", papIds.length, "| encontrados no map:", papIdsEncontrados.length, "| NÃO encontrados:", papIdsNaoEncontrados);
      if (papIdsNaoEncontrados.length > 0) {
        console.log("[Comercial PAP] IDs sem nome:", papIdsNaoEncontrados);
      }

      return Array.from(contagem.entries())
        .map(([id, total]) => {
          const func = funcionarioMap.get(id);
          const f = func as unknown as Record<string, unknown> | undefined;

          // Debug: logar TODOS os campos do funcionário para identificar o campo correto
          if (f) {
            console.log(`[Comercial PAP Debug] Func ID ${id} - TODOS os campos:`, JSON.stringify(f));
          } else {
            console.warn(`[Comercial PAP Debug] Func ID ${id} - NÃO encontrado no map`);
          }

          // O campo principal do IXC é "funcionario", não "nome"
          const nome = f
            ? String(f.funcionario || f.nome || f.razao || f.nome_fantasia || `Vendedor #${id}`)
            : `Vendedor #${id}`;
          
          console.log(`[Comercial PAP Debug] ID ${id} => nome resolvido: "${nome}"`);
          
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

    const metaGlobal = goals.find((g) => g.seller_id === null);
    const metaMes = metaGlobal?.goal_value ?? 0;
    const percentualMeta = metaMes > 0 ? Math.min(100, (totalVendas / metaMes) * 100) : 0;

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
      vendasNoPeriodo,
    };
  }, [contratosQuery.data, preContratosQuery.data, funcionariosQuery.data, salesGoalsQuery.data, currentUserId, role, startDate, endDate, rankingStartDate, rankingEndDate]);

  return {
    data,
    loading: contratosQuery.isLoading || preContratosQuery.isLoading || funcionariosQuery.isLoading || salesGoalsQuery.isLoading,
    error: contratosQuery.error || preContratosQuery.error || funcionariosQuery.error || salesGoalsQuery.error,
  };
}
