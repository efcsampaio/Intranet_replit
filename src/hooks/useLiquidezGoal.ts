import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export function useLiquidezGoal(year: number, month: number) {
  return useQuery({
    queryKey: ["liquidez-goal", year, month],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("liquidez_goals" as never)
        .select("*")
        .eq("year", year)
        .eq("month", month)
        .maybeSingle();
      if (error) throw error;
      return data as { id: string; goal_value: number } | null;
    },
    staleTime: 60_000,
  });
}

export function useUpsertLiquidezGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { year: number; month: number; goal_value: number }) => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Não autenticado");

      const { data: existing } = await supabase
        .from("liquidez_goals" as never)
        .select("id")
        .eq("year", input.year)
        .eq("month", input.month)
        .maybeSingle();

      if (existing) {
        const { error } = await supabase
          .from("liquidez_goals" as never)
          .update({ goal_value: input.goal_value } as never)
          .eq("id", (existing as { id: string }).id);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from("liquidez_goals" as never)
          .insert({
            year: input.year,
            month: input.month,
            goal_value: input.goal_value,
            created_by: user.id,
          } as never);
        if (error) throw error;
      }
    },
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: ["liquidez-goal", vars.year, vars.month] });
    },
  });
}
