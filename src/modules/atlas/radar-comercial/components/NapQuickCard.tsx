// NapQuickCard — resumo compacto (sidebar direita) da NAP atualmente
// selecionada no mapa. Mostra métricas contextuais e leva ao detalhe
// completo (Sheet) via botão "Abrir oportunidades".
import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { CheckCircle2, XCircle, MapPin, Radar as RadarIcon, ArrowRight, Loader2 } from "lucide-react";
import type { NapCommercialMetrics, NapEligibility } from "@/modules/atlas/providers/types";
import { useRadarProviders } from "@/modules/atlas/providers/RadarProvidersContext";

interface Props {
  nap: NapCommercialMetrics;
  onOpenDetail: () => void;
}

export function NapQuickCard({ nap, onOpenDetail }: Props) {
  const { napCommercial } = useRadarProviders();
  const [elig, setElig] = useState<NapEligibility | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setElig(null);
    napCommercial
      .listEligibility()
      .then((rows) => {
        if (!alive) return;
        setElig(rows.find((r) => r.prefixo_nap === nap.prefixo_nap) ?? null);
      })
      .catch(() => alive && setElig(null))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [nap.prefixo_nap, napCommercial]);

  const ocupacao = Math.round(nap.ocupacao_pct ?? 0);
  const eligible = elig?.eligible === true;
  const leads = elig?.opportunities_count ?? 0;

  return (
    <Card className="bg-slate-900/60 border-white/10 backdrop-blur p-4 space-y-4">
      <div className="flex items-start gap-3">
        <div className="h-10 w-10 rounded-lg bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center shrink-0">
          <RadarIcon className="h-5 w-5 text-cyan-300" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs uppercase tracking-widest text-slate-400">NAP selecionada</div>
          <div className="text-lg font-semibold text-slate-100 truncate">{nap.nome_exibido}</div>
          {nap.bairro && (
            <div className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
              <MapPin className="h-3 w-3" /> {nap.bairro}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-md bg-slate-950/50 border border-white/5 p-2">
          <div className="text-[10px] uppercase text-slate-400">Capacidade</div>
          <div className="text-base font-semibold text-slate-100">{nap.capacidade}</div>
        </div>
        <div className="rounded-md bg-slate-950/50 border border-white/5 p-2">
          <div className="text-[10px] uppercase text-slate-400">Ativos</div>
          <div className="text-base font-semibold text-slate-100">{nap.ocupados}</div>
        </div>
        <div className="rounded-md bg-slate-950/50 border border-white/5 p-2">
          <div className="text-[10px] uppercase text-slate-400">Livres</div>
          <div className="text-base font-semibold text-emerald-300">{nap.livres}</div>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
          <span>Ocupação</span>
          <span>{ocupacao}%</span>
        </div>
        <Progress value={ocupacao} className="h-1.5" />
      </div>

      <div className="pt-2 border-t border-white/5">
        {loading ? (
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Loader2 className="h-3 w-3 animate-spin" /> Verificando elegibilidade…
          </div>
        ) : eligible ? (
          <div className="space-y-2">
            <Badge className="bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/20">
              <CheckCircle2 className="h-3 w-3 mr-1" /> Elegível para venda
            </Badge>
            <div className="flex items-baseline gap-2">
              <span className={`text-2xl font-bold ${leads > 0 ? "text-sky-300" : "text-slate-500"}`}>
                {leads}
              </span>
              <span className="text-xs text-slate-400">leads encontrados</span>
            </div>
          </div>
        ) : elig ? (
          <div className="space-y-2">
            <Badge variant="outline" className="border-rose-500/40 text-rose-300">
              <XCircle className="h-3 w-3 mr-1" /> Não elegível
            </Badge>
            <div className="text-xs text-slate-400">{elig.reason ?? "—"}</div>
          </div>
        ) : (
          <div className="text-xs text-slate-400">Sem verificação de elegibilidade ainda.</div>
        )}
      </div>

      <Button onClick={onOpenDetail} className="w-full bg-sky-500/90 hover:bg-sky-500 text-white">
        Abrir oportunidades <ArrowRight className="h-4 w-4 ml-1" />
      </Button>
    </Card>
  );
}
