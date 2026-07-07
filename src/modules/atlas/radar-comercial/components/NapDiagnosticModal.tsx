// NapDiagnosticModal — mostra os stages retornados pela edge function
// atlas-nap-eligibility para uma NAP específica.
import { useCallback, useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, RefreshCw, Stethoscope, CheckCircle2, XCircle, FlaskConical } from "lucide-react";
import { useRadarProviders } from "@/modules/atlas/providers/RadarProvidersContext";
import type { NapEligibility, NapEligibilityStages } from "@/modules/atlas/providers/types";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface ProbeQueryResult {
  url_masked: string;
  params: Record<string, string>;
  http_status: number;
  count: number;
  duration_ms: number;
  raw_preview?: string;
}
interface ProbeResult {
  input: { cep: string; address: string; uf: string };
  A: ProbeQueryResult;
  B: ProbeQueryResult;
  delta: number;
  verdict: string;
}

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
  somente_cep_generico: "Todos os leads vieram de CEP genérico (rua não bate no raio)",
  erro_interno: "Erro interno na validação",
};

const STAGE_LABELS: Array<[keyof NapEligibilityStages, string]> = [
  ["streets_scanned", "Ruas varridas"],
  ["streets_in_radius", "Ruas dentro do raio"],
  ["ceps_from_installation", "CEPs de installation_contacts"],
  ["ceps_from_viacep", "CEPs descobertos via ViaCEP"],
  ["ceps_total_unique", "CEPs únicos totais"],
  ["queries_datastone", "Queries Data Stone (cep × rua)"],
  ["queries_with_address", "Queries com filtro de rua"],
  ["datastone_calls", "Chamadas Data Stone"],
  ["datastone_ok", "Data Stone OK"],
  ["datastone_leads", "Leads retornados"],
  ["candidates_after_dedup", "Candidatos após dedup"],
  ["leads_before_spatial_filter", "Leads antes do filtro espacial"],
  ["leads_filtrados_por_rua", "Descartados (CEP genérico)"],
  ["discarded_active_clients", "Descartados (cliente ativo)"],
  ["discarded_out_of_radius", "Descartados (fora do raio)"],
  ["final_opportunities", "Oportunidades finais"],
];

