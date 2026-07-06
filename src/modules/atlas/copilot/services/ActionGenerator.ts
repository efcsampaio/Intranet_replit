import type { InsightCandidate } from "./InsightEngine";
import type { InsightPriority } from "../providers/types";

/** Decide se um Insight deve virar uma Action explícita no Action Center. */
export function shouldMaterializeAsAction(c: InsightCandidate): boolean {
  return c.prioridade === "critica" || c.prioridade === "alta";
}

export function actionTitleFor(c: InsightCandidate): string {
  return c.titulo.length > 80 ? c.titulo.slice(0, 77) + "…" : c.titulo;
}

export function actionPriorityFor(c: InsightCandidate): InsightPriority {
  return c.prioridade;
}
