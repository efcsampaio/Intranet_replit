import type { InsightCategory, InsightImpact } from "../providers/types";

/** Mapeia categoria + payload → impacto estimado. Regras conservadoras. */
export function computeImpact(categoria: InsightCategory, payload: Record<string, any> = {}): InsightImpact {
  switch (categoria) {
    case "comercial":
    case "expansao":
      if ((payload.leads ?? 0) >= 30 || (payload.score ?? 0) >= 80) return "receita_alta";
      if ((payload.leads ?? 0) >= 10) return "receita_media";
      return "baixo";
    case "churn":
    case "financeiro":
      return "reducao_churn";
    case "campanhas":
      if ((payload.deltaPct ?? 0) <= -20) return "receita_media";
      return "economia_operacional";
    case "infraestrutura":
    case "operacional":
      return "economia_operacional";
    case "executivo":
      return "receita_alta";
    default:
      return "baixo";
  }
}
