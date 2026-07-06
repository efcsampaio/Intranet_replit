import type { InsightImpact, InsightPriority } from "../providers/types";

const IMPACT_WEIGHT: Record<InsightImpact, number> = {
  receita_alta: 50, receita_media: 30, reducao_churn: 40, economia_operacional: 20, baixo: 5,
};

/** Combina impacto (0-50) + confiança (0-100) + recência (bonus) → prioridade. */
export function computePriority(input: {
  impacto: InsightImpact;
  confianca: number;
  ageHours?: number;
}): InsightPriority {
  const impact = IMPACT_WEIGHT[input.impacto] ?? 5;
  const conf = Math.max(0, Math.min(100, input.confianca));
  const ageBonus = input.ageHours != null && input.ageHours < 6 ? 10 : 0;
  const score = impact + conf * 0.5 + ageBonus;
  if (score >= 90) return "critica";
  if (score >= 65) return "alta";
  if (score >= 40) return "media";
  return "baixa";
}
