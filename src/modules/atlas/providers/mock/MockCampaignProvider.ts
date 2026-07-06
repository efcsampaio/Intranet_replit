import type { Campaign, CampaignProvider } from "../types";

const MOCK_CAMPAIGNS: Campaign[] = [
  { id: "c1", nome: "Prospecção Centro", status: "ativa", leads_alvo: 820, convertidos: 148 },
  { id: "c2", nome: "Condomínios Norte", status: "ativa", leads_alvo: 410, convertidos: 92 },
  { id: "c3", nome: "Retomada 2024", status: "ativa", leads_alvo: 1200, convertidos: 217 },
  { id: "c4", nome: "Bairros de expansão", status: "pausada", leads_alvo: 350, convertidos: 12 },
];

export class MockCampaignProvider implements CampaignProvider {
  constructor(private readonly tenantId: string) {}
  async listActive(): Promise<Campaign[]> {
    return MOCK_CAMPAIGNS.filter((c) => c.status === "ativa");
  }
  async countByStatus() {
    return { ativa: 3, pausada: 1, encerrada: 0 } as const;
  }
}
