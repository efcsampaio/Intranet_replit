import { supabase } from "@/integrations/supabase/client";
import type { CopilotRun, CopilotRunsProvider } from "../types";

export class K2CopilotRunsProvider implements CopilotRunsProvider {
  constructor(private tenantId: string) {}
  async latest(opts?: { limit?: number }): Promise<CopilotRun[]> {
    const { data, error } = await (supabase as any)
      .from("atlas_copilot_runs")
      .select("*")
      .eq("tenant_id", this.tenantId)
      .order("started_at", { ascending: false })
      .limit(opts?.limit ?? 10);
    if (error) throw error;
    return (data ?? []) as CopilotRun[];
  }
}
