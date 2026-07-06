// Atlas · Maestro — contratos de providers.
// Componentes de UI NÃO importam Supabase; tudo passa por estas interfaces.

export type FunnelStage =
  | "selecionado" | "disparo_simulado" | "falha" | "entregue" | "interagiu"
  | "venceu" | "parou_interagir" | "sem_interacao_48h" | "reimpacto_agendado"
  | "perdido" | "opt_out";

export type CampaignStatus = "draft" | "ready" | "running" | "paused" | "finished" | "archived";
export type LeadStatus = "pending" | "active" | "won" | "lost" | "opt_out";
export type FlowStatus = "draft" | "active" | "archived";
export type FlowStepType = "send_template" | "wait" | "branch" | "assign_human" | "end";

export interface Campaign {
  id: string;
  tenant_id: string;
  name: string;
  source: string;
  source_nap_id: string | null;
  status: CampaignStatus;
  flow_id: string | null;
  template_id: string | null;
  assigned_to: string | null;
  rules: Record<string, unknown>;
  metrics_cache: Record<string, unknown>;
  dry_run: boolean;
  created_by: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
  // Sprint 6 — Piloto Controlado
  pilot_mode?: boolean;
  pilot_confirmed_at?: string | null;
  pilot_confirmed_by?: string | null;
  batch_size?: number;
  batch_interval_minutes?: number;
  max_leads?: number;
  auto_pause_reason?: string | null;
  paused_at?: string | null;
  last_batch_at?: string | null;
  pilot_started_at?: string | null;
  pilot_finished_at?: string | null;
}

export interface CampaignLead {
  id: string;
  campaign_id: string;
  address_key: string | null;
  lead_ref: Record<string, unknown>;
  phone: string | null;
  whatsapp: string | null;
  current_stage: FunnelStage;
  status: LeadStatus;
  assigned_to: string | null;
  last_interaction_at: string | null;
  next_action_at: string | null;
  attempts: number;
  fail_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface CampaignEvent {
  id: string;
  campaign_id: string;
  campaign_lead_id: string | null;
  event_type: string;
  payload: Record<string, unknown>;
  created_by: string | null;
  created_at: string;
}

export interface Flow {
  id: string; tenant_id: string; name: string; description: string | null;
  status: FlowStatus; created_at: string; updated_at: string;
}

export interface FlowStep {
  id: string; flow_id: string; step_order: number; step_type: FlowStepType;
  template_id: string | null; wait_hours: number | null;
  condition: Record<string, unknown> | null; next_step_id: string | null;
}

export interface WaTemplate {
  id: string; tenant_id: string; meta_name: string; language: string;
  category: string | null; body_preview: string | null;
  variables: unknown[]; status: "approved" | "pending" | "disabled";
}

export interface CreateCampaignInput {
  name: string;
  source?: string;
  source_nap_id?: string | null;
  flow_id?: string | null;
  template_id?: string | null;
  assigned_to?: string | null;
  pilot_mode?: boolean;
  batch_size?: number;
  batch_interval_minutes?: number;
  max_leads?: number;
  opportunities: Array<{
    address_key: string;
    logradouro?: string; numero?: string; bairro?: string; cidade?: string; uf?: string; cep?: string;
    latitude?: number | null; longitude?: number | null; score?: number;
    phone?: string | null; whatsapp?: string | null;
  }>;
}

export interface PilotStats {
  total: number;
  pending: number;
  sent: number;
  delivered: number;
  failed: number;
  replied: number;
  opt_out: number;
  won: number;
  receita_estimada: number;
  fail_rate: number;
  opt_out_rate: number;
}

export interface CampaignProvider {
  list(): Promise<Campaign[]>;
  get(id: string): Promise<Campaign | null>;
  listLeads(campaignId: string): Promise<CampaignLead[]>;
  create(input: CreateCampaignInput): Promise<{ campaign: Campaign; leads_count: number }>;
  simulate(campaignId: string): Promise<{ disparados: number; entregues: number; falhas: number }>;
  updateStatus(id: string, status: CampaignStatus): Promise<void>;
  // Sprint 6
  confirmRealSend?(id: string, phrase: string): Promise<Campaign>;
  dispatchNextBatch?(id: string): Promise<{ batch?: number; sent?: number; failed?: number; paused?: string; finished?: boolean; mode?: string }>;
  pausePilot?(id: string, reason?: string): Promise<void>;
  resumePilot?(id: string): Promise<void>;
  finishPilot?(id: string): Promise<void>;
  getPilotStats?(id: string): Promise<PilotStats>;
}

export interface CampaignEventProvider {
  listByCampaign(campaignId: string, limit?: number): Promise<CampaignEvent[]>;
  listByLead(leadId: string): Promise<CampaignEvent[]>;
  simulateWebhook(leadId: string, event: string, payload?: Record<string, unknown>): Promise<void>;
}

export interface FlowProvider {
  list(): Promise<Flow[]>;
  listSteps(flowId: string): Promise<FlowStep[]>;
}

export interface TemplateProvider {
  list(): Promise<WaTemplate[]>;
  sync(): Promise<{ synced: boolean }>;
}

export interface WhatsAppProvider {
  readonly dryRun: boolean;
  send(args: { to: string; template_id: string; variables?: Record<string, string> }):
    Promise<{ ok: boolean; simulated: boolean; message?: string }>;
}

export interface MaestroProviders {
  tenantId: string;
  campaign: CampaignProvider;
  events: CampaignEventProvider;
  flows: FlowProvider;
  templates: TemplateProvider;
  whatsapp: WhatsAppProvider;
}
