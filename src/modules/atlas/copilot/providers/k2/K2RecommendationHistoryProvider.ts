// Sprint 5 · Provider de estatísticas do histórico de recomendações.
import { supabase } from "@/integrations/supabase/client";

export interface RecommendationStats {
  periodo_dias: number;
  total_executadas: number;
  receita_gerada: number;
  conversao_ate_24h_pct: number;
  conversao_apos_24h_pct: number;
  uplift_rapidez_pct: number;
  tempo_medio_execucao_s: number;
}

export class K2RecommendationHistoryProvider {
  constructor(private tenantId: string) {}

  async stats(): Promise<RecommendationStats | null> {
    const { data, error } = await (supabase as any).rpc("atlas_recommendation_history_stats", {
      p_tenant: this.tenantId,
    });
    if (error) return null;
    return (data ?? null) as RecommendationStats | null;
  }

  async recentTitles(limit = 5): Promise<string[]> {
    const { data } = await (supabase as any)
      .from("atlas_recommendation_history")
      .select("titulo")
      .eq("tenant_id", this.tenantId)
      .eq("resultado", "executado")
      .order("executado_em", { ascending: false })
      .limit(limit);
    return (data ?? []).map((r: any) => r.titulo);
  }
}
