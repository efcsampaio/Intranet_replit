import type { Campaign, CampaignLead, CampaignProvider, CampaignStatus, CreateCampaignInput } from "../types";

export class MockCampaignProvider implements CampaignProvider {
  private campaigns: Campaign[] = [];
  async list() { return this.campaigns; }
  async get(id: string) { return this.campaigns.find((c) => c.id === id) ?? null; }
  async listLeads(): Promise<CampaignLead[]> { return []; }
  async create(input: CreateCampaignInput) {
    const c: Campaign = {
      id: crypto.randomUUID(), tenant_id: "k2", name: input.name,
      source: input.source ?? "manual", source_nap_id: input.source_nap_id ?? null,
      status: "draft", flow_id: null, template_id: null, assigned_to: null,
      rules: {}, metrics_cache: { leads_selecionados: input.opportunities.length },
      dry_run: true, created_by: null, started_at: null, finished_at: null,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    this.campaigns.push(c);
    return { campaign: c, leads_count: input.opportunities.length };
  }
  async simulate() { return { disparados: 0, entregues: 0, falhas: 0 }; }
  async updateStatus(id: string, status: CampaignStatus) {
    const c = this.campaigns.find((x) => x.id === id); if (c) c.status = status;
  }
}
