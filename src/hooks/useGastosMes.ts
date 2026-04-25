import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

interface Params {
  startDate: string;
  endDate: string;
}

export interface GastosMesData {
  titulosPagos: number;
  totalPago: number;
}

export function useGastosMes({ startDate, endDate }: Params) {
  return useQuery<GastosMesData>({
    queryKey: ["financeiro-gastos", startDate, endDate],
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("financeiro-gastos", {
        body: { startDate, endDate },
      });
      if (error) throw error;
      return {
        titulosPagos: Number(data?.titulosPagos ?? 0),
        totalPago: Number(data?.totalPago ?? 0),
      };
    },
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}