// LeadFeedbackToRadar — quando um lead venceu, marca sinal para o Radar retroalimentar o score da NAP.
// MVP: apenas emite payload; a retroalimentação real do atlas_nap_score fica para próxima iteração.
import type { CampaignLead } from "../providers/types";

export function buildRadarFeedback(lead: CampaignLead) {
  return {
    address_key: lead.address_key,
    lead_ref: lead.lead_ref,
    converted_at: lead.updated_at,
    source: "atlas_maestro",
  };
}
