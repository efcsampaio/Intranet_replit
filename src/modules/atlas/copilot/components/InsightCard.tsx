import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Check, X, ExternalLink } from "lucide-react";
import type { Insight, RecommendedAction, InsightPriority } from "../providers/types";
import { cn } from "@/lib/utils";
import { useNavigate } from "react-router-dom";

const PRIO_BADGE: Record<InsightPriority, string> = {
  critica: "bg-red-500/15 text-red-300 border-red-500/40",
  alta:    "bg-orange-500/15 text-orange-300 border-orange-500/40",
  media:   "bg-yellow-500/15 text-yellow-200 border-yellow-500/30",
  baixa:   "bg-white/10 text-white/70 border-white/15",
};
const PRIO_LABEL: Record<InsightPriority, string> = { critica: "Crítica", alta: "Alta", media: "Média", baixa: "Baixa" };

export function InsightCard({
  insight, onAction,
}: { insight: Insight; onAction: (i: Insight, a: RecommendedAction) => void }) {
  const nav = useNavigate();
  const primary = insight.acao_recomendada.find((a) => a.kind === "open_url");
  const others = insight.acao_recomendada.filter((a) => a !== primary);
  return (
    <div className="rounded-2xl border border-white/10 bg-[#0a1836]/70 p-5 backdrop-blur">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn("rounded-md border px-2 py-0.5 text-xs", PRIO_BADGE[insight.prioridade])}>
              {PRIO_LABEL[insight.prioridade]}
            </span>
            <Badge variant="outline" className="border-white/10 text-white/70 capitalize">{insight.categoria}</Badge>
            <Badge variant="outline" className="border-white/10 text-white/70">Confiança {insight.confianca}%</Badge>
            <Badge variant="outline" className="border-white/10 text-white/60 capitalize">
              {insight.impacto.replace("_", " ")}
            </Badge>
          </div>
          <h3 className="mt-3 text-lg font-semibold text-white">{insight.titulo}</h3>
          {insight.descricao && <p className="mt-1 text-sm text-white/70">{insight.descricao}</p>}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {primary && (
          <Button size="sm" className="bg-k2-cyan text-black hover:bg-k2-cyan/80" onClick={() => {
            if (primary.target?.startsWith("/")) nav(primary.target); else onAction(insight, primary);
          }}>
            <ExternalLink className="mr-1 h-4 w-4" /> {primary.label}
          </Button>
        )}
        {others.map((a, i) => (
          <Button key={i} size="sm" variant="outline"
            className="border-white/15 bg-transparent text-white hover:bg-white/10"
            onClick={() => {
              if (a.kind === "open_url" && a.target?.startsWith("/")) nav(a.target);
              else onAction(insight, a);
            }}>
            {a.kind === "dismiss" && <X className="mr-1 h-4 w-4" />}
            {a.kind === "complete" && <Check className="mr-1 h-4 w-4" />}
            {a.label}
          </Button>
        ))}
      </div>
    </div>
  );
}
