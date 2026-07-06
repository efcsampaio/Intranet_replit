import { supabase } from "@/integrations/supabase/client";
import type { CampaignEvent, CampaignEventProvider } from "../types";

export class K2CampaignEventProvider implements CampaignEventProvider {
  async listByCampaign(campaignId: string, limit = 200): Promise<CampaignEvent[]> {
    const { data, error } = await (supabase as any)
      .from("atlas_campaign_events").select("*")
      .eq("campaign_id", campaignId).order("created_at", { ascending: false }).limit(limit);
    if (error) throw error;
    return (data ?? []) as CampaignEvent[];
  }
  async listByLead(leadId: string): Promise<CampaignEvent[]> {
    const { data, error } = await (supabase as any)
      .from("atlas_campaign_events").select("*")
      .eq("campaign_lead_id", leadId).order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as CampaignEvent[];
  }
  async simulateWebhook(leadId: string, event: string, payload?: Record<string, unknown>) {
    const { error } = await supabase.functions.invoke("atlas-maestro-webhook-sim", {
      body: { campaign_lead_id: leadId, event, payload: payload ?? {} },
    });
    if (error) throw error;
  }
}
