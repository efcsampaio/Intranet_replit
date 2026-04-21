import { supabase } from "@/integrations/supabase/client";

export type PointsSource =
  | "venda" | "instalacao" | "curso" | "missao" | "kudos"
  | "avaliacao_lider" | "retencao" | "manual" | "resgate" | "bonus_mensal";

export interface PointsRecord {
  id: string;
  user_id: string;
  points: number;
  source: PointsSource;
  description: string;
  reference_id: string | null;
  awarded_by: string | null;
  created_at: string;
}

export interface RankingEntry {
  rank: number;
  user_id: string;
  name: string;
  avatar_url: string | null;
  department: string | null;
  team_name: string | null;
  total_points: number;
}

export interface Mission {
  id: string;
  title: string;
  description: string;
  icon: string;
  points_reward: number;
  start_date: string;
  end_date: string | null;
  active: boolean;
  target_team_id: string | null;
}

export interface BadgeRecord {
  id: string;
  code: string;
  name: string;
  description: string;
  icon: string;
  tier: "bronze" | "prata" | "ouro" | "platina" | "diamante";
}

export const gamificationService = {
  async getMyTotalPoints(userId: string): Promise<number> {
    const { data, error } = await supabase.rpc("get_user_total_points", { _user_id: userId });
    if (error) throw error;
    return (data as number) ?? 0;
  },

  async getMyMonthPoints(userId: string, year: number, month: number): Promise<number> {
    const { data, error } = await supabase.rpc("get_user_month_points", {
      _user_id: userId, _year: year, _month: month,
    });
    if (error) throw error;
    return (data as number) ?? 0;
  },

  async getRanking(year: number, month: number, limit = 10): Promise<RankingEntry[]> {
    const { data, error } = await supabase.rpc("get_monthly_ranking", {
      _year: year, _month: month, _limit: limit,
    });
    if (error) throw error;
    return (data ?? []) as RankingEntry[];
  },

  async getMyHistory(userId: string, limit = 50): Promise<PointsRecord[]> {
    const { data, error } = await supabase
      .from("gamification_points")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data ?? []) as PointsRecord[];
  },

  async getActiveMissions(): Promise<Mission[]> {
    const nowIso = new Date().toISOString();
    const { data, error } = await supabase
      .from("gamification_missions")
      .select("*")
      .eq("active", true)
      .or(`end_date.is.null,end_date.gte.${nowIso}`)
      .order("end_date", { ascending: true, nullsFirst: false });
    if (error) throw error;
    return (data ?? []) as Mission[];
  },

  async getMyBadges(userId: string) {
    const { data, error } = await supabase
      .from("gamification_user_badges")
      .select("earned_at, badge:gamification_badges(*)")
      .eq("user_id", userId);
    if (error) throw error;
    return data ?? [];
  },

  async getAllBadges(): Promise<BadgeRecord[]> {
    const { data, error } = await supabase
      .from("gamification_badges")
      .select("*")
      .eq("active", true)
      .order("tier", { ascending: true });
    if (error) throw error;
    return (data ?? []) as BadgeRecord[];
  },

  async awardManualPoints(input: {
    user_id: string;
    points: number;
    description: string;
    awarded_by: string;
    source?: PointsSource;
  }) {
    const { error } = await supabase.from("gamification_points").insert({
      user_id: input.user_id,
      points: input.points,
      description: input.description,
      awarded_by: input.awarded_by,
      source: input.source ?? "manual",
    });
    if (error) throw error;
  },

  // ===== ADMIN MISSIONS =====
  async listAllMissions(): Promise<Mission[]> {
    const { data, error } = await supabase
      .from("gamification_missions")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as Mission[];
  },

  async createMission(input: {
    title: string;
    description: string;
    icon?: string;
    points_reward: number;
    start_date: string;
    end_date?: string | null;
    target_team_id?: string | null;
    target_department?: string | null;
    target_role?: string | null;
    auto_complete_rule?: any;
    active?: boolean;
    created_by?: string | null;
  }) {
    const { error } = await supabase.from("gamification_missions").insert({
      title: input.title,
      description: input.description,
      icon: input.icon ?? "target",
      points_reward: input.points_reward,
      start_date: input.start_date,
      end_date: input.end_date ?? null,
      target_team_id: input.target_team_id ?? null,
      target_department: input.target_department ?? null,
      target_role: input.target_role ?? null,
      auto_complete_rule: input.auto_complete_rule ?? null,
      active: input.active ?? true,
      created_by: input.created_by ?? null,
    });
    if (error) throw error;
  },

  async updateMission(id: string, fields: Partial<{
    title: string;
    description: string;
    icon: string;
    points_reward: number;
    start_date: string;
    end_date: string | null;
    target_team_id: string | null;
    target_department: string | null;
    target_role: string | null;
    auto_complete_rule: any;
    active: boolean;
  }>) {
    const { error } = await supabase
      .from("gamification_missions")
      .update(fields as any)
      .eq("id", id);
    if (error) throw error;
  },

  async toggleMissionActive(id: string, active: boolean) {
    const { error } = await supabase
      .from("gamification_missions")
      .update({ active } as any)
      .eq("id", id);
    if (error) throw error;
  },

  async deleteMission(id: string) {
    const { error } = await supabase
      .from("gamification_missions")
      .delete()
      .eq("id", id);
    if (error) throw error;
  },
};
