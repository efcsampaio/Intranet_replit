import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSalesGoals } from "./useSalesGoals";

interface Filters {
  startDate: string;
  endDate: string;
  rankingStartDate: string;
  rankingEndDate: string;
  currentUserId?: string | null;
  role?: string | null;
}

interface AggregatedPayload {
  totalVendas: number;
  instalacoesNoPeriodoCount: number;
  vendasNoPeriodoCount: number;
  vendasDoDiaCount: number;
  instalacoesDoDiaCount: number;
  agendamentosDoDiaCount: number;
  vendasPeriodoNovoCount: number;
  instaladasAguardandoCount: number;
  instaladasAguardandoTotalValor?: number;
  instaladasAguardandoTicketMedio?: number;
  instaladasAguardandoPorCondominio?: Array<{ nome: string; qtd: number }>;
  instaladasAguardandoPorPlano?: Array<{ nome: string; qtd: number }>;
  totalVendasMesAtual: number;
  rankingVendedores: Array<{ sellerId: string; sellerName: string; totalSales: number }>;
  rankingBackofficeVendasPeriodo: Array<{ sellerId: string; sellerName: string; totalSales: number }>;
  rankingVendedoresPap: Array<{ sellerId: string; sellerName: string; totalSales: number }>;
  anoMesReferenciaInstaladas: string;
  cached?: boolean;
}

type InstaladasAguardandoPayload = Pick<
  AggregatedPayload,
  | "instaladasAguardandoCount"
  | "instaladasAguardandoTotalValor"
  | "instaladasAguardandoTicketMedio"
  | "instaladasAguardandoPorCondominio"
  | "instaladasAguardandoPorPlano"
  | "anoMesReferenciaInstaladas"
>;

/**
 * Hook "rápido": busca apenas os números agregados via edge function (cache 2 min no backend).
 * Recebe opcionalmente o `legacyData` (do hook antigo) para preencher campos
 * que o agregador não calcula (listas dos modais, valores totais etc.).
 */
export function useComercialDashboardFast(
  filters: Filters,
  legacyData?: Record<string, unknown>,
) {
  // Data de hoje no fuso de São Paulo — garante que os contadores "do dia"
  // (vendasDoDiaCount, instalacoesDoDiaCount) só zerem na virada do dia 00:00.
  const hojeStr = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const endDate = filters.endDate < hojeStr ? filters.endDate : hojeStr;

  const aggregateQuery = useQuery<AggregatedPayload>({
    queryKey: [
      "comercial-dashboard-fast",
      filters.startDate,
      endDate,
      filters.rankingStartDate,
      filters.rankingEndDate,
      hojeStr, // força nova chave após meia-noite -> recarrega contadores "do dia"
    ],
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("comercial-dashboard", {
        body: {
          startDate: filters.startDate,
          endDate,
          rankingStartDate: filters.rankingStartDate,
          rankingEndDate: filters.rankingEndDate,
        },
      });
      if (error) throw error;
      return data as AggregatedPayload;
    },
    staleTime: 2 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const instaladasQuery = useQuery<InstaladasAguardandoPayload>({
    queryKey: ["comercial-dashboard-instaladas-aguardando", filters.startDate, endDate, hojeStr],
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("comercial-dashboard", {
        body: {
          startDate: filters.startDate,
          endDate,
          rankingStartDate: filters.rankingStartDate,
          rankingEndDate: filters.rankingEndDate,
          mode: "instaladasAguardando",
        },
      });
      if (error) throw error;
      return data as InstaladasAguardandoPayload;
    },
    staleTime: 2 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const parsedEnd = new Date(endDate);
  const salesGoalsQuery = useSalesGoals(parsedEnd.getFullYear(), parsedEnd.getMonth() + 1);
  const goals = salesGoalsQuery.data ?? [];
  const metaGlobal = goals.find((g) => g.seller_id === null);
  const metaMes = metaGlobal?.goal_value ?? 0;

  const agg = aggregateQuery.data;
  const instaladasAgg = instaladasQuery.data;
  const isSupervisor = filters.role === "admin";
  const isBackoffice = filters.role === "financeiro" || filters.role === "rh";
  const isVendedor = filters.role === "comercial";

  const data = agg
    ? {
        ...(legacyData ?? {}),
        totalVendas: agg.totalVendas,
        instalacoesNoPeriodoCount: agg.instalacoesNoPeriodoCount,
        vendasNoPeriodoCount: agg.vendasNoPeriodoCount,
        vendasDoDiaCount: agg.vendasDoDiaCount,
        instalacoesDoDiaCount: agg.instalacoesDoDiaCount,
        agendamentosDoDiaCount: agg.agendamentosDoDiaCount,
        vendasPeriodoNovoCount: agg.vendasPeriodoNovoCount,
        instaladasAguardandoCount: instaladasAgg?.instaladasAguardandoCount ?? agg.instaladasAguardandoCount,
        instaladasAguardandoTotalValor: instaladasAgg?.instaladasAguardandoTotalValor ?? agg.instaladasAguardandoTotalValor ?? (legacyData as any)?.instaladasAguardandoTotalValor ?? 0,
        instaladasAguardandoTicketMedio: instaladasAgg?.instaladasAguardandoTicketMedio ?? agg.instaladasAguardandoTicketMedio ?? (legacyData as any)?.instaladasAguardandoTicketMedio ?? 0,
        instaladasAguardandoPorCondominio: instaladasAgg?.instaladasAguardandoPorCondominio ?? agg.instaladasAguardandoPorCondominio ?? (legacyData as any)?.instaladasAguardandoPorCondominio ?? [],
        instaladasAguardandoPorPlano: instaladasAgg?.instaladasAguardandoPorPlano ?? agg.instaladasAguardandoPorPlano ?? (legacyData as any)?.instaladasAguardandoPorPlano ?? [],
        totalVendasMesAtual: agg.totalVendasMesAtual,
        rankingVendedores: agg.rankingVendedores,
        rankingBackofficeVendasPeriodo: agg.rankingBackofficeVendasPeriodo,
        rankingVendedoresPap: agg.rankingVendedoresPap,
        anoMesReferenciaInstaladas: agg.anoMesReferenciaInstaladas,
        metaMes,
        percentualMeta: metaMes > 0 ? Math.min(100, (agg.instaladasAguardandoCount / metaMes) * 100) : 0,
        goals,
        isSupervisor,
        isBackoffice,
        isVendedor,
        canEditGoal: isSupervisor,
      }
    : (legacyData as Record<string, unknown> | undefined);

  return {
    data,
    loading: aggregateQuery.isLoading,
    error: aggregateQuery.error,
  };
}

