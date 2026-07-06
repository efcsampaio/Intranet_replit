// BestOpportunitiesPanel — "Atlas Conduz" (Sprint UX 2)
// GPS comercial: leitura em 2s → melhor NAP, receita, portas, oportunidades.
import { useMemo } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sparkles, ArrowRight, ChevronRight, Flame, MapPin } from "lucide-react";
import type { NapCommercialMetrics } from "@/modules/atlas/providers/types";

interface Props {
  naps: NapCommercialMetrics[];
  multiplicador: number;
  selectedPrefixo: string | null;
  onGoTo: (prefixo: string) => void;
  onNext: () => void;
}

const TICKET_MEDIO = 100; // R$/mês

function fmtBRL(v: number): string {
  if (!v) return "R$ 0";
  return `R$ ${v.toLocaleString("pt-BR")}`;
}

function scoreColor(s: number): string {
  if (s >= 80) return "#22c55e";
  if (s >= 60) return "#84cc16";
  if (s >= 40) return "#eab308";
  if (s >= 20) return "#f97316";
  return "#6b7280";
}

export function BestOpportunitiesPanel({
  naps, multiplicador, selectedPrefixo, onGoTo, onNext,
}: Props) {
  const ranked = useMemo(
    () => [...naps].sort((a, b) => b.score - a.score || b.livres - a.livres),
    [naps]
  );

  return (
    <Card className="bg-slate-900/70 border-white/10 backdrop-blur h-full flex flex-col overflow-hidden">
      {/* Cabeçalho */}
      <div className="px-4 py-3 border-b border-white/10 flex items-center gap-2.5">
        <div className="h-8 w-8 rounded-lg bg-fuchsia-500/10 border border-fuchsia-500/30 flex items-center justify-center">
          <Sparkles className="h-4 w-4 text-fuchsia-300" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[10px] uppercase tracking-widest text-fuchsia-300/80 font-medium">
            Atlas Conduz
          </div>
          <div className="text-sm font-semibold text-slate-100 leading-tight">
            Melhores Oportunidades
          </div>
        </div>
        <div className="text-[10px] text-slate-400 font-mono">
          {ranked.length} NAPs
        </div>
      </div>

      <ScrollArea className="flex-1 min-h-0">
        <div className="p-3 space-y-3">
          {ranked.length === 0 && (
            <div className="text-xs text-slate-500 italic p-6 text-center">
              Nenhuma NAP atende aos filtros atuais.
            </div>
          )}
          {ranked.map((n, i) => {
            const active = n.prefixo_nap === selectedPrefixo;
            const isTop = i === 0;
            const filaEstim = n.livres * multiplicador;
            const receita = n.livres * TICKET_MEDIO;

            return (
              <div
                key={n.prefixo_nap}
                className={[
                  "rounded-xl border p-4 transition-all",
                  isTop
                    ? "bg-gradient-to-br from-emerald-500/10 via-slate-900/60 to-slate-950/80 border-emerald-500/40 shadow-[0_0_24px_rgba(16,185,129,0.15)]"
                    : active
                      ? "bg-cyan-500/10 border-cyan-500/40 ring-1 ring-cyan-500/30"
                      : "bg-slate-950/50 border-white/10 hover:bg-slate-900/60 hover:border-white/20",
                ].join(" ")}
              >
                {/* Selo topo */}
                {isTop ? (
                  <div className="flex items-center gap-1.5 mb-2.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                    <Flame className="h-3 w-3" />
                    Recomendação nº 1
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 mb-2.5 text-[10px] font-mono text-slate-500">
                    #{i + 1}
                  </div>
                )}

                {/* 1. Nome da NAP */}
                <div className="text-base font-bold text-slate-50 leading-tight mb-1">
                  {n.nome_exibido}
                </div>
                {n.bairro && (
                  <div className="flex items-center gap-1 text-xs text-slate-400 mb-3">
                    <MapPin className="h-3 w-3" /> {n.bairro}
                  </div>
                )}

                {/* 2. Receita potencial — hero metric */}
                <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-3 py-2.5 mb-2.5">
                  <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-emerald-300/90 font-medium">
                    💰 Receita potencial
                  </div>
                  <div className="text-xl font-bold text-emerald-300 tabular-nums leading-tight mt-0.5">
                    {fmtBRL(receita)}
                    <span className="text-xs font-normal text-emerald-400/70 ml-1">/mês</span>
                  </div>
                </div>

                {/* 3+4. Portas / Oportunidades */}
                <div className="grid grid-cols-2 gap-2 mb-2.5">
                  <div className="rounded-lg bg-slate-900/70 border border-white/10 px-3 py-2">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      🟢 Portas livres
                    </div>
                    <div className="text-lg font-bold text-slate-50 tabular-nums leading-tight">
                      {n.livres}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-900/70 border border-white/10 px-3 py-2">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      👥 Oportunidades
                    </div>
                    <div className="text-lg font-bold text-slate-50 tabular-nums leading-tight">
                      {filaEstim}
                    </div>
                  </div>
                </div>

                {/* 5. Score */}
                <div className="flex items-center justify-between mb-3 px-1">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                    ⭐ Score Comercial
                  </div>
                  <div
                    className="text-sm font-bold tabular-nums px-2 py-0.5 rounded-md"
                    style={{
                      color: scoreColor(n.score),
                      backgroundColor: `${scoreColor(n.score)}20`,
                      border: `1px solid ${scoreColor(n.score)}40`,
                    }}
                  >
                    {n.score}
                  </div>
                </div>

                {/* 6. Botões */}
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={() => onGoTo(n.prefixo_nap)}
                    className="flex-1 h-9 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs shadow-[0_4px_12px_rgba(16,185,129,0.35)] transition-all hover:shadow-[0_6px_16px_rgba(16,185,129,0.5)]"
                  >
                    Ver oportunidade
                    <ArrowRight className="h-3.5 w-3.5 ml-1.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={onNext}
                    className="h-9 px-3 border-white/15 bg-slate-800/60 text-slate-200 hover:bg-slate-700/80 hover:text-white hover:border-white/25 text-xs"
                  >
                    Próxima
                    <ChevronRight className="h-3.5 w-3.5 ml-0.5" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </ScrollArea>

      <div className="px-4 py-2 border-t border-white/5 text-[10px] text-slate-500 text-center">
        Ordenado por Score · ticket estimado R$ {TICKET_MEDIO}/mês
      </div>
    </Card>
  );
}
