// CampaignRulesEngine — regras puras aplicadas sobre um lead + config.
import type { CampaignLead, FunnelStage } from "../providers/types";

export interface CampaignRules {
  reimpacto_horas?: number;         // default 24
  janela_sem_interacao_horas?: number; // default 48
  retirar_num_invalido?: boolean;   // default true
  encerrar_ao_vencer?: boolean;     // default true
}

export interface RuleDecision {
  next_stage?: FunnelStage;
  next_action_in_hours?: number | null;
  reason: string;
}

const HOUR = 60 * 60 * 1000;

export function decideNext(lead: CampaignLead, rules: CampaignRules = {}, now = new Date()): RuleDecision | null {
  const janela = (rules.janela_sem_interacao_horas ?? 48) * HOUR;
  const reimpacto = rules.reimpacto_horas ?? 24;

  if (lead.current_stage === "entregue" && !lead.last_interaction_at) {
    const delta = now.getTime() - new Date(lead.updated_at).getTime();
    if (delta >= janela) return { next_stage: "sem_interacao_48h", next_action_in_hours: reimpacto, reason: "48h sem interação" };
  }
  if (lead.current_stage === "falha" && lead.fail_reason && lead.fail_reason.includes("temp")) {
    return { next_stage: "reimpacto_agendado", next_action_in_hours: reimpacto, reason: "falha temporária" };
  }
  if (lead.current_stage === "falha" && !lead.whatsapp && !lead.phone && rules.retirar_num_invalido !== false) {
    return { next_stage: "perdido", next_action_in_hours: null, reason: "número inválido" };
  }
  return null;
}
