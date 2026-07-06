import { supabase } from "@/integrations/supabase/client";
import type { Insight, InsightProvider, InsightStatus } from "../types";
import { recordHistoryFromInsight } from "../recommendationHistory";

export class K2InsightProvider implements InsightProvider {
  constructor(private tenantId: string) {}

  async list(opts?: { status?: InsightStatus[]; limit?: number }): Promise<Insight[]> {
    let q = (supabase as any)
      .from("atlas_insights")
      .select("*")
      .eq("tenant_id", this.tenantId)
      .order("prioridade", { ascending: true })
      .order("confianca", { ascending: false })
      .order("created_at", { ascending: false });
    if (opts?.status?.length) q = q.in("status", opts.status);
    else q = q.not("status", "in", "(concluido,ignorado,expirado)");
    if (opts?.limit) q = q.limit(opts.limit);
    const { data, error } = await q;
    if (error) throw error;
    return (data ?? []) as Insight[];
  }

  async updateStatus(id: string, status: InsightStatus): Promise<void> {
    // Snapshot antes da atualização para preservar rule_key/payload/created_at
    const { data: snapshot } = await (supabase as any)
      .from("atlas_insights").select("*").eq("id", id).maybeSingle();

    const patch: Record<string, unknown> = { status };
    if (status === "ignorado" || status === "concluido") {
      patch.dismissed_at = new Date().toISOString();
    }
    const { error } = await (supabase as any).from("atlas_insights").update(patch).eq("id", id);
    if (error) throw error;

    if (snapshot && (status === "concluido" || status === "ignorado")) {
      await recordHistoryFromInsight(snapshot as Insight, status);
    }
  }

  async regenerate() {
    const { data, error } = await supabase.functions.invoke("atlas-copilot-generate-insights", {
      body: { tenant_id: this.tenantId },
    });
    if (error) throw error;
    return (data ?? { generated: 0, updated: 0 }) as { generated: number; updated: number };
  }
}
