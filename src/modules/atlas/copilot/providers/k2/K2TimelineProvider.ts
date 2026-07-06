import { supabase } from "@/integrations/supabase/client";
import type { TimelineEvent, TimelineProvider } from "../types";

export class K2TimelineProvider implements TimelineProvider {
  constructor(private tenantId: string) {}
  async list(opts?: { limit?: number }): Promise<TimelineEvent[]> {
    const { data, error } = await (supabase as any)
      .from("atlas_timeline_events")
      .select("*")
      .eq("tenant_id", this.tenantId)
      .order("created_at", { ascending: false })
      .limit(opts?.limit ?? 50);
    if (error) throw error;
    return (data ?? []) as TimelineEvent[];
  }
}
