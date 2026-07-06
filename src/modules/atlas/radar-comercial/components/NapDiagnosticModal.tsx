// NapDiagnosticModal — mostra os stages retornados pela edge function
// atlas-nap-eligibility para uma NAP específica.
import { useCallback, useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, RefreshCw, Stethoscope, CheckCircle2, XCircle } from "lucide-react";
import { useRadarProviders } from "@/modules/atlas/providers/RadarProvidersContext";
import type { NapEligibility, NapEligibilityStages } from "@/modules/atlas/providers/types";
import { toast } from "sonner";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  initialPrefixo?: string | null;
  /** Se true, mostra input para forçar diagnóstico de uma NAP arbitrária. */
  allowForce?: boolean;
}

const REASON_LABEL: Record<string, string> = {
  ok: "OK — elegível",
  nao_verificado: "Aguardando validação",
  sem_geolocalizacao: "Sem geolocalização (lat/lng ausente)",
  sem_ruas_no_raio: "Nenhuma rua encontrada dentro do raio",
  sem_ceps_descobertos: "Nenhum CEP descoberto (installation_contacts + ViaCEP)",
  falha_datastone: "Falha na consulta Data Stone",
  sem_leads: "Data Stone respondeu, mas sem leads",
  somente_clientes_ativos: "Todos os leads já são clientes ativos",
  sem_candidatos_no_raio: "Leads existem mas fora do raio (300m)",
  erro_interno: "Erro interno na validação",
};

const STAGE_LABELS: Array<[keyof NapEligibilityStages, string]> = [
  ["streets_scanned", "Ruas varridas"],
  ["streets_in_radius", "Ruas dentro do raio"],
  ["ceps_from_installation", "CEPs de installation_contacts"],
  ["ceps_from_viacep", "CEPs descobertos via ViaCEP"],
  ["ceps_total_unique", "CEPs únicos totais"],
  ["datastone_calls", "Chamadas Data Stone"],
  ["datastone_ok", "Data Stone OK"],
  ["datastone_leads", "Leads retornados"],
  ["candidates_after_dedup", "Candidatos após dedup"],
  ["discarded_active_clients", "Descartados (cliente ativo)"],
  ["discarded_out_of_radius", "Descartados (fora do raio)"],
  ["final_opportunities", "Oportunidades finais"],
];

export function NapDiagnosticModal({ open, onOpenChange, initialPrefixo, allowForce }: Props) {
  const { napCommercial } = useRadarProviders();
  const [prefixo, setPrefixo] = useState<string>(initialPrefixo ?? "");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<NapEligibility | null>(null);

  useEffect(() => {
    if (open) {
      setPrefixo(initialPrefixo ?? "");
      setResult(null);
    }
  }, [open, initialPrefixo]);

  const run = useCallback(async (target?: string) => {
    const p = String(target ?? prefixo ?? "").trim();
    if (!p) {
      toast.error("Informe o prefixo da NAP");
      return;
    }
    setLoading(true);
    setResult(null);
    try {
      const { results } = await napCommercial.scanEligibility({ prefixo_nap: p });
      const r = results?.[0];
      if (!r) throw new Error("NAP não encontrada");
      setResult(r);
    } catch (e: any) {
      toast.error("Falha ao diagnosticar", { description: String(e?.message ?? e) });
    } finally {
      setLoading(false);
    }
  }, [napCommercial, prefixo]);

  // Auto-run quando abre com um prefixo pré-definido
  useEffect(() => {
    if (open && initialPrefixo) {
      run(initialPrefixo);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialPrefixo]);

  const stages = result?.stages;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg bg-slate-950 border-white/10 text-slate-100">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-slate-100">
            <Stethoscope className="h-4 w-4 text-cyan-300" />
            Diagnóstico de elegibilidade
          </DialogTitle>
          <DialogDescription className="text-slate-400 text-xs">
            Executa a edge function <code className="text-cyan-300">atlas-nap-eligibility</code> em modo single
            e mostra cada estágio do Address Discovery Engine.
          </DialogDescription>
        </DialogHeader>

        {allowForce && (
          <div className="flex gap-2">
            <Input
              placeholder="Prefixo da NAP (ex.: 1B01)"
              value={prefixo}
              onChange={(e) => setPrefixo(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") run(); }}
              className="bg-slate-900 border-white/10 text-slate-100 h-9"
              disabled={loading}
            />
            <Button
              size="sm" onClick={() => run()} disabled={loading || !prefixo.trim()}
              className="h-9 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold"
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              <span className="ml-1.5">Diagnosticar</span>
            </Button>
          </div>
        )}

        {loading && !result && (
          <div className="py-8 text-center text-sm text-slate-400 flex items-center justify-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" /> Executando pipeline…
          </div>
        )}

        {result && (
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between rounded-lg border border-white/10 bg-slate-900/60 px-3 py-2">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500">NAP</div>
                <div className="text-sm font-semibold text-slate-100 tabular-nums">{result.prefixo_nap}</div>
              </div>
              <div className="text-right">
                <div className="text-[10px] uppercase tracking-wider text-slate-500">Resultado</div>
                <div className={`text-sm font-semibold flex items-center gap-1 ${result.eligible ? "text-emerald-300" : "text-red-300"}`}>
                  {result.eligible ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                  {result.eligible ? "Elegível" : "Descartada"}
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-white/10 bg-slate-900/40 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">Motivo técnico final</div>
              <div className="text-sm text-slate-100">{REASON_LABEL[result.reason] ?? result.reason}</div>
              {result.error && (
                <div className="mt-2 text-[11px] text-red-300 break-words">
                  <span className="text-slate-500 uppercase tracking-wider text-[9px]">Erro:</span> {result.error}
                </div>
              )}
            </div>

            {stages && (
              <div className="rounded-lg border border-white/10 bg-slate-900/40 p-3">
                <div className="flex items-center justify-between mb-2">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500">Stages do pipeline</div>
                  <div className="text-[10px] text-cyan-300">Cidade usada: {stages.cidade_usada}</div>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {STAGE_LABELS.map(([key, label]) => {
                    const v = stages[key] as number;
                    const zero = !v;
                    return (
                      <div
                        key={key as string}
                        className={`rounded-md border px-2 py-1.5 flex items-center justify-between ${
                          zero ? "border-white/5 bg-slate-950/40" : "border-cyan-500/20 bg-cyan-500/5"
                        }`}
                      >
                        <span className="text-[10px] text-slate-400">{label}</span>
                        <span className={`text-sm font-bold tabular-nums ${zero ? "text-slate-600" : "text-cyan-200"}`}>
                          {v}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <Button
                size="sm" variant="outline"
                onClick={() => run(result.prefixo_nap)} disabled={loading}
                className="h-8 border-white/15 bg-slate-800/60 text-slate-200 hover:bg-slate-700/80 hover:text-white text-xs"
              >
                {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                <span className="ml-1.5">Re-executar</span>
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
