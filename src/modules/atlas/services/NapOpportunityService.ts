// NapOpportunityService — fachada usada pela UI.
// Recebe o provider e delega. Nenhuma lógica de rede aqui além do provider.
import type { NapCommercialProvider, NapCommercialMetrics, NapOpportunitiesResponse } from "../providers/types";

export class NapOpportunityService {
  constructor(private readonly provider: NapCommercialProvider) {}

  listNaps() {
    return this.provider.listNapsWithMetrics();
  }

  getOpportunities(prefixo: string, raio_m: number, multiplicador: number, ceps?: string[]) {
    return this.provider.getNapOpportunities({ prefixo_nap: prefixo, raio_m, multiplicador, ceps });
  }
}

export type { NapCommercialMetrics, NapOpportunitiesResponse };
