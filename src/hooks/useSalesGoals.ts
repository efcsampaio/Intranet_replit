import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { salesGoalsService, type SalesGoal } from "@/services/salesGoals";

export type { SalesGoal };

export function useSalesGoals(year: number, month: number) {
  return useQuery<SalesGoal[]>({
    queryKey: ["sales_goals", year, month],
    queryFn: () => salesGoalsService.list(year, month),
  });
}

interface UpsertSalesGoalInput {
  year: number;
  month: number;
  seller_id?: string | null;
  goal_value: number;
}

export function useUpsertSalesGoal() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: UpsertSalesGoalInput) => salesGoalsService.upsert(input),
    onSuccess: (data) => {
      queryClient.invalidateQueries({
        queryKey: ["sales_goals", data.year, data.month],
      });
    },
  });
}

export function useDeleteSalesGoal() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => salesGoalsService.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sales_goals"] });
    },
  });
}
