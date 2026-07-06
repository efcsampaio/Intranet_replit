// NapCommercialScore — cálculo puro do Score Comercial (fallback client-side).
// A verdade oficial vem da tabela atlas_nap_score (cron atlas-nap-score-refresh).
export interface ScoreInput {
  livres: number;
  capacidade: number;
  ocupacao_pct: number | null;
  cancelados_prox_12m: number;
  hasGeo: boolean;
}

export interface ScoreBreakdown {
  score: number;
  base: number;
  livres: number;
  capacidade_disp: number;
  cancelados: number;
  penalidade: number;
  motivo_zero?: "sem_geo" | "sem_portas_livres";
}

export function computeNapScore(input: ScoreInput): ScoreBreakdown {
  if (!input.hasGeo) return { score: 0, base: 0, livres: 0, capacidade_disp: 0, cancelados: 0, penalidade: 0, motivo_zero: "sem_geo" };
  if (input.livres <= 0) return { score: 0, base: 0, livres: 0, capacidade_disp: 0, cancelados: 0, penalidade: 0, motivo_zero: "sem_portas_livres" };

  const c_livres = Math.min(input.livres, 10) * 2.5;
  const capacidade_disp = input.ocupacao_pct == null ? 10 : Math.max(0, (1 - input.ocupacao_pct / 100) * 20);
  const c_cancelados = Math.min(input.cancelados_prox_12m, 20) * 0.75;
  const penalidade = input.ocupacao_pct != null && input.ocupacao_pct >= 95 ? 30 : 0;

  const raw = 50 + c_livres + capacidade_disp + c_cancelados - penalidade;
  const score = Math.round(Math.max(0, Math.min(100, raw)));
  return {
    score,
    base: 50,
    livres: Math.round(c_livres),
    capacidade_disp: Math.round(capacidade_disp),
    cancelados: Math.round(c_cancelados),
    penalidade,
  };
}
