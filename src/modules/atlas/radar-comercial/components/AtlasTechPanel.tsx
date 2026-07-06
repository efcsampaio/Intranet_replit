// AtlasTechPanel — painel técnico do Radar Comercial.
// Mostra provider ativo, permite alternar Mock ↔ Data Stone, dispara
// consulta por lista de CEPs e resume o log de consultas recentes.
// Só é renderizado dentro do Radar Comercial (que já é gated por
// permissão 'atlas'), então não replica autorização — segue o gate da rota.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { Activity, Database, RefreshCw, Zap } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useRadarProviders } from "@/modules/atlas/providers/RadarProvidersContext";
import { DataStoneLeadProvider } from "@/modules/atlas/providers/datastone/DataStoneLeadProvider";
import { setActiveLeadProvider } from "@/modules/atlas/providers/leadProviderFlag";
import type { Lead } from "@/modules/atlas/providers/types";
import type { NormalizedLead } from "@/modules/atlas/providers/datastone/types";
import { getCoverageStats } from "@/modules/atlas/coverage/shared/NapDetailProvider";

interface LogRow {
  id: string;
  provider: string;
  ceps: string[];
  leads_returned: number;
  unique_addresses: number;
  removed_by_active_client: number;
  duration_ms: number;
  http_status: number | null;
  error: string | null;
  created_at: string;
}

interface Props {
  onLeads?: (payload: { leads: Lead[]; normalized: NormalizedLead[] }) => void;
}

const AVG = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0);

