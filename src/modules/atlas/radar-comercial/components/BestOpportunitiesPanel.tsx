// BestOpportunitiesPanel — ranking automático das NAPs por Score Comercial.
// Objetivo (Sprint UX): eliminar busca manual no mapa. O Atlas conduz a navegação.
import { useMemo } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sparkles, Target, Zap, ArrowRight, SkipForward } from "lucide-react";
import type { NapCommercialMetrics } from "@/modules/atlas/providers/types";

interface Props {
  naps: NapCommercialMetrics[];
  multiplicador: number;
  selectedPrefixo: string | null;
  onGoTo: (prefixo: string) => void;
  onNext: () => void;
}

const TICKET_MEDIO = 100; // R$/mês — estimativa (quando não houver preço real)

function fmtBRL(v: number): string {
  if (!v) return "—";
  return `R$ ${v.toLocaleString("pt-BR")}`;
}

function scoreColor(s: number): string {
  if (s >= 80) return "#22c55e";
  if (s >= 60) return "#84cc16";
  if (s >= 40) return "#eab308";
  if (s >= 20) return "#f97316";
  return "#6b7280";
}

export function BestOpportunitiesPanel({ naps, multiplicador, selectedPrefixo, onGoTo, onNext }: Props) {
  const ranked = useMemo(
    () => [...naps].sort((a, b) => b.score - a.score || b.livres - a.livres),
    [naps]
  );

  const hasNext = ranked.length > 1;

  return (
    <Card className="bg-slate-900/70 border-white/10 backdrop-blur h-full flex flex-col overflow-hidden">
      <div className="px-3 py-2.5 border-b border-white/10 flex items-center gap-2">
        <div className="h-7 w-7 rounded-md bg-fuchsia-500/10 border border-fuchsia-500/30 flex items-center justify-center">
          <Sparkles className="h-3.5 w-3.5 text-fuchsia-300" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[10px] uppercase tracking-widest text-slate-400">Atlas conduz</div>
          <div className="text-sm font-semibold text-slate-100 leading-tight">Melhores Oportunidades</div>
        </div>
        <Badge variant="outline" className="border-white/10 text-slate-300 text-[10px]">
          {ranked.length}
        </Badge>
      </div>

      <div className="p-2 border-b border-white/5">
        <Button
          size="sm"
          onClick={onNext}
          disabled={!hasNext}
          className="w-full h-8 bg-fuchsia-500 hover:bg-fuchsia-400 text-white disabled:opacity-40"
        >
          <SkipForward className="h-3.5 w-3.5 mr-2" />
          Próxima melhor oportunidade
        </Button>
      </div>

      <ScrollArea className="flex-1 min-h-0">
        <div className="p-2 space-y-2">
          {ranked.length === 0 && (
            <div className="text-xs text-slate-500 italic p-3 text-center">
              Nenhuma NAP atende aos filtros atuais.
            </div>
          )}
          {ranked.map((n, i) => {
            const active = n.prefixo_nap === selectedPrefixo;
            const filaEstim = n.livres * multiplicador;
            const receita = n.livres * TICKET_MEDIO;
            return (
              <div
                key={n.prefixo_nap}
                className={[
                  "rounded-md border p-2.5 transition-colors",
                  active
                    ? "bg-cyan-500/10 border-cyan-500/40 ring-1 ring-cyan-500/30"
                    : "bg-slate-950/40 border-white/5 hover:bg-slate-900/60 hover:border-white/10",
                ].join(" ")}
              >
                <div className="flex items-start gap-2">
                  <div className="text-[10px] font-mono text-slate-500 mt-0.5 w-5 tabular-nums">
                    #{i + 1}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-slate-100 truncate">
                        {n.nome_exibido}
                      </span>
                      <Badge
                        className="text-white border-0 h-4 text-[10px] px-1.5"
                        style={{ backgroundColor: scoreColor(n.score) }}
                      >
                        {n.score}
                      </Badge>
                    </div>
                    {n.bairro && (
                      <div className="text-[10px] text-slate-500 truncate">{n.bairro}</div>
                    )}

                    <div className="grid grid-cols-3 gap-1 mt-1.5 text-[10px]">
                      <Stat icon={<Zap className="h-2.5 w-2.5" />} label="Livres" value={String(n.livres)} tone="cyan" />
                      <Stat icon={<Target className="h-2.5 w-2.5" />} label="Fila est." value={String(filaEstim)} tone="fuchsia" />
                      <Stat label="Receita" value={fmtBRL(receita)} tone="emerald" />
                    </div>

                    <Button
                      size="sm"
                      variant={active ? "default" : "outline"}
                      onClick={() => onGoTo(n.prefixo_nap)}
                      className={[
                        "w-full h-7 mt-2 text-[11px]",
                        active
                          ? "bg-cyan-500 hover:bg-cyan-400 text-white"
                          : "border-white/10 text-slate-200 hover:bg-white/5",
                      ].join(" ")}
                    >
                      Ir para NAP <ArrowRight className="h-3 w-3 ml-1" />
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </ScrollArea>

      <div className="px-3 py-2 border-t border-white/5 text-[10px] text-slate-500">
        Ordenado por Score Comercial · ticket estimado R$ {TICKET_MEDIO}
      </div>
    </Card>
  );
}

function Stat({
  icon, label, value, tone,
}: { icon?: React.ReactNode; label: string; value: string; tone: "cyan" | "fuchsia" | "emerald" }) {
  const color =
    tone === "cyan" ? "text-cyan-300"
    : tone === "fuchsia" ? "text-fuchsia-300"
    : "text-emerald-300";
  return (
    <div className="rounded bg-slate-900/60 border border-white/5 px-1.5 py-1">
      <div className="flex items-center gap-0.5 text-[9px] uppercase tracking-wider text-slate-500">
        {icon} {label}
      </div>
      <div className={`text-xs font-semibold ${color} tabular-nums truncate`}>{value}</div>
    </div>
  );
}
