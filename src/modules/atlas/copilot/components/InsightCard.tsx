import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Check, X, ExternalLink, Info } from "lucide-react";
import type { Insight, RecommendedAction, InsightPriority, InsightCategory } from "../providers/types";
import { cn } from "@/lib/utils";
import { useNavigate } from "react-router-dom";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

const PRIO_BADGE: Record<InsightPriority, string> = {
  critica: "bg-red-500/15 text-red-300 border-red-500/40",
  alta:    "bg-orange-500/15 text-orange-300 border-orange-500/40",
  media:   "bg-yellow-500/15 text-yellow-200 border-yellow-500/30",
  baixa:   "bg-white/10 text-white/70 border-white/15",
};
const PRIO_LABEL: Record<InsightPriority, string> = { critica: "Crítica", alta: "Alta", media: "Média", baixa: "Baixa" };

// Linguagem humanizada por categoria
const CATEGORY_LABEL: Record<InsightCategory, string> = {
  comercial: "Oportunidade",
  campanhas: "Recomendação",
  financeiro: "Atenção",
  expansao: "Sugestão",
  executivo: "Resumo",
  churn: "Atenção",
  infraestrutura: "Sugestão",
  operacional: "Recomendação",
};

const CATEGORY_TONE: Record<InsightCategory, string> = {
  comercial: "border-emerald-400/40 text-emerald-200 bg-emerald-500/10",
  campanhas: "border-sky-400/40 text-sky-200 bg-sky-500/10",
  financeiro: "border-amber-400/40 text-amber-200 bg-amber-500/10",
  expansao: "border-violet-400/40 text-violet-200 bg-violet-500/10",
  executivo: "border-white/20 text-white/80 bg-white/5",
  churn: "border-rose-400/40 text-rose-200 bg-rose-500/10",
  infraestrutura: "border-cyan-400/40 text-cyan-200 bg-cyan-500/10",
  operacional: "border-teal-400/40 text-teal-200 bg-teal-500/10",
};

function confidenceLabel(c: number) {
  if (c >= 85) return "Alta";
  if (c >= 65) return "Boa";
  if (c >= 45) return "Razoável";
  return "Preliminar";
}

export function InsightCard({
  insight, onAction,
}: { insight: Insight; onAction: (i: Insight, a: RecommendedAction) => void }) {
  const nav = useNavigate();
  const primary = insight.acao_recomendada.find((a) => a.kind === "open_url");
  const others = insight.acao_recomendada.filter((a) => a !== primary);
  const catLabel = CATEGORY_LABEL[insight.categoria] ?? "Recomendação";
  const catTone = CATEGORY_TONE[insight.categoria] ?? "border-white/15 text-white/70 bg-white/5";
  const p: any = insight.payload ?? {};
  const justificativa: string | undefined = p.justificativa;
  const resultado: string | undefined = p.resultado_esperado;
  const confMotivo: string | undefined = p.confianca_motivo;

  return (
    <div className="rounded-2xl border border-white/10 bg-[#0a1836]/70 p-5 backdrop-blur">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn("rounded-md border px-2 py-0.5 text-xs font-medium", catTone)}>
              {catLabel}
            </span>
            <span className={cn("rounded-md border px-2 py-0.5 text-[11px]", PRIO_BADGE[insight.prioridade])}>
              Prioridade {PRIO_LABEL[insight.prioridade].toLowerCase()}
            </span>
            <TooltipProvider delayDuration={150}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-white/70 cursor-help">
                    <Info className="h-3 w-3" />
                    Confiança {confidenceLabel(insight.confianca)} · {insight.confianca}%
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top" className="max-w-xs text-xs">
                  {confMotivo ?? "Baseado nos dados mais recentes analisados pelo Copilot."}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
          <h3 className="mt-3 text-lg font-semibold text-white">{insight.titulo}</h3>
          {insight.descricao && <p className="mt-1 text-sm text-white/75 leading-relaxed">{insight.descricao}</p>}

          {(justificativa || resultado) && (
            <div className="mt-3 space-y-1.5 rounded-lg border border-white/5 bg-white/[0.03] px-3 py-2 text-xs text-white/70">
              {justificativa && (
                <div><span className="text-white/50">Por que estou recomendando: </span>{justificativa}</div>
              )}
              {resultado && (
                <div><span className="text-white/50">Resultado esperado: </span>{resultado}</div>
              )}
            </div>
          )}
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
        {others.map((a, i) => {
          // Renomeia botões humanizados vindos de dados antigos
          const label = a.kind === "dismiss" ? "Dispensar"
            : a.kind === "complete" ? "Executado"
            : a.label;
          return (
            <Button key={i} size="sm" variant="outline"
              className="border-white/15 bg-transparent text-white hover:bg-white/10"
              onClick={() => {
                if (a.kind === "open_url" && a.target?.startsWith("/")) nav(a.target);
                else onAction(insight, a);
              }}>
              {a.kind === "dismiss" && <X className="mr-1 h-4 w-4" />}
              {a.kind === "complete" && <Check className="mr-1 h-4 w-4" />}
              {label}
            </Button>
          );
        })}
      </div>
    </div>
  );
}
