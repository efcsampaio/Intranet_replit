// NapCapacityAnalyzer — categoriza capacidade de uma NAP.
export type CapacityCategory = "vazia" | "saudavel" | "cheia" | "esgotada";

export function analyzeCapacity(nap: { livres: number; ocupacao_pct: number | null }): {
  categoria: CapacityCategory;
  cor: string;
  label: string;
} {
  if (nap.livres <= 0) return { categoria: "esgotada", cor: "#6b7280", label: "Esgotada" };
  const pct = nap.ocupacao_pct ?? 0;
  if (pct >= 85) return { categoria: "cheia", cor: "#f59e0b", label: "Quase cheia" };
  if (pct >= 40) return { categoria: "saudavel", cor: "#10b981", label: "Saudável" };
  return { categoria: "vazia", cor: "#3b82f6", label: "Baixa ocupação" };
}
