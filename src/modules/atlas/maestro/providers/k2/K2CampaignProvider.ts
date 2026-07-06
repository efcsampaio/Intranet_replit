import { supabase } from "@/integrations/supabase/client";
import type { Campaign, CampaignLead, CampaignProvider, CampaignStatus, CreateCampaignInput } from "../types";

export class K2CampaignProvider implements CampaignProvider {
  constructor(private tenantId: string) {}

  async list(): Promise<Campaign[]> {
    const { data, error } = await (supabase as any)
      .from("atlas_campaigns").select("*").order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as Campaign[];
  }
  async get(id: string): Promise<Campaign | null> {
    const { data, error } = await (supabase as any).from("atlas_campaigns").select("*").eq("id", id).maybeSingle();
    if (error) throw error;
    return (data ?? null) as Campaign | null;
  }
  async listLeads(campaignId: string): Promise<CampaignLead[]> {
    const { data, error } = await (supabase as any)
      .from("atlas_campaign_leads").select("*").eq("campaign_id", campaignId).order("created_at");
    if (error) throw error;
    return (data ?? []) as CampaignLead[];
  }
  async create(input: CreateCampaignInput) {
    const { data, error } = await supabase.functions.invoke("atlas-maestro-create-campaign", { body: input });
    if (error) throw error;
    return data as { campaign: Campaign; leads_count: number };
  }
  async simulate(campaignId: string) {
    const { data, error } = await supabase.functions.invoke("atlas-maestro-simulate-dispatch", {
      body: { campaign_id: campaignId },
    });
    if (error) throw error;
    return data as { disparados: number; entregues: number; falhas: number };
  }
  async updateStatus(id: string, status: CampaignStatus) {
    const { error } = await (supabase as any).from("atlas_campaigns").update({ status }).eq("id", id);
    if (error) throw error;
  }
}