export function NapDiagnosticModal({ open, onOpenChange, initialPrefixo, allowForce }: Props) {
  const { napCommercial } = useRadarProviders();
  const [prefixo, setPrefixo] = useState<string>(initialPrefixo ?? "");
  const [loading, setLoading] = useState(false);
  const [probe, setProbe] = useState<ProbeResult | null>(null);
  const [probing, setProbing] = useState(false);

  const runProbe = useCallback(async (cep: string, address: string, uf: string) => {
    setProbing(true);
    setProbe(null);
    try {
      const { data, error } = await supabase.functions.invoke("datastone-probe", {
        body: { cep, address, uf },
      });
      if (error) throw error;
      setProbe(data as ProbeResult);
    } catch (e: any) {
      toast.error("Falha na sonda Data Stone", { description: String(e?.message ?? e) });
    } finally {
      setProbing(false);
    }
  }, []);


  const [result, setResult] = useState<NapEligibility | null>(null);

  useEffect(() => {
    if (open) {
      setPrefixo(initialPrefixo ?? "");
      setResult(null);
      setProbe(null);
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
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto bg-slate-950 border-white/10 text-slate-100">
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

            {stages?.request_id && (
              <div className="rounded-lg border border-white/10 bg-slate-900/40 px-3 py-2 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-500">Request ID</div>
                  <code className="text-[11px] text-cyan-300 break-all">{stages.request_id}</code>
                </div>
                <Button
                  size="sm" variant="ghost"
                  className="h-7 text-[10px] text-slate-400 hover:text-cyan-300"
                  onClick={() => navigator.clipboard?.writeText(stages.request_id ?? "").catch(() => {})}
                >
                  Copiar
                </Button>
              </div>
            )}

            <div className="rounded-lg border border-white/10 bg-slate-900/40 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">Motivo técnico final</div>
              <div className="text-sm text-slate-100">{REASON_LABEL[result.reason] ?? result.reason}</div>
              {result.error && (
                <div className="mt-2 text-[11px] text-red-300 break-words">
                  <span className="text-slate-500 uppercase tracking-wider text-[9px]">Erro:</span> {result.error}
                </div>
              )}
            </div>

            {stages && (stages.nap_lat != null || (stages.top_ruas_proximas?.length ?? 0) > 0) && (
              <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
                <div className="text-[10px] uppercase tracking-wider text-amber-300 mb-2">
                  Auditoria espacial · raio {stages.raio_usado_m ?? 300} m
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px] mb-2">
                  <div>
                    <div className="text-[9px] uppercase text-slate-500">NAP lat/lng</div>
                    <div className="font-mono text-slate-200 tabular-nums text-[10px]">
                      {stages.nap_lat?.toFixed(6) ?? "—"}, {stages.nap_lng?.toFixed(6) ?? "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] uppercase text-slate-500">Menor distância</div>
                    <div className={`font-mono tabular-nums text-[11px] font-bold ${
                      stages.menor_distancia_m == null ? "text-slate-500"
                        : stages.menor_distancia_m <= (stages.raio_usado_m ?? 300) ? "text-emerald-300"
                        : "text-red-300"
                    }`}>
                      {stages.menor_distancia_m != null ? `${stages.menor_distancia_m} m` : "—"}
                    </div>
                  </div>
                  {stages.rua_mais_proxima && (
                    <div className="col-span-2">
                      <div className="text-[9px] uppercase text-slate-500">Rua mais próxima</div>
                      <div className="text-slate-200 text-[11px] truncate">
                        {stages.rua_mais_proxima}
                        {stages.bairro_rua_mais_proxima && (
                          <span className="text-slate-500"> · {stages.bairro_rua_mais_proxima}</span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
                {stages.menor_distancia_m != null && stages.menor_distancia_m > (stages.raio_usado_m ?? 300) && (
                  <div className="mt-2 p-2 rounded border border-red-500/30 bg-red-500/10 text-[10px] text-red-200 leading-tight">
                    ⚠️ Nenhuma rua está dentro do raio. Como Haversine mostra a rua mais próxima a {stages.menor_distancia_m} m,
                    o problema é a <b>geolocalização da NAP</b> (coord provavelmente errada), não o cálculo.
                    Verifique o KMZ / <code>naps.lat/lng</code>.
                  </div>
                )}
                {stages.top_ruas_proximas && stages.top_ruas_proximas.length > 0 && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-[10px] text-slate-400 hover:text-slate-200">
                      Top {stages.top_ruas_proximas.length} ruas mais próximas (Haversine)
                    </summary>
                    <ul className="mt-1 space-y-0.5 max-h-40 overflow-y-auto">
                      {stages.top_ruas_proximas.map((s, i) => (
                        <li key={i} className="flex justify-between gap-2 text-[10px] tabular-nums">
                          <span className="truncate text-slate-300">{i + 1}. {s.nome}</span>
                          <span className={s.dist_m <= (stages.raio_usado_m ?? 300) ? "text-emerald-300" : "text-slate-500"}>
                            {s.dist_m} m
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            )}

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

            {stages && stages.nearest_lead && (
              <div className="rounded-lg border border-white/10 bg-slate-900/40 p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-2">
                  Lead mais próximo retornado (Data Stone)
                </div>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-200 truncate">{stages.nearest_lead.endereco}</div>
                    <div className="text-[10px] font-mono text-slate-500 tabular-nums">CEP {stages.nearest_lead.cep}</div>
                  </div>
                  <div className={`text-sm font-bold tabular-nums ${
                    stages.nearest_lead.distancia_m <= (stages.raio_usado_m ?? 300)
                      ? "text-emerald-300" : "text-red-300"
                  }`}>
                    {stages.nearest_lead.distancia_m} m
                  </div>
                </div>
                {stages.nearest_lead.distancia_m <= (stages.raio_usado_m ?? 300) && stages.final_opportunities === 0 && (
                  <div className="mt-2 p-2 rounded border border-amber-500/30 bg-amber-500/10 text-[10px] text-amber-200 leading-tight">
                    ⚠️ Existe lead dentro do raio ({stages.nearest_lead.distancia_m} m ≤ {stages.raio_usado_m ?? 300} m)
                    e ainda assim <b>0 oportunidades</b>. Verifique se ele foi filtrado como cliente ativo
                    ou se há bug no filtro final.
                  </div>
                )}
              </div>
            )}

            {stages && stages.ceps_by_street && stages.ceps_by_street.length > 0 && (
              <div className="rounded-lg border border-white/10 bg-slate-900/40 p-3">
                <details>
                  <summary className="cursor-pointer text-[10px] uppercase tracking-wider text-slate-500 hover:text-slate-300">
                    CEPs descobertos por rua ({stages.ceps_by_street.reduce((a, s) => a + s.ceps.length, 0)} CEPs em {stages.ceps_by_street.length} rua{stages.ceps_by_street.length > 1 ? "s" : ""})
                  </summary>
                  <ul className="mt-2 space-y-1.5 max-h-56 overflow-y-auto">
                    {stages.ceps_by_street.map((s, i) => (
                      <li key={i} className="text-[10px]">
                        <div className="text-slate-300 truncate">{s.rua}</div>
                        <div className="font-mono text-slate-500 tabular-nums flex flex-wrap gap-1 mt-0.5">
                          {s.ceps.map((c) => (
                            <span key={c} className="px-1 py-0.5 rounded bg-slate-800/60 border border-white/5">
                              {c.slice(0, 5)}-{c.slice(5)}
                            </span>
                          ))}
                        </div>
                      </li>
                    ))}
                  </ul>
                </details>
              </div>
            )}

            {stages && (stages.ceps_by_street?.[0]?.ceps?.[0] || stages.rua_mais_proxima) && (
              <div className="rounded-lg border border-fuchsia-500/20 bg-fuchsia-500/5 p-3">
                <div className="flex items-center justify-between mb-2">
                  <div className="text-[10px] uppercase tracking-wider text-fuchsia-300 flex items-center gap-1.5">
                    <FlaskConical className="h-3 w-3" />
                    Sonda Data Stone · A (só CEP) vs B (CEP + rua + UF)
                  </div>
                  <Button
                    size="sm" variant="outline"
                    disabled={probing}
                    onClick={() => {
                      const cep = stages.ceps_by_street?.[0]?.ceps?.[0] ?? "";
                      const address = stages.ceps_by_street?.[0]?.rua ?? stages.rua_mais_proxima ?? "";
                      const uf = (stages as any).uf_usada ?? "SP";
                      if (!cep) { toast.error("Sem CEP para sondar"); return; }
                      runProbe(cep, address, uf);
                    }}
                    className="h-7 border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-200 hover:bg-fuchsia-500/20 text-[10px]"
                  >
                    {probing ? <Loader2 className="h-3 w-3 animate-spin" /> : <FlaskConical className="h-3 w-3" />}
                    <span className="ml-1">Executar sonda</span>
                  </Button>
                </div>
                {!probe && !probing && (
                  <div className="text-[10px] text-slate-400">
                    Executa duas chamadas reais contra <code className="text-fuchsia-200">/persons/search/</code> e compara
                    a contagem retornada. Registra URLs (com token mascarado) no log da edge <code className="text-fuchsia-200">datastone-probe</code>.
                  </div>
                )}
                {probe && (
                  <div className="space-y-2">
                    <div className="text-[10px] text-slate-300">
                      Input: <span className="font-mono">cep={probe.input.cep}</span>{" "}
                      <span className="font-mono">address="{probe.input.address}"</span>{" "}
                      <span className="font-mono">uf={probe.input.uf}</span>
                    </div>
                    {(["A","B"] as const).map((k) => {
                      const q = probe[k];
                      return (
                        <div key={k} className="rounded border border-white/10 bg-slate-950/40 p-2">
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-[10px] font-bold text-fuchsia-200">
                              Consulta {k} — {k === "A" ? "só zip_code" : "zip_code + address + uf"}
                            </span>
                            <span className={`text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded ${
                              q.http_status >= 200 && q.http_status < 300
                                ? "bg-emerald-500/20 text-emerald-200"
                                : "bg-red-500/20 text-red-200"
                            }`}>
                              HTTP {q.http_status} · {q.count} regs · {q.duration_ms}ms
                            </span>
                          </div>
                          <div className="text-[9px] font-mono text-slate-400 break-all">{q.url_masked}</div>
                        </div>
                      );
                    })}
                    <div className={`p-2 rounded border text-[11px] font-semibold ${
                      probe.delta === 0
                        ? "border-red-500/30 bg-red-500/10 text-red-200"
                        : "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                    }`}>
                      {probe.verdict} (A={probe.A.count} · B={probe.B.count} · Δ={probe.delta})
                    </div>
                  </div>
                )}
              </div>
            )}



            {stages && stages.discarded_samples && stages.discarded_samples.length > 0 && (
              <div className="rounded-lg border border-white/10 bg-slate-900/40 p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-2">
                  Amostra dos candidatos descartados ({stages.discarded_samples.length} de{" "}
                  {(stages.discarded_active_clients ?? 0) + (stages.discarded_out_of_radius ?? 0)})
                </div>
                <table className="w-full text-[10px]">
                  <thead>
                    <tr className="text-left text-slate-500 border-b border-white/5">
                      <th className="py-1 pr-2 font-medium">Endereço</th>
                      <th className="py-1 pr-2 font-medium">CEP</th>
                      <th className="py-1 pr-2 font-medium">Motivo</th>
                      <th className="py-1 pr-2 font-medium text-right">Dist.</th>
                      <th className="py-1 font-medium text-center">Cliente?</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stages.discarded_samples.map((s, i) => {
                      const motivoLabel = s.motivo === "cliente_ativo" ? "Cliente ativo"
                        : s.motivo === "fora_do_raio" ? "Fora do raio"
                        : s.motivo === "sem_geo_lead" ? "Sem geo (assumido)"
                        : s.motivo === "cep_generico" ? "CEP genérico (rua fora do raio)"
                        : s.motivo;
                      const motivoCls = s.motivo === "cliente_ativo"
                        ? "bg-blue-500/10 border-blue-500/30 text-blue-200"
                        : s.motivo === "fora_do_raio"
                        ? "bg-amber-500/10 border-amber-500/30 text-amber-200"
                        : s.motivo === "cep_generico"
                        ? "bg-purple-500/10 border-purple-500/30 text-purple-200"
                        : "bg-slate-500/10 border-slate-500/30 text-slate-300";
                      return (
                        <tr key={i} className="border-b border-white/5">
                          <td className="py-1 pr-2 text-slate-200 truncate max-w-[220px]">{s.endereco}</td>
                          <td className="py-1 pr-2 font-mono text-slate-400 tabular-nums">{s.cep}</td>
                          <td className="py-1 pr-2">
                            <span className={`px-1.5 py-0.5 rounded text-[9px] border ${motivoCls}`}>
                              {motivoLabel}
                            </span>
                          </td>
                          <td className={`py-1 pr-2 text-right tabular-nums ${
                            s.distancia_m != null && s.distancia_m > (stages.raio_usado_m ?? 300)
                              ? "text-red-300" : "text-slate-300"
                          }`}>
                            {s.distancia_m != null ? `${s.distancia_m}m` : "—"}
                          </td>
                          <td className="py-1 text-center">
                            {s.cliente_ativo
                              ? <span className="text-blue-300">sim</span>
                              : <span className="text-slate-600">não</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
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
