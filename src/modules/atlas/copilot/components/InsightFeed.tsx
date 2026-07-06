import { InsightCard } from "./InsightCard";
import type { Insight, RecommendedAction } from "../providers/types";

export function InsightFeed({
  insights, onAction,
}: { insights: Insight[]; onAction: (i: Insight, a: RecommendedAction) => void }) {
  if (insights.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-white/10 p-10 text-center text-white/60">
        Nenhum insight ativo no momento. Rode o motor de regras ou aguarde a próxima execução.
      </div>
    );
  }
  return (
    <div className="grid gap-3">
      {insights.map((i) => <InsightCard key={i.id} insight={i} onAction={onAction} />)}
    </div>
  );
}
