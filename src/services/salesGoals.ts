import { supabase } from "@/integrations/supabase/client";

export interface SalesGoal {
  id: string;
  year: number;
  month: number;
  seller_id: string | null;
  goal_value: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

interface UpsertSalesGoalInput {
  year: number;
  month: number;
  seller_id?: string | null;
  goal_value: number;
}

export const salesGoalsService = {
  async list(year: number, month: number): Promise<SalesGoal[]> {
    const { data, error } = await supabase
      .from("sales_goals")
      .select("*")
      .eq("year", year)
      .eq("month", month)
      .order("seller_id", { ascending: true });

    if (error) throw error;
    return (data as unknown as SalesGoal[]) ?? [];
  },

  async upsert(input: UpsertSalesGoalInput): Promise<SalesGoal> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("Usuário não autenticado");

    const payload = {
      year: input.year,
      month: input.month,
      seller_id: input.seller_id ?? null,
      goal_value: input.goal_value,
      created_by: user.id,
    };

    // Try to find existing goal
    let query = supabase
      .from("sales_goals")
      .select("id")
      .eq("year", input.year)
      .eq("month", input.month);

    if (input.seller_id) {
      query = query.eq("seller_id", input.seller_id);
    } else {
      query = query.is("seller_id", null);
    }

    const { data: existing } = await query.maybeSingle();

    if (existing) {
      const { data, error } = await supabase
        .from("sales_goals")
        .update({ goal_value: input.goal_value } as any)
        .eq("id", existing.id)
        .select("*")
        .single();
      if (error) throw error;
      return data as unknown as SalesGoal;
    } else {
      const { data, error } = await supabase
        .from("sales_goals")
        .insert(payload as any)
        .select("*")
        .single();
      if (error) throw error;
      return data as unknown as SalesGoal;
    }
  },

  async remove(id: string): Promise<void> {
    const { error } = await supabase
      .from("sales_goals")
      .delete()
      .eq("id", id);
    if (error) throw error;
  },
};
