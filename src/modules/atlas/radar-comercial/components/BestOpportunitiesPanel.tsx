// BestOpportunitiesPanel — "Atlas Conduz"
// Lista operacional das NAPs com cobertura oficial (public.naps).
// Diagnósticos técnicos (contadores de elegibilidade, descartadas, etc.)
// vivem no AtlasTechPanel — este painel é 100% comercial.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sparkles, ArrowRight, ChevronRight, Flame, MapPin, Route } from "lucide-react";
import type { NapCommercialMetrics, NapEligibility } from "@/modules/atlas/providers/types";
import { useRadarProviders } from "@/modules/atlas/providers/RadarProvidersContext";
import {
  listCoverageMap,
  type NapCoverageSummary,
} from "@/modules/atlas/coverage/shared/NapDetailProvider";

interface Props {
  naps: NapCommercialMetrics[];
  multiplicador: number;
  selectedPrefixo: string | null;
  onGoTo: (prefixo: string) => void;
  onNext: () => void;
}

const TICKET_MEDIO = 100;

function fmtBRL(v: number) {
  if (!v) return "R$ 0";
  return `R$ ${v.toLocaleString("pt-BR")}`;
}
function scoreColor(s: number) {
  if (s >= 80) return "#22c55e";
  if (s >= 60) return "#84cc16";
  if (s >= 40) return "#eab308";
  if (s >= 20) return "#f97316";
  return "#6b7280";
}

