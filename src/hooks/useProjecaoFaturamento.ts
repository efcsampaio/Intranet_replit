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
    mutationFn: async (input: { year: number; month: number; projecao_faturamento: number }) => {
      const { data: userRes } = await supabase.auth.getUser();
      const { data, error } = await supabase
        .from("financeiro_projecoes")
        .upsert(
          {
            year: input.year,
            month: input.month,
            projecao_faturamento: input.projecao_faturamento,
            updated_by: userRes.user?.id,
          },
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
