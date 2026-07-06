// NativeOpportunityPanel — Fila gerada pela Atlas Native Coverage Engine.
// Consome apenas as interfaces do módulo coverage (sem tocar em IXC/Data Stone diretamente).
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2, Sparkles, Phone, Home } from "lucide-react";
import {
  createDefaultCoverageProviders,
  type OpportunityResult,
} from "@/modules/atlas/coverage";
import { useRadarProviders } from "@/modules/atlas";

interface Props {
  prefixo: string;
}

export function NativeOpportunityPanel({ prefixo }: Props) {
  const { tenantId } = useRadarProviders();
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<OpportunityResult | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function run() {
    setLoading(true);
    setErr(null);
    setResult(null);
    try {
      const { builder } = createDefaultCoverageProviders(tenantId);
      const r = await builder.buildForNap(prefixo);
      setResult(r);
    } catch (e: any) {
      setErr(String(e?.message ?? e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="pt-3 border-t border-white/5">
      <div className="flex items-center justify-between mb-2">
        <div className="text-xs uppercase tracking-wider text-slate-400 flex items-center gap-1">
          <Sparkles className="h-3 w-3 text-fuchsia-300" /> Atlas Native · Cobertura Oficial
        </div>
        <Button
          size="sm"
          onClick={run}
          disabled={loading}
          className="h-7 bg-fuchsia-500/90 hover:bg-fuchsia-400 text-white text-xs"
        >
          {loading ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <Sparkles className="h-3 w-3 mr-1" />}
          Gerar fila nativa
        </Button>
      </div>

      {err && <div className="text-xs text-red-400 mb-2">{err}</div>}

      {result && (
        <>
          <div className="grid grid-cols-3 gap-2 mb-3 text-[10px]">
            <Stat label="Ruas" value={result.stats.ruas_cobertas} />
            <Stat label="Imóveis" value={result.total_imoveis} />
            <Stat label="Oportunidades" value={result.oportunidades.length} accent />
            <Stat label="Enriquecidos" value={result.stats.enriquecidos} />
            <Stat label="Sem dados" value={result.stats.sem_dados} muted />
            <Stat label="Desc. ativos" value={result.stats.descartados_ativos} muted />
          </div>

          {result.stats.ruas_cobertas === 0 && (
            <div className="text-xs text-amber-300 italic">
              Sem cobertura oficial cadastrada para esta NAP. Cadastre faixas de numeração em Admin → Cobertura.
            </div>
          )}

          <div className="space-y-1 max-h-72 overflow-y-auto">
            {result.oportunidades.slice(0, 30).map((o) => (
              <div key={o.address_key} className="rounded border border-white/10 bg-slate-900/60 p-2 text-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1 text-slate-200 truncate">
                    <Home className="h-3 w-3 text-cyan-300 shrink-0" />
                    <span className="truncate">{o.rua}, {o.numero}</span>
                  </div>
                  <Badge className="bg-emerald-500/20 text-emerald-200 border-emerald-500/30 text-[10px]">
                    {o.score}
                  </Badge>
                </div>
                <div className="flex items-center justify-between mt-1 text-[10px] text-slate-400">
                  <span className="truncate">
                    {o.nome ?? <span className="italic text-slate-500">sem enriquecimento</span>}
                  </span>
                  {o.telefone && (
                    <span className="flex items-center gap-1 text-cyan-300">
                      <Phone className="h-3 w-3" /> {o.telefone}
                    </span>
                  )}
                </div>
                {o.status_cliente !== "novo" && (
                  <div className="mt-1 text-[10px] text-amber-300">
                    {o.status_cliente === "cancelado" ? "Ex-cliente" : "Já impactado"}
                  </div>
                )}
              </div>
            ))}
            {result.oportunidades.length === 0 && result.stats.ruas_cobertas > 0 && (
              <div className="text-xs text-slate-500 italic">
                Nenhuma oportunidade após filtragem de clientes ativos.
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, accent, muted }: { label: string; value: number; accent?: boolean; muted?: boolean }) {
  return (
    <div className="rounded border border-white/10 bg-slate-900/60 px-2 py-1">
      <div className="text-slate-500 uppercase tracking-wider">{label}</div>
      <div className={
        accent ? "text-fuchsia-300 font-semibold text-base"
        : muted ? "text-slate-400 text-base"
        : "text-slate-100 font-semibold text-base"
      }>{value}</div>
    </div>
  );
}
