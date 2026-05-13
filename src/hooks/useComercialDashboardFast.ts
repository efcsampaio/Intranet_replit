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
  mode?: "full" | "instaladasAguardando";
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
    // A função agregadora está excedendo o limite de CPU em produção.
    // Mantemos este hook como camada de merge/fallback, mas não acionamos
    // a função pesada até ela ser reestruturada para processamento incremental.
    enabled: false,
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
    enabled: filters.mode === "instaladasAguardando",
  });

  const [goalYear, goalMonth] = endDate.split("-").map(Number);
  const salesGoalsQuery = useSalesGoals(goalYear, goalMonth);
  const goals = salesGoalsQuery.data ?? [];
  const metaGlobal = goals.find((g) => g.seller_id === null);
  const metaMes = metaGlobal?.goal_value ?? 0;

  const agg = aggregateQuery.data;
  const instaladasAgg = instaladasQuery.data;
  const isSupervisor = filters.role === "admin";
  const isBackoffice = filters.role === "financeiro" || filters.role === "rh" || filters.role === "noc";
  const isVendedor = filters.role === "comercial";

  const base = filters.mode === "instaladasAguardando" ? agg ?? (instaladasAgg as AggregatedPayload | undefined) : agg;
  const data = base
    ? {
        ...(legacyData ?? {}),
        totalVendas: agg?.totalVendas ?? 0,
        instalacoesNoPeriodoCount: agg?.instalacoesNoPeriodoCount ?? 0,
        vendasNoPeriodoCount: agg?.vendasNoPeriodoCount ?? 0,
        vendasDoDiaCount: agg?.vendasDoDiaCount ?? (legacyData as any)?.vendasDoDiaCount ?? 0,
        instalacoesDoDiaCount: agg?.instalacoesDoDiaCount ?? (legacyData as any)?.instalacoesDoDiaCount ?? 0,
        agendamentosDoDiaCount: Math.max(
          Number(agg?.agendamentosDoDiaCount ?? 0),
          Number((legacyData as any)?.agendamentosDoDiaCount ?? 0),
        ),
        vendasPeriodoNovoCount: agg?.vendasPeriodoNovoCount ?? (legacyData as any)?.vendasPeriodoNovoCount ?? 0,
        instaladasAguardandoCount: instaladasAgg?.instaladasAguardandoCount ?? base.instaladasAguardandoCount,
        instaladasAguardandoTotalValor: instaladasAgg?.instaladasAguardandoTotalValor ?? base.instaladasAguardandoTotalValor ?? (legacyData as any)?.instaladasAguardandoTotalValor ?? 0,
        instaladasAguardandoTicketMedio: instaladasAgg?.instaladasAguardandoTicketMedio ?? base.instaladasAguardandoTicketMedio ?? (legacyData as any)?.instaladasAguardandoTicketMedio ?? 0,
        instaladasAguardandoPorCondominio: instaladasAgg?.instaladasAguardandoPorCondominio ?? base.instaladasAguardandoPorCondominio ?? (legacyData as any)?.instaladasAguardandoPorCondominio ?? [],
        instaladasAguardandoPorPlano: instaladasAgg?.instaladasAguardandoPorPlano ?? base.instaladasAguardandoPorPlano ?? (legacyData as any)?.instaladasAguardandoPorPlano ?? [],
        totalVendasMesAtual: agg?.totalVendasMesAtual ?? 0,
        rankingVendedores: agg?.rankingVendedores ?? (legacyData as any)?.rankingVendedores ?? [],
        rankingBackofficeVendasPeriodo: agg?.rankingBackofficeVendasPeriodo ?? (legacyData as any)?.rankingBackofficeVendasPeriodo ?? [],
        rankingVendedoresPap: agg?.rankingVendedoresPap ?? (legacyData as any)?.rankingVendedoresPap ?? [],
        anoMesReferenciaInstaladas: base.anoMesReferenciaInstaladas,
        metaMes,
        percentualMeta: metaMes > 0 ? ((instaladasAgg?.instaladasAguardandoCount ?? base.instaladasAguardandoCount) / metaMes) * 100 : 0,
        goals,
        isSupervisor,
        isBackoffice,
        isVendedor,
        canEditGoal: isSupervisor,
      }
    : (legacyData as Record<string, unknown> | undefined);

  return {
    data,
    loading: filters.mode === "instaladasAguardando" ? instaladasQuery.isLoading : aggregateQuery.isLoading,
    error: filters.mode === "instaladasAguardando" ? instaladasQuery.error : aggregateQuery.error,
  };
}

