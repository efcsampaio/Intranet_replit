// Motor de regras — recebe um contexto (providers de leitura) e devolve candidatos a Insight.
// Frontend usa apenas para tipagem; a execução real vive no edge function.
import type { Insight, InsightCategory, InsightImpact, InsightPriority, RecommendedAction } from "../providers/types";

export interface InsightCandidate {
  rule_key: string;
  categoria: InsightCategory;
  prioridade: InsightPriority;
  impacto: InsightImpact;
  confianca: number;
  titulo: string;
  descricao: string;
  modulo: string;
  entity_ref: Record<string, unknown>;
  acao_recomendada: RecommendedAction[];
  payload: Record<string, unknown>;
  expires_at?: string | null;
}

export interface InsightRule<Ctx = unknown> {
  key: string;
  categoria: InsightCategory;
  run(ctx: Ctx): Promise<InsightCandidate[]>;
}

export interface EngineResult { candidates: InsightCandidate[]; errors: { rule: string; error: string }[]; }

export async function runEngine<Ctx>(rules: InsightRule<Ctx>[], ctx: Ctx): Promise<EngineResult> {
  const candidates: InsightCandidate[] = [];
  const errors: { rule: string; error: string }[] = [];
  for (const r of rules) {
    try {
      const out = await r.run(ctx);
      candidates.push(...out);
    } catch (e: any) {
      errors.push({ rule: r.key, error: e?.message ?? String(e) });
    }
  }
  return { candidates, errors };
}

export type InsightRow = Pick<Insight, "id" | "rule_key" | "status">;
