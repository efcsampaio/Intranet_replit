import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface FilialAgg {
  id: string;
  clientes: number;
  titulos: number;
  total: number;
}

export interface RecebimentosMesData {
  clientes: number;
  titulosRecebidos: number;
  totalRecebido: number;
  porFilial: FilialAgg[];
}

interface Params {
  startDate: string;
  endDate: string;
  enabled?: boolean;
}

export function useRecebimentosMes({ startDate, endDate, enabled = true }: Params) {
  return useQuery<RecebimentosMesData>({
    queryKey: ["financeiro-recebimentos", startDate, endDate],
    enabled: enabled && !!startDate && !!endDate,
    staleTime: 2 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("financeiro-recebimentos", {
        body: { startDate, endDate },
      });
      if (error) throw error;
      return {
        clientes: Number(data?.clientes ?? 0),
        titulosRecebidos: Number(data?.titulosRecebidos ?? 0),
        totalRecebido: Number(data?.totalRecebido ?? 0),
        porFilial: Array.isArray(data?.porFilial) ? data.porFilial : [],
      };
    },
  });
}
