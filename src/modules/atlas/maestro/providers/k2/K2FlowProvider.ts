import { supabase } from "@/integrations/supabase/client";
import type { Flow, FlowProvider, FlowStep } from "../types";

export class K2FlowProvider implements FlowProvider {
  async list(): Promise<Flow[]> {
    const { data, error } = await (supabase as any).from("atlas_flows").select("*").order("created_at");
    if (error) throw error;
    return (data ?? []) as Flow[];
  }
  async listSteps(flowId: string): Promise<FlowStep[]> {
    const { data, error } = await (supabase as any)
      .from("atlas_flow_steps").select("*").eq("flow_id", flowId).order("step_order");
    if (error) throw error;
    return (data ?? []) as FlowStep[];
  }
}
