import { supabase } from "@/integrations/supabase/client";
import type { ActionItem, ActionProvider, ActionStatus } from "../types";

export class K2ActionProvider implements ActionProvider {
  constructor(private tenantId: string) {}

  async list(opts?: { status?: ActionStatus[] }): Promise<ActionItem[]> {
    let q = (supabase as any)
      .from("atlas_actions")
      .select("*")
      .eq("tenant_id", this.tenantId)
      .order("prioridade", { ascending: true })
      .order("created_at", { ascending: false });
    if (opts?.status?.length) q = q.in("status", opts.status);
    else q = q.in("status", ["pendente", "em_andamento"]);
    const { data, error } = await q;
    if (error) throw error;
    return (data ?? []) as ActionItem[];
  }

  async execute(id: string): Promise<{ target_url: string | null }> {
    const { data, error } = await supabase.functions.invoke("atlas-copilot-action-execute", {
      body: { action_id: id },
    });
    if (error) throw error;
    return (data ?? { target_url: null }) as { target_url: string | null };
  }

  async updateStatus(id: string, status: ActionStatus): Promise<void> {
    const patch: Record<string, unknown> = { status };
    if (status === "concluida") patch.executed_at = new Date().toISOString();
    const { error } = await (supabase as any).from("atlas_actions").update(patch).eq("id", id);
    if (error) throw error;
  }
}
