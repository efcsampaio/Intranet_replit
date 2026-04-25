import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export function useProjecaoFaturamento(year: number, month: number) {
  return useQuery({
    queryKey: ["financeiro-projecao", year, month],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("financeiro_projecoes")
        .select("*")
        .eq("year", year)
        .eq("month", month)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

export function useUpsertProjecaoFaturamento() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      year: number;
      month: number;
      projecao_faturamento: number;
      projecao_filial_1?: number;
      projecao_filial_9?: number;
      projecao_filial_10?: number;
      projecao_gastos?: number;
      projecao_cancelamentos?: number;
    }) => {
      const { data: userRes } = await supabase.auth.getUser();
      const { data, error } = await supabase
        .from("financeiro_projecoes")
        .upsert(
          {
            year: input.year,
            month: input.month,
            projecao_faturamento: input.projecao_faturamento,
            projecao_filial_1: input.projecao_filial_1 ?? 0,
            projecao_filial_9: input.projecao_filial_9 ?? 0,
            projecao_filial_10: input.projecao_filial_10 ?? 0,
            projecao_gastos: input.projecao_gastos ?? 1300000,
            projecao_cancelamentos: input.projecao_cancelamentos ?? 500,
            updated_by: userRes.user?.id,
          } as any,
          { onConflict: "year,month" }
        )
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ["financeiro-projecao", vars.year, vars.month] });
    },
  });
}
