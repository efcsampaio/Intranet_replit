export interface ConfidenceSignals {
  sampleSize?: number;
  recencyHours?: number;
  deltaPct?: number;
  base?: number;
}

/** Calcula confiança 0-100 a partir de sinais estatísticos simples. */
export function computeConfidence(s: ConfidenceSignals): number {
  let score = s.base ?? 50;
  if (s.sampleSize != null) {
    if (s.sampleSize >= 50) score += 25;
    else if (s.sampleSize >= 20) score += 15;
    else if (s.sampleSize >= 5) score += 5;
    else score -= 10;
  }
  if (s.recencyHours != null) {
    if (s.recencyHours <= 6) score += 10;
    else if (s.recencyHours <= 24) score += 5;
    else if (s.recencyHours > 72) score -= 10;
  }
  if (s.deltaPct != null) {
    const abs = Math.abs(s.deltaPct);
    if (abs >= 30) score += 15;
    else if (abs >= 15) score += 8;
  }
  return Math.max(0, Math.min(100, Math.round(score)));
}
