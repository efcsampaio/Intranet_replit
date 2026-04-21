import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

interface Params {
  startDate: string;
  endDate: string;
}

export function useCancelamentosMes({ startDate, endDate }: Params) {
  return useQuery<number>({
    queryKey: ["cancelamentos-mes", startDate, endDate],
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("financeiro-cancelamentos", {
        body: { startDate, endDate },
      });
      if (error) throw error;
      return (data as { count: number })?.count ?? 0;
    },
    staleTime: 2 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}
