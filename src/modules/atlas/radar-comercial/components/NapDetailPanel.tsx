// NapDetailPanel — drawer lateral com métricas da NAP.
// Atlas Native: fluxo principal usa cobertura oficial (NativeOpportunityPanel).
// Fluxo antigo por raio/OSM/ViaCEP fica colapsado em "Ferramentas técnicas".
import { useEffect, useState } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Loader2, MapPin, Radar, Zap, Users, UserX, Target, Music, Wrench, ShieldCheck } from "lucide-react";
import { useRadarProviders } from "@/modules/atlas";
import type { NapCommercialMetrics, NapOpportunitiesResponse } from "@/modules/atlas/providers/types";
import { analyzeCapacity } from "@/modules/atlas/services/NapCapacityAnalyzer";
import { OccupancyQueue } from "./OccupancyQueue";
import { NativeOpportunityPanel } from "./NativeOpportunityPanel";
import { MaestroProvidersProvider } from "@/modules/atlas/maestro/providers/MaestroProvidersContext";
import { CampaignCreatorDialog } from "@/modules/atlas/maestro/components/CampaignCreatorDialog";
import { useNavigate } from "react-router-dom";
import { isNativeCoverageEnabled } from "@/modules/atlas/config/atlasFlags";

interface Props {
  prefixo: string | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  raio_m: number;
  multiplicador: number;
  onCentralizar?: (lat: number, lng: number) => void;
}