export function BestOpportunitiesPanel({
  naps, multiplicador, selectedPrefixo, onGoTo, onNext,
}: Props) {
  const { napCommercial } = useRadarProviders();
  const [eligMap, setEligMap] = useState<Map<string, NapEligibility>>(new Map());
  const [coverage, setCoverage] = useState<Map<string, NapCoverageSummary>>(new Map());

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const rows = await napCommercial.listEligibility();
        if (!alive) return;
        const map = new Map<string, NapEligibility>();
        for (const r of rows) map.set(r.prefixo_nap, r);
        setEligMap(map);
      } catch (e) {
        console.error("[eligibility] load", e);
      }
    })();
    return () => { alive = false; };
  }, [napCommercial]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const m = await listCoverageMap();
        if (alive) setCoverage(m);
      } catch (e) {
        console.error("[coverage-map] load", e);
      }
    })();
    return () => { alive = false; };
  }, []);

  const ranked = useMemo(() => {
    return [...naps]
      .filter((n) => n.has_official_coverage)
      .sort((a, b) => b.score - a.score || b.livres - a.livres);
  }, [naps]);

  const handleGoTo = useCallback((prefixo: string) => onGoTo(prefixo), [onGoTo]);

  return (
    <Card className="bg-slate-900/70 border-white/10 backdrop-blur h-full flex flex-col overflow-hidden">
      <div className="px-4 py-3 border-b border-white/10 flex items-center gap-2.5">
        <div className="h-8 w-8 rounded-lg bg-fuchsia-500/10 border border-fuchsia-500/30 flex items-center justify-center">
          <Sparkles className="h-4 w-4 text-fuchsia-300" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[10px] uppercase tracking-widest text-fuchsia-300/80 font-medium">Atlas Conduz</div>
          <div className="text-sm font-semibold text-slate-100 leading-tight">
            Melhores oportunidades com cobertura oficial
          </div>
        </div>
        <div className="text-[10px] text-slate-400 tabular-nums shrink-0">
          {ranked.length} NAP{ranked.length === 1 ? "" : "s"}
        </div>
      </div>

      <ScrollArea className="flex-1 min-h-0">
        <div className="p-3 space-y-3">
          {ranked.length === 0 && (
            <div className="text-xs text-slate-400 italic p-8 text-center">
              Nenhuma NAP com cobertura oficial encontrada nos filtros atuais.
            </div>
          )}

          {ranked.map((n, i) => {
            const active = n.prefixo_nap === selectedPrefixo;
            const isTop = i === 0;
            const elig = eligMap.get(n.prefixo_nap);
            const filaEstim = elig?.opportunities_count ?? (n.livres * multiplicador);
            const receita = n.livres * TICKET_MEDIO;
            const cov = coverage.get(n.prefixo_nap);
            const faixa =
              cov?.num_min != null && cov?.num_max != null
                ? `${cov.num_min}–${cov.num_max}`
                : null;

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
                {isTop ? (
                  <div className="flex items-center gap-1.5 mb-2 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                    <Flame className="h-3 w-3" /> Recomendação nº 1
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 mb-2 text-[10px] font-mono text-slate-500">#{i + 1}</div>
                )}

                <div className="flex items-start justify-between gap-2 mb-1">
                  <div className="text-base font-bold text-slate-50 leading-tight">{n.nome_exibido}</div>
                  <div
                    className="text-xs font-bold tabular-nums px-2 py-0.5 rounded-md shrink-0"
                    style={{
                      color: scoreColor(n.score),
                      backgroundColor: `${scoreColor(n.score)}20`,
                      border: `1px solid ${scoreColor(n.score)}40`,
                    }}
                    title="Score comercial"
                  >{n.score}</div>
                </div>

                {n.bairro && (
                  <div className="flex items-center gap-1 text-xs text-slate-400 mb-2">
                    <MapPin className="h-3 w-3" /> {n.bairro}
                  </div>
                )}

                {cov?.logradouro_base && (
                  <div className="flex items-start gap-1.5 text-[11px] text-slate-300 mb-2.5 rounded-md bg-slate-900/60 border border-white/5 px-2 py-1.5">
                    <Route className="h-3 w-3 mt-0.5 text-cyan-300 shrink-0" />
                    <div className="min-w-0">
                      <span className="text-slate-100">{cov.logradouro_base}</span>
                      {faixa && <span className="text-slate-400"> · atende {faixa}</span>}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2 mb-3">
                  <MiniStat label="Portas livres" value={String(n.livres)} tone="slate" />
                  <MiniStat label="Oportunidades" value={String(filaEstim)} tone="slate" />
                  <MiniStat label="Receita/mês" value={fmtBRL(receita)} tone="emerald" />
                </div>

                <div className="flex gap-2">
                  <Button
                    size="sm" onClick={() => handleGoTo(n.prefixo_nap)}
                    className="flex-1 h-9 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs shadow-[0_4px_12px_rgba(16,185,129,0.35)]"
                  >
                    Ver oportunidade <ArrowRight className="h-3.5 w-3.5 ml-1.5" />
                  </Button>
                  {isTop && (
                    <Button
                      size="sm" variant="outline" onClick={onNext}
                      className="h-9 px-2.5 border-white/15 bg-slate-800/60 text-slate-300 hover:bg-slate-700/80 hover:text-white text-[11px]"
                      title="Pular para a próxima"
                    >
                      Próxima <ChevronRight className="h-3.5 w-3.5 ml-0.5" />
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </ScrollArea>

      <div className="px-4 py-2 border-t border-white/5 text-[10px] text-slate-500 text-center">
        Fonte: cobertura oficial K2 (public.naps) · ticket estimado R$ {TICKET_MEDIO}/mês
      </div>
    </Card>
  );
}

function MiniStat({ label, value, tone }: { label: string; value: string; tone: "slate" | "emerald" }) {
  const toneCls = tone === "emerald"
    ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-300"
    : "border-white/10 bg-slate-900/70 text-slate-50";
  return (
    <div className={`rounded-lg border px-2 py-1.5 ${toneCls}`}>
      <div className="text-[9px] uppercase tracking-wider text-slate-400 leading-tight">{label}</div>
      <div className="text-sm font-bold tabular-nums leading-tight mt-0.5">{value}</div>
    </div>
  );
}