export function AtlasTechPanel({ onLeads }: Props) {
  const { lead, leadProviderId, napCommercial } = useRadarProviders();
  const [cepText, setCepText] = useState("");
  const [busy, setBusy] = useState(false);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [logLoading, setLogLoading] = useState(false);
  const [napStats, setNapStats] = useState<{ total: number; comCap: number; ocupacaoMedia: number; portasLivres: number } | null>(null);
  const [coverageStats, setCoverageStats] = useState<{ total: number; com_cobertura: number; sem_cobertura: number; pct: number } | null>(null);

  const loadLogs = useCallback(async () => {
    setLogLoading(true);
    const { data } = await supabase
      .from("datastone_query_log" as any)
      .select("id, provider, ceps, leads_returned, unique_addresses, removed_by_active_client, duration_ms, http_status, error, created_at")
      .order("created_at", { ascending: false })
      .limit(20);
    setLogs((data as any as LogRow[]) ?? []);
    setLogLoading(false);
  }, []);

  useEffect(() => { loadLogs(); }, [loadLogs]);

  useEffect(() => {
    napCommercial.listNapsWithMetrics().then((rows) => {
      const total = rows.length;
      const comCap = rows.filter((r) => r.livres > 0).length;
      const portasLivres = rows.reduce((a, b) => a + b.livres, 0);
      const ocups = rows.map((r) => r.ocupacao_pct ?? 0);
      const ocupacaoMedia = ocups.length ? Math.round(ocups.reduce((a, b) => a + b, 0) / ocups.length) : 0;
      setNapStats({ total, comCap, ocupacaoMedia, portasLivres });
    }).catch(() => setNapStats(null));
    getCoverageStats().then(setCoverageStats).catch(() => setCoverageStats(null));
  }, [napCommercial]);

  const summary = useMemo(() => {
    const ok = logs.filter((l) => !l.error);
    return {
      total: logs.length,
      erros: logs.filter((l) => !!l.error).length,
      leads: ok.reduce((a, b) => a + (b.leads_returned || 0), 0),
      unicos: ok.reduce((a, b) => a + (b.unique_addresses || 0), 0),
      removidos: ok.reduce((a, b) => a + (b.removed_by_active_client || 0), 0),
      tempoMedio: AVG(ok.map((l) => l.duration_ms || 0)),
      ultimo: logs[0] ?? null,
    };
  }, [logs]);

  const runQuery = async () => {
    const ceps = [...new Set(cepText.split(/[\s,;]+/)
      .map((c) => c.replace(/\D+/g, ""))
      .filter((c) => c.length === 8))];
    if (ceps.length === 0) {
      toast.error("Informe ao menos um CEP válido (8 dígitos).");
      return;
    }
    if (leadProviderId !== "datastone") {
      toast.warning("Provider ativo é Mock — ative Data Stone para consultar de verdade.");
      return;
    }
    if (typeof (lead as any).listByCeps !== "function") {
      toast.error("Provider ativo não suporta consulta por CEP.");
      return;
    }
    setBusy(true);
    try {
      const res = await (lead as DataStoneLeadProvider).listByCeps(ceps);
      onLeads?.({ leads: res.leads, normalized: res.normalized });
      toast.success(`Data Stone: ${res.stats.leads_returned} leads, ${res.stats.unique_addresses} endereços únicos (${res.stats.duration_ms}ms).`);
      loadLogs();
    } catch (e: any) {
      toast.error(`Falha na consulta Data Stone: ${e?.message ?? e}. Voltando ao Mock.`);
      setActiveLeadProvider("mock");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="bg-slate-900/60 border-white/10 p-3 text-slate-200">
      <div className="flex items-center gap-2 flex-wrap">
        <Database className="h-4 w-4 text-cyan-300" />
        <span className="text-sm font-semibold">Painel Técnico · Radar</span>
        <Badge variant="outline" className="border-cyan-500/30 text-cyan-300">
          Provider: {leadProviderId === "datastone" ? "Data Stone" : "Mock"}
        </Badge>
        <div className="ml-auto flex items-center gap-2 text-xs text-slate-400">
          <span>Usar Data Stone</span>
          <Switch
            checked={leadProviderId === "datastone"}
            onCheckedChange={(v) => setActiveLeadProvider(v ? "datastone" : "mock")}
          />
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 lg:grid-cols-[1fr_auto] gap-3 items-start">
        <div>
          <label className="text-xs text-slate-400">Lista de CEPs (separe por vírgula, espaço ou linha)</label>
          <Textarea
            value={cepText}
            onChange={(e) => setCepText(e.target.value)}
            placeholder="01310-100, 04538000&#10;05409-002"
            className="mt-1 h-20 bg-slate-950/40 border-white/10 text-slate-200"
          />
        </div>
        <Button onClick={runQuery} disabled={busy} className="bg-cyan-600 hover:bg-cyan-500">
          <Zap className="h-4 w-4 mr-1" />
          {busy ? "Consultando..." : "Consultar Data Stone"}
        </Button>
      </div>

      <div className="mt-4 grid grid-cols-2 md:grid-cols-6 gap-2 text-xs">
        <Kpi label="Consultas" value={summary.total} />
        <Kpi label="Leads" value={summary.leads} />
        <Kpi label="Endereços únicos" value={summary.unicos} />
        <Kpi label="Removidos (cli. ativo)" value={summary.removidos} />
        <Kpi label="Erros" value={summary.erros} tone={summary.erros ? "error" : "muted"} />
        <Kpi label="Tempo médio" value={`${summary.tempoMedio}ms`} />
      </div>

      {coverageStats && (
        <div className="mt-3">
          <div className="text-[10px] uppercase tracking-widest text-emerald-300/80 mb-1">
            Cobertura oficial (public.naps · fonte única com Mapa Leve)
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
            <Kpi label="NAPs oficiais" value={coverageStats.total} />
            <Kpi label="Com cobertura" value={coverageStats.com_cobertura} />
            <Kpi label="Sem cobertura" value={coverageStats.sem_cobertura} tone="muted" />
            <Kpi label="% cobertura" value={`${coverageStats.pct}%`} />
          </div>
        </div>
      )}

      {napStats && (
        <div className="mt-3 grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
          <Kpi label="NAPs no radar" value={napStats.total} />
          <Kpi label="NAPs c/ capacidade" value={napStats.comCap} />
          <Kpi label="Ocupação média" value={`${napStats.ocupacaoMedia}%`} />
          <Kpi label="Total portas livres" value={napStats.portasLivres} />
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 md:grid-cols-6 gap-2 text-xs">
        <Kpi label="Consultas" value={summary.total} />
        <Kpi label="Leads Data Stone" value={summary.leads} />
        <Kpi label="Endereços únicos" value={summary.unicos} />
        <Kpi label="Descarte (cli. ativo)" value={summary.removidos} />
        <Kpi label="Erros" value={summary.erros} tone={summary.erros ? "error" : "muted"} />
        <Kpi label="Tempo médio" value={`${summary.tempoMedio}ms`} />
      </div>

      <div className="mt-3 flex items-center justify-between">
        <div className="text-xs text-slate-400">
          {summary.ultimo ? (
            <>Última: {new Date(summary.ultimo.created_at).toLocaleString("pt-BR")} — {summary.ultimo.ceps?.length ?? 0} CEPs · {summary.ultimo.leads_returned} leads</>
          ) : "Nenhuma consulta ainda."}
        </div>
        <Button variant="ghost" size="sm" onClick={loadLogs} disabled={logLoading}>
          <RefreshCw className="h-3 w-3 mr-1" /> Atualizar
        </Button>
      </div>

      {logs.length > 0 && (
        <div className="mt-2 max-h-40 overflow-auto border border-white/5 rounded">
          <table className="w-full text-[11px]">
            <thead className="bg-white/5 text-slate-400">
              <tr>
                <th className="text-left px-2 py-1">Quando</th>
                <th className="text-right px-2 py-1">CEPs</th>
                <th className="text-right px-2 py-1">Leads</th>
                <th className="text-right px-2 py-1">Únicos</th>
                <th className="text-right px-2 py-1">Rem.</th>
                <th className="text-right px-2 py-1">ms</th>
                <th className="text-left px-2 py-1">Status</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id} className="border-t border-white/5">
                  <td className="px-2 py-1">{new Date(l.created_at).toLocaleTimeString("pt-BR")}</td>
                  <td className="px-2 py-1 text-right">{l.ceps?.length ?? 0}</td>
                  <td className="px-2 py-1 text-right">{l.leads_returned}</td>
                  <td className="px-2 py-1 text-right">{l.unique_addresses}</td>
                  <td className="px-2 py-1 text-right">{l.removed_by_active_client}</td>
                  <td className="px-2 py-1 text-right">{l.duration_ms}</td>
                  <td className="px-2 py-1">
                    {l.error ? <span className="text-orange-400">{l.error.slice(0, 40)}</span>
                     : <span className="text-emerald-400 flex items-center gap-1"><Activity className="h-3 w-3" />{l.http_status ?? "ok"}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Kpi({ label, value, tone }: { label: string; value: React.ReactNode; tone?: "error" | "muted" }) {
  const color = tone === "error" ? "text-orange-300" : "text-cyan-200";
  return (
    <div className="rounded border border-white/10 bg-slate-950/40 px-2 py-1.5">
      <div className="text-[10px] uppercase tracking-wider text-slate-400">{label}</div>
      <div className={`text-sm font-semibold ${color}`}>{value}</div>
    </div>
  );
}
