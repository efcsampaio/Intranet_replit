// BestOpportunitiesPanel — "Atlas Conduz"
// Ranking somente com NAPs elegíveis (cache atlas_nap_eligibility).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sparkles, ArrowRight, ChevronRight, Flame, MapPin, RefreshCw, ShieldAlert, Loader2, Stethoscope,
} from "lucide-react";
import type { NapCommercialMetrics, NapEligibility } from "@/modules/atlas/providers/types";
import { useRadarProviders } from "@/modules/atlas/providers/RadarProvidersContext";
import { toast } from "sonner";
import { NapDiagnosticModal } from "./NapDiagnosticModal";

interface Props {
  naps: NapCommercialMetrics[];
  multiplicador: number;
  selectedPrefixo: string | null;
  onGoTo: (prefixo: string) => void;
  onNext: () => void;
}

const TICKET_MEDIO = 100;

const REASON_LABEL: Record<string, string> = {
  ok: "OK",
  nao_verificado: "Aguardando validação",
  sem_geolocalizacao: "Sem geolocalização",
  sem_enderecos: "Sem endereços conhecidos",
  sem_ruas_no_raio: "Sem ruas no raio",
  sem_ceps_descobertos: "Sem CEPs descobertos",
  falha_datastone: "Falha Data Stone",
  sem_leads: "Sem leads",
  somente_clientes_ativos: "Só clientes ativos",
  sem_candidatos_no_raio: "Sem candidatos no raio",
  erro_interno: "Erro na verificação",
};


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
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);
  const [diagPrefixo, setDiagPrefixo] = useState<string | null>(null);
  const [diagForce, setDiagForce] = useState(false);

  const openDiagnostic = useCallback((prefixo: string | null, force = false) => {
    setDiagPrefixo(prefixo);
    setDiagForce(force);
    setDiagOpen(true);
  }, []);

  const loadEligibility = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await napCommercial.listEligibility();
      const map = new Map<string, NapEligibility>();
      for (const r of rows) map.set(r.prefixo_nap, r);
      setEligMap(map);
    } catch (e: any) {
      console.error("[eligibility] load", e);
    } finally {
      setLoading(false);
    }
  }, [napCommercial]);

  useEffect(() => { loadEligibility(); }, [loadEligibility]);

  const rescan = useCallback(async () => {
    setScanning(true);
    try {
      const { results, count } = await napCommercial.scanEligibility({ batch: true, limit: 10, max_age_hours: 24 });
      // Merge inline p/ refletir imediatamente (sem esperar re-fetch).
      setEligMap((prev) => {
        const next = new Map(prev);
        for (const r of results ?? []) next.set(r.prefixo_nap, r);
        return next;
      });
      const okCount = (results ?? []).filter((r) => r.eligible).length;
      toast.success(`${count} NAPs revalidadas · ${okCount} elegíveis`);
    } catch (e: any) {
      toast.error("Falha ao revalidar", { description: String(e?.message ?? e) });
    } finally {
      setScanning(false);
      // Refresh assíncrono do cache completo (não bloqueia UX)
      loadEligibility();
    }
  }, [napCommercial, loadEligibility]);

  // Auto-scan apenas UMA vez por sessão quando o cache está muito raso.
  const autoScanRef = useRef(false);
  useEffect(() => {
    if (loading || scanning || autoScanRef.current) return;
    if (naps.length === 0) return;
    const napsComLivres = naps.filter((n) => n.livres > 0);
    if (napsComLivres.length < 3) return;
    const napsCacheadas = napsComLivres.filter((n) => eligMap.has(n.prefixo_nap));
    const cobertura = napsCacheadas.length / napsComLivres.length;
    if (cobertura < 0.3) {
      autoScanRef.current = true;
      rescan();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [naps.length, eligMap.size, loading, scanning]);


  const { elegiveis, semEnderecos, semLeads, comErro, descartadas, pendentes } = useMemo(() => {
    let elegiveis = 0, semEnderecos = 0, semLeads = 0, comErro = 0, descartadas = 0, pendentes = 0;
    for (const n of naps) {
      const e = eligMap.get(n.prefixo_nap);
      if (!e) { pendentes++; continue; }
      if (e.eligible) { elegiveis++; continue; }
      descartadas++;
      if (e.reason === "sem_enderecos") semEnderecos++;
      else if (e.reason === "sem_leads" || e.reason === "sem_candidatos_no_raio" || e.reason === "somente_clientes_ativos") semLeads++;
      else if (e.reason === "falha_datastone" || e.reason === "erro_interno") comErro++;
      else if (e.reason === "sem_geolocalizacao") semEnderecos++;
    }
    return { elegiveis, semEnderecos, semLeads, comErro, descartadas, pendentes };
  }, [naps, eligMap]);

  const ranked = useMemo(() => {
    // Fonte única de verdade: só NAPs com cobertura oficial cadastrada em
    // public.naps (logradouro_base + num_min + num_max). Mesma base que o
    // modal do Mapa Leve exibe. Elegibilidade (Data Stone/legado) fica
    // apenas como sinal informativo, não filtra o ranking.
    return [...naps]
      .filter((n) => n.has_official_coverage)
      .sort((a, b) => b.score - a.score || b.livres - a.livres);
  }, [naps]);

  const inelegiveis = useMemo(() => {
    return naps
      .map((n) => ({ nap: n, elig: eligMap.get(n.prefixo_nap) }))
      .filter((x) => x.elig && !x.elig.eligible)
      .slice(0, 8);
  }, [naps, eligMap]);

  return (
    <Card className="bg-slate-900/70 border-white/10 backdrop-blur h-full flex flex-col overflow-hidden">
      <div className="px-4 py-3 border-b border-white/10 flex items-center gap-2.5">
        <div className="h-8 w-8 rounded-lg bg-fuchsia-500/10 border border-fuchsia-500/30 flex items-center justify-center">
          <Sparkles className="h-4 w-4 text-fuchsia-300" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[10px] uppercase tracking-widest text-fuchsia-300/80 font-medium">Atlas Conduz</div>
          <div className="text-sm font-semibold text-slate-100 leading-tight">Melhores Oportunidades</div>
        </div>
        <Button
          size="sm" variant="outline"
          onClick={() => openDiagnostic(null, true)}
          className="h-7 px-2 border-white/15 bg-slate-800/60 text-cyan-200 hover:bg-slate-700/80 hover:text-white text-[10px]"
          title="Forçar diagnóstico de uma NAP específica"
        >
          <Stethoscope className="h-3 w-3" />
        </Button>
        <Button
          size="sm" variant="outline"
          onClick={rescan} disabled={scanning}
          className="h-7 px-2 border-white/15 bg-slate-800/60 text-slate-200 hover:bg-slate-700/80 hover:text-white text-[10px]"
          title="Revalidar elegibilidade das NAPs"
        >
          {scanning ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
        </Button>
      </div>

      {/* Painel técnico */}
      <div className="px-3 py-2 border-b border-white/5 bg-slate-950/40">
        <div className="grid grid-cols-3 gap-1.5 text-[10px]">
          <TechStat label="Elegíveis" value={elegiveis} color="text-emerald-300" />
          <TechStat label="Sem endereços" value={semEnderecos} color="text-amber-300" />
          <TechStat label="Sem leads" value={semLeads} color="text-orange-300" />
          <TechStat label="Erro consulta" value={comErro} color="text-red-300" />
          <TechStat label="Descartadas" value={descartadas} color="text-slate-400" />
          <TechStat label="Pendentes" value={pendentes} color="text-slate-500" />
        </div>
      </div>

      <ScrollArea className="flex-1 min-h-0">
        <div className="p-3 space-y-3">
          {ranked.length === 0 && (
            <div className="text-xs text-slate-500 italic p-6 text-center space-y-2">
              <div>Nenhuma NAP elegível no momento.</div>
              {pendentes > 0 && (
                <div className="text-[10px] text-slate-600">
                  {pendentes} NAP(s) aguardando validação — clique em <RefreshCw className="inline h-3 w-3" /> para revalidar.
                </div>
              )}
            </div>
          )}
          {ranked.map((n, i) => {
            const active = n.prefixo_nap === selectedPrefixo;
            const isTop = i === 0;
            const elig = eligMap.get(n.prefixo_nap);
            const filaEstim = elig?.opportunities_count ?? (n.livres * multiplicador);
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
                {isTop ? (
                  <div className="flex items-center gap-1.5 mb-2.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                    <Flame className="h-3 w-3" /> Recomendação nº 1
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 mb-2.5 text-[10px] font-mono text-slate-500">#{i + 1}</div>
                )}

                <div className="text-base font-bold text-slate-50 leading-tight mb-1">{n.nome_exibido}</div>
                {n.bairro && (
                  <div className="flex items-center gap-1 text-xs text-slate-400 mb-3">
                    <MapPin className="h-3 w-3" /> {n.bairro}
                  </div>
                )}

                <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-3 py-2.5 mb-2.5">
                  <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-emerald-300/90 font-medium">
                    💰 Receita potencial
                  </div>
                  <div className="text-xl font-bold text-emerald-300 tabular-nums leading-tight mt-0.5">
                    {fmtBRL(receita)}<span className="text-xs font-normal text-emerald-400/70 ml-1">/mês</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 mb-2.5">
                  <div className="rounded-lg bg-slate-900/70 border border-white/10 px-3 py-2">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400">🟢 Portas livres</div>
                    <div className="text-lg font-bold text-slate-50 tabular-nums leading-tight">{n.livres}</div>
                  </div>
                  <div className="rounded-lg bg-slate-900/70 border border-white/10 px-3 py-2">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400">👥 Oportunidades</div>
                    <div className="text-lg font-bold text-slate-50 tabular-nums leading-tight">{filaEstim}</div>
                  </div>
                </div>

                <div className="flex items-center justify-between mb-3 px-1">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">⭐ Score Comercial</div>
                  <div
                    className="text-sm font-bold tabular-nums px-2 py-0.5 rounded-md"
                    style={{
                      color: scoreColor(n.score),
                      backgroundColor: `${scoreColor(n.score)}20`,
                      border: `1px solid ${scoreColor(n.score)}40`,
                    }}
                  >{n.score}</div>
                </div>

                <div className="flex gap-2">
                  <Button
                    size="sm" onClick={() => onGoTo(n.prefixo_nap)}
                    className="flex-1 h-9 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs shadow-[0_4px_12px_rgba(16,185,129,0.35)]"
                  >
                    Ver oportunidade <ArrowRight className="h-3.5 w-3.5 ml-1.5" />
                  </Button>
                  <Button
                    size="sm" variant="outline" onClick={onNext}
                    className="h-9 px-3 border-white/15 bg-slate-800/60 text-slate-200 hover:bg-slate-700/80 hover:text-white hover:border-white/25 text-xs"
                  >
                    Próxima <ChevronRight className="h-3.5 w-3.5 ml-0.5" />
                  </Button>
                </div>
              </div>
            );
          })}

          {inelegiveis.length > 0 && (
            <details className="mt-4 rounded-lg border border-white/5 bg-slate-950/40 p-2 text-[11px] text-slate-400">
              <summary className="cursor-pointer flex items-center gap-1.5 text-slate-300">
                <ShieldAlert className="h-3 w-3 text-amber-400" />
                NAPs descartadas ({inelegiveis.length})
              </summary>
              <ul className="mt-2 space-y-1">
                {inelegiveis.map(({ nap, elig }) => (
                  <li key={nap.prefixo_nap} className="flex items-center justify-between gap-2">
                    <span className="truncate flex-1">{nap.nome_exibido}</span>
                    <span className="text-slate-500 shrink-0">{REASON_LABEL[elig!.reason] ?? elig!.reason}</span>
                    <button
                      type="button"
                      onClick={() => openDiagnostic(nap.prefixo_nap, false)}
                      className="shrink-0 flex items-center gap-1 rounded-md border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 text-[10px] text-cyan-200 hover:bg-cyan-500/20 hover:text-cyan-100"
                      title="Ver diagnóstico completo"
                    >
                      <Stethoscope className="h-2.5 w-2.5" /> Ver diagnóstico
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </ScrollArea>

      <div className="px-4 py-2 border-t border-white/5 text-[10px] text-slate-500 text-center">
        Só NAPs com cobertura oficial (public.naps) · ticket estimado R$ {TICKET_MEDIO}/mês
      </div>

      <NapDiagnosticModal
        open={diagOpen}
        onOpenChange={setDiagOpen}
        initialPrefixo={diagForce ? null : diagPrefixo}
        allowForce={diagForce || !diagPrefixo}
      />
    </Card>
  );
}

function TechStat({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="rounded-md border border-white/5 bg-slate-900/50 px-2 py-1">
      <div className="text-slate-500 leading-tight">{label}</div>
      <div className={`text-sm font-bold tabular-nums leading-tight ${color}`}>{value}</div>
    </div>
  );
}
