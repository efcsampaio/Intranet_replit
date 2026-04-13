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
      // Monta os operadores em runtime para evitar escape HTML do editor
      const opGte = [">", "="].join(""); // >=
      const opLte = ["<", "="].join("");  // <=

      const filters = [
        { TB: "cliente_contrato", OP: opGte, NM: "data_ativacao", VL: startDate },
        { TB: "cliente_contrato", OP: opLte, NM: "data_ativacao", VL: endDate },
      ];

      const gridParam = JSON.stringify(filters);

      console.log("[Comercial] grid_param enviado:", gridParam);

      const resultado = await devlem1.contratos({
        grid_param: gridParam,
        rp: 2000,
        sortname: "data_ativacao",
        sortorder: "desc",
      });

      console.log("[Comercial] grid_param total:", resultado.total, "registros:", resultado.registros.length);
      console.log("[Comercial] primeiro contrato:", JSON.stringify(resultado.registros[0]));

      // Fallback: se grid_param não trouxe nada, buscar por data_ativacao simples
      if (resultado.registros.length === 0) {
        console.warn("[Comercial] Sem resultados com grid_param, tentando fallback por data_ativacao...");
        const fallback = await devlem1.contratos({
          qtype: "data_ativacao",
          query: endDate,
          rp: 2000,
        });
        console.log("[Comercial] fallback total:", fallback.total, "registros:", fallback.registros.length);
        console.log("[Comercial] primeiro contrato fallback:", JSON.stringify(fallback.registros[0]));
        return fallback.registros;
      }

      return resultado.registros;
    },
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

    // Diagnóstico de status
    const statusSet = new Set(contratos.map((c) => c.status));
    console.log("[Comercial] status encontrados nos contratos:", [...statusSet]);
    console.log("[Comercial] total contratos recebidos:", contratos.length);
    console.log("[Comercial] total com status A:", vendasEfetivadas.length);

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
    };
  }, [contratosQuery.data, funcionariosQuery.data, salesGoalsQuery.data, currentUserId, role]);

  return {
    data,
    loading: contratosQuery.isLoading || funcionariosQuery.isLoading || salesGoalsQuery.isLoading,
    error: contratosQuery.error || funcionariosQuery.error || salesGoalsQuery.error,
  };
}
