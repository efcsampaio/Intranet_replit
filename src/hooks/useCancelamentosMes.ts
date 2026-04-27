import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

interface Params {
  startDate: string;
  endDate: string;
}

export interface CancelamentoCondominioAgg {
  condominio: string;
  contratos: number;
  totalValor: number;
}

export interface CancelamentoClienteDetalhe {
  id: string;
  idCliente?: string;
  nome: string;
  plano: string;
  condominio: string;
  mensalidade: number;
}

export interface CancelamentosMesData {
  count: number;
  totalValor: number;
  ticketMedio: number;
  porCondominio: CancelamentoCondominioAgg[];
  cancelados: CancelamentoClienteDetalhe[];
}

export function useCancelamentosMes({ startDate, endDate }: Params) {
  return useQuery<CancelamentosMesData>({
    queryKey: ["cancelamentos-mes", startDate, endDate],
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("financeiro-cancelamentos", {
        body: { startDate, endDate },
      });
      if (error) throw error;
      return {
        count: Number(data?.count ?? 0),
        totalValor: Number(data?.totalValor ?? 0),
        ticketMedio: Number(data?.ticketMedio ?? 0),
        porCondominio: Array.isArray(data?.porCondominio) ? data.porCondominio : [],
        cancelados: Array.isArray(data?.cancelados) ? data.cancelados : [],
      };
    },
    staleTime: 2 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}
