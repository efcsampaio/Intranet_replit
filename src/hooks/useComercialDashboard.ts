import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import devlem1 from "@/services/devlem1";
import { useSalesGoals } from "./useSalesGoals";

export interface IxcContrato {
  id: string;
  id_cliente: string;
  id_vendedor: string | null;
  id_vendedor_ativ: string | null;
  status: string | null;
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
}

interface ComercialDashboardFilters {
  startDate: string;
  endDate: string;
  currentUserId?: string | null;
  role?: string | null;
}

export interface VendedorRanking {
  sellerId: string;
  sellerName: string;
  totalSales: number;
}

export function useComercialDashboard({ startDate, endDate, currentUserId, role }: ComercialDashboardFilters) {
  const contratosQuery = useQuery({
    queryKey: ["ixc_contratos_comercial", startDate, endDate],
    queryFn: async () => {
      const gridParam = JSON.stringify([
        {
          TB: "cliente_contrato",
          OP: ">=",
          NM: "data_ativacao",
          VL: startDate,
        },
        {
          TB: "cliente_contrato",
          OP: "<=",
          NM: "data_ativacao",
          VL: endDate,
        },
      ]);

      const { registros } = await devlem1.contratos({
        grid_param: gridParam,
        rp: 2000,
        sortname: "data_ativacao",
        sortorder: "desc",
      });
      return registros;
    },
  });

  const funcionariosQuery = useQuery({
    queryKey: ["ixc_funcionarios_comercial"],
    queryFn: async () => {
      const { registros } = await devlem1.funcionarios({ rp: 1000 });
      return registros;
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
    const goals = salesGoalsQuery.data ?? [];

    const vendedorMap = new Map<string, string>();
    for (const func of funcionarios) {
      if (func.id) vendedorMap.set(String(func.id), func.nome ?? `Vendedor #${func.id}`);
    }

    const vendasEfetivadas = contratos.filter((c) => c.status === "A");

    // Visibility rules
    const isSupervisor = role === "admin"; // admin acts as supervisor
    const isBackoffice = role === "financeiro" || role === "rh";
    const isVendedor = role === "comercial";

    const isOwn = (c: IxcContrato) =>
      String(c.id_vendedor) === currentUserId || String(c.id_vendedor_ativ) === currentUserId;

    // Cards total: supervisor/backoffice see all; vendedor sees own only
    const vendasParaTotal = (isSupervisor || isBackoffice)
      ? vendasEfetivadas
      : vendasEfetivadas.filter(isOwn);

    const totalVendas = vendasParaTotal.length;

    // Ranking: supervisor sees all; others see own only
    const vendasParaRanking = isSupervisor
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
    };
  }, [contratosQuery.data, funcionariosQuery.data, salesGoalsQuery.data, currentUserId, role]);

  return {
    data,
    loading: contratosQuery.isLoading || funcionariosQuery.isLoading || salesGoalsQuery.isLoading,
    error: contratosQuery.error || funcionariosQuery.error || salesGoalsQuery.error,
  };
}
