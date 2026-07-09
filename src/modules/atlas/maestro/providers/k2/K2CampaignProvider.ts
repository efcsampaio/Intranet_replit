import { supabase } from "@/integrations/supabase/client";
import type { Campaign, CampaignLead, CampaignProvider, CampaignStatus, CreateCampaignInput, PilotStats } from "../types";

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

  // Sprint 6 · Piloto Controlado
  async confirmRealSend(id: string, phrase: string) {
    const { data, error } = await supabase.functions.invoke("atlas-maestro-pilot-confirm", {
      body: { campaign_id: id, phrase },
    });
    if (error) throw error;
    if ((data as any)?.error) throw new Error((data as any).error);
    return (data as any).campaign as Campaign;
  }
  async dispatchNextBatch(id: string) {
    const { data, error } = await supabase.functions.invoke("atlas-maestro-pilot-dispatch-batch", {
      body: { campaign_id: id, force: true },
    });
    if (error) throw error;
    return data as any;
  }
  async pausePilot(id: string, reason?: string) {
    const { error } = await (supabase as any).from("atlas_campaigns").update({
      status: "paused",
      paused_at: new Date().toISOString(),
      auto_pause_reason: reason ?? "manual",
    }).eq("id", id);
    if (error) throw error;
  }
  async resumePilot(id: string) {
    const { error } = await (supabase as any).from("atlas_campaigns").update({
      status: "running",
      paused_at: null,
      auto_pause_reason: null,
    }).eq("id", id);
    if (error) throw error;
  }
  async finishPilot(id: string) {
    const { data, error } = await supabase.functions.invoke("atlas-maestro-pilot-finish", {
      body: { campaign_id: id },
    });
    if (error) throw error;
    if ((data as any)?.error) throw new Error((data as any).error);
  }
  async getPilotStats(id: string): Promise<PilotStats> {
    const { data: leads } = await (supabase as any)
      .from("atlas_campaign_leads").select("status,current_stage").eq("campaign_id", id);
    const { data: events } = await (supabase as any)
      .from("atlas_campaign_events").select("event_type,campaign_lead_id").eq("campaign_id", id);
    const L = (leads ?? []) as Array<{ status: string; current_stage: string }>;
    const E = (events ?? []) as Array<{ event_type: string; campaign_lead_id: string | null }>;
    const total = L.length;
    const pending = L.filter((l) => l.status === "pending").length;
    const sent = E.filter((e) => e.event_type === "pilot_sent").length;
    const delivered = L.filter((l) => ["entregue", "interagiu", "venceu"].includes(l.current_stage)).length;
    const failed = E.filter((e) => e.event_type === "pilot_failed").length;
    // Respostas: leads únicos com evento pilot_replied OR com stage 'interagiu'.
    const repliedLeadIds = new Set<string>();
    E.forEach((e) => {
      if (e.event_type === "pilot_replied" && e.campaign_lead_id) repliedLeadIds.add(e.campaign_lead_id);
    });
    const stageInteragiu = L.filter((l) => l.current_stage === "interagiu").length;
    const replied = Math.max(repliedLeadIds.size, stageInteragiu);
    const opt_out = L.filter((l) => l.status === "opt_out").length;
    const won = L.filter((l) => l.status === "won").length;
    const denom = Math.max(1, sent + failed);
    return {
      total, pending, sent, delivered, failed, replied, opt_out, won,
      receita_estimada: won * 100,
      fail_rate: failed / denom,
      opt_out_rate: opt_out / Math.max(1, total),
    };
  }
}