export function NapDetailPanel({ prefixo, open, onOpenChange, raio_m, multiplicador, onCentralizar }: Props) {
  const { napCommercial } = useRadarProviders();
  const [nap, setNap] = useState<NapCommercialMetrics | null>(null);
  const [oppLoading, setOppLoading] = useState(false);
  const [opp, setOpp] = useState<NapOpportunitiesResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [creatorOpen, setCreatorOpen] = useState(false);
  const navigate = useNavigate();
  const nativeMode = isNativeCoverageEnabled();

  useEffect(() => {
    if (!prefixo || !open) return;
    setNap(null); setOpp(null); setErr(null);
    napCommercial.listNapsWithMetrics()
      .then((rows) => setNap(rows.find((r) => r.prefixo_nap === prefixo) ?? null))
      .catch((e) => setErr(String(e?.message ?? e)));
  }, [prefixo, open, napCommercial]);

  const carregarOportunidades = async () => {
    if (!prefixo) return;
    setOppLoading(true); setErr(null);
    try {
      const r = await napCommercial.getNapOpportunities({ prefixo_nap: prefixo, raio_m, multiplicador });
      setOpp(r);
    } catch (e: any) {
      setErr(String(e?.message ?? e));
    } finally {
      setOppLoading(false);
    }
  };

  const cap = nap ? analyzeCapacity(nap) : null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-md bg-slate-950 border-l border-white/10 text-slate-100 overflow-y-auto">
        <SheetHeader className="pb-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-md bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center">
              <Radar className="h-4 w-4 text-cyan-300" />
            </div>
            <div className="flex-1">
              <SheetTitle className="text-slate-100 text-base">{nap?.nome_exibido ?? prefixo}</SheetTitle>
              <SheetDescription className="text-slate-400 text-xs">
                {nap?.bairro ?? "Detalhes da NAP"}
              </SheetDescription>
            </div>
            {nap && (
              <Badge
                className="text-white border-0"
                style={{ backgroundColor: cap?.cor ?? "#6b7280" }}
              >
                Score {nap.score}
              </Badge>
            )}
          </div>
        </SheetHeader>

        {err && <div className="mt-3 text-xs text-red-400">{err}</div>}
        {!nap && !err && (
          <div className="py-8 flex items-center justify-center text-slate-500 text-xs">
            <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Carregando NAP…
          </div>
        )}

        {nap && (
          <div className="space-y-4 py-4">
            <div>
              <div className="flex justify-between text-xs text-slate-400 mb-1">
                <span>Ocupação</span>
                <span>{nap.ocupados}/{nap.capacidade} · {nap.ocupacao_pct?.toFixed(1) ?? "?"}%</span>
              </div>
              <Progress value={nap.ocupacao_pct ?? 0} className="h-2 bg-slate-800" />
              <div className="text-[10px] text-slate-500 mt-1">{cap?.label}</div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Metric icon={<Zap className="h-3 w-3" />} label="Portas livres" value={nap.livres} color="text-cyan-300" />
              <Metric icon={<Target className="h-3 w-3" />} label="Score" value={nap.score} color="text-emerald-300" />
              <Metric icon={<Users className="h-3 w-3" />} label="Ativos" value={nap.ocupados} color="text-slate-200" />
              <Metric icon={<UserX className="h-3 w-3" />} label="Canc. 12m" value={nap.cancelados_prox_12m} color="text-amber-300" />
              {opp && (
                <>
                  <Metric icon={<Target className="h-3 w-3" />} label="Fila" value={opp.opportunities.length} color="text-fuchsia-300" />
                  <Metric icon={<MapPin className="h-3 w-3" />} label="Descartes" value={opp.stats.fora_cobertura + opp.stats.ja_clientes} color="text-slate-400" />
                </>
              )}
            </div>

            {nativeMode && nap && (
              <div className="rounded-md border border-emerald-500/30 bg-emerald-500/5 px-2 py-1.5 flex items-center gap-2 text-[11px] text-emerald-200">
                <ShieldCheck className="h-3 w-3" />
                {nap.has_official_coverage
                  ? "Cobertura oficial K2 disponível para esta NAP."
                  : "Sem cobertura oficial cadastrada — ranking priorizará outras NAPs."}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={!opp || opp.opportunities.length === 0}
                onClick={() => setCreatorOpen(true)}
                className="h-8 bg-fuchsia-500 text-white hover:bg-fuchsia-400 disabled:opacity-40"
              >
                <Music className="h-3 w-3 mr-2" /> Criar campanha
              </Button>
              <Button size="sm" variant="outline" className="h-8 border-white/15 bg-slate-800/60 text-slate-100 hover:bg-slate-700/80 hover:text-white hover:border-white/25"
                onClick={() => onCentralizar?.(nap.lat, nap.lng)}>
                <MapPin className="h-3 w-3 mr-2" /> Centralizar
              </Button>
            </div>

            {/* Fluxo principal: Atlas Native. */}
            {prefixo && nativeMode && <NativeOpportunityPanel prefixo={prefixo} />}

            {/* Ferramentas técnicas (fluxo legado por raio) — colapsado. */}
            <details className="pt-2 border-t border-white/5 group">
              <summary className="text-[11px] uppercase tracking-wider text-slate-400 flex items-center gap-1 cursor-pointer select-none hover:text-slate-200">
                <Wrench className="h-3 w-3" /> Ferramentas técnicas · Fluxo legado (raio · OSM · ViaCEP)
              </summary>
              <div className="mt-3 space-y-3">
                <div className="text-[10px] text-amber-300/80 italic">
                  Uso técnico/fallback. Não use como fonte primária de oportunidades.
                </div>
                <Button size="sm" onClick={carregarOportunidades} disabled={oppLoading} className="h-7 bg-slate-700 text-slate-100 hover:bg-slate-600 text-xs">
                  {oppLoading ? <Loader2 className="h-3 w-3 mr-2 animate-spin" /> : <Zap className="h-3 w-3 mr-2" />}
                  Ver oportunidades (raio legado)
                </Button>
                {opp && (
                  <div className="pt-2 border-t border-white/5">
                    <div className="text-xs uppercase tracking-wider text-slate-400 mb-2">
                      Fila legada · raio {opp.stats.raio_m}m · limite {opp.stats.limite_fila ?? "—"}
                    </div>
                    <OccupancyQueue items={opp.opportunities} />
                    {opp.opportunities.length === 0 && (
                      <div className="text-xs text-slate-500 italic mt-2">
                        Nenhuma oportunidade encontrada dentro do raio ({opp.stats.motivo ?? "sem candidatos"}).
                      </div>
                    )}
                  </div>
                )}
                {!nativeMode && prefixo && <NativeOpportunityPanel prefixo={prefixo} />}
              </div>
            </details>
          </div>
        )}
      </SheetContent>
      {opp && (
        <MaestroProvidersProvider>
          <CampaignCreatorDialog
            open={creatorOpen}
            onOpenChange={setCreatorOpen}
            sourceNapId={prefixo}
            opportunities={opp.opportunities.map((o) => ({
              address_key: o.address_key,
              logradouro: o.logradouro, numero: o.numero, bairro: o.bairro,
              cidade: o.cidade, uf: o.uf, cep: o.cep,
              latitude: o.latitude, longitude: o.longitude, score: o.score,
            }))}
            onCreated={(id) => navigate(`/atlas/maestro?campaign=${id}`)}
          />
        </MaestroProvidersProvider>
      )}
    </Sheet>
  );
}

function Metric({ icon, label, value, color }: { icon: React.ReactNode; label: string; value: number | string; color: string }) {
  return (
    <div className="rounded-md border border-white/10 bg-slate-900/60 p-2">
      <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-slate-400">{icon} {label}</div>
      <div className={`text-lg font-semibold ${color}`}>{value}</div>
    </div>
  );
}
