// Sprint 5 · Memória do Atlas — helper para gravar histórico de recomendações.
import { supabase } from "@/integrations/supabase/client";
import type { Insight, InsightStatus } from "./types";

function statusToResultado(status: InsightStatus): string {
  if (status === "concluido") return "executado";
  if (status === "ignorado") return "dispensado";
  if (status === "em_andamento") return "em_andamento";
  return status;
}

export async function recordHistoryFromInsight(
  insight: Insight,
  status: InsightStatus,
  acaoExecutada?: string,
): Promise<void> {
  try {
    const { data: userRes } = await supabase.auth.getUser();
    const now = new Date();
    const criadoEm = insight.created_at ? new Date(insight.created_at) : now;
    const tempoS = Math.max(0, Math.round((now.getTime() - criadoEm.getTime()) / 1000));
    const resultado = statusToResultado(status);
    const p: any = insight.payload ?? {};

    await (supabase as any).from("atlas_recommendation_history").insert({
      tenant_id: insight.tenant_id,
      insight_id: insight.id,
      rule_key: insight.rule_key,
      categoria: insight.categoria,
      modulo: insight.modulo,
      titulo: insight.titulo,
      motivo: p.justificativa ?? insight.descricao ?? null,
      recomendacao: insight.acao_recomendada ?? [],
      acao_executada: acaoExecutada ?? (resultado === "executado" ? "Executado" : resultado === "dispensado" ? "Dispensado" : null),
      user_id: userRes?.user?.id ?? null,
      resultado,
      resultado_payload: { impacto: insight.impacto, confianca: insight.confianca },
      recomendado_em: insight.created_at,
      executado_em: now.toISOString(),
      tempo_ate_execucao_s: tempoS,
      receita_gerada: null, // preenchido futuramente por reconciliação
    });
  } catch {
    // Falha em gravar histórico não pode quebrar a ação principal.
  }
}
