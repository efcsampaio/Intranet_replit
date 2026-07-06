import type { Insight, InsightProvider, InsightStatus } from "../types";

const now = new Date().toISOString();
const MOCK: Insight[] = [
  {
    id: "m1", tenant_id: "k2", categoria: "comercial", prioridade: "critica", status: "novo",
    titulo: "NAP-028 possui alto potencial comercial",
    descricao: "12 portas livres e 46 oportunidades qualificadas em raio de 250m.",
    impacto: "receita_alta", confianca: 94, modulo: "radar", origem: "rule_engine",
    rule_key: "nap_high_potential:NAP-028",
    entity_ref: { type: "nap", id: "NAP-028", label: "NAP-028" },
    acao_recomendada: [
      { label: "Visualizar NAP", kind: "open_url", target: "/atlas/radar-comercial?nap=NAP-028" },
      { label: "Criar campanha", kind: "open_url", target: "/atlas/maestro?prefill_nap=NAP-028" },
    ],
    payload: {}, expires_at: null, created_at: now, updated_at: now,
  },
];

export class MockInsightProvider implements InsightProvider {
  async list(_opts?: { status?: InsightStatus[]; limit?: number }): Promise<Insight[]> { return MOCK; }
  async updateStatus() { return; }
  async regenerate() { return { generated: 0, updated: 0 }; }
}
