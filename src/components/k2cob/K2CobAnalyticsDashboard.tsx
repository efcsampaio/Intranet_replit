import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ComposedChart,
  Bar,
  BarChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  LabelList,
} from "recharts";
import {
  TrendingDown,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  Ban,
  Loader2,
  Info,
} from "lucide-react";
import { useK2CobAnalytics } from "@/hooks/useK2CobAnalytics";
import K2CobMesBreakdownModal from "./K2CobMesBreakdownModal";
import K2CobChurnVigenteMotivosModal from "./K2CobChurnVigenteMotivosModal";
import {
  TrendingDown,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  Ban,
  Loader2,
  Info,
} from "lucide-react";
import { useK2CobAnalytics } from "@/hooks/useK2CobAnalytics";
import K2CobMesBreakdownModal from "./K2CobMesBreakdownModal";
import { Button } from "@/components/ui/button";
import { Download } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

const fmtMonth = (iso: string) => {
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("pt-BR", { month: "short", year: "2-digit" });
};

const variation = (current: number, prev: number) => {
  if (!prev) return null;
  return ((current - prev) / prev) * 100;
};

const VariationBadge = ({ value, invertGood = true }: { value: number | null; invertGood?: boolean }) => {
  if (value === null) return <span className="text-xs text-slate-500">—</span>;
  const isGood = invertGood ? value < 0 : value > 0;
  const Icon = value < 0 ? TrendingDown : TrendingUp;
  return (
    <span
      className={`inline-flex items-center gap-1 text-xs font-medium ${
        isGood ? "text-emerald-400" : "text-red-400"
      }`}
    >
      <Icon className="h-3 w-3" />
      {value > 0 ? "+" : ""}
      {value.toFixed(1)}%
    </span>
  );
};

export default function K2CobAnalyticsDashboard() {
  const [months, setMonths] = useState(6);
  const { rows, loading, error, refresh } = useK2CobAnalytics(months);
  const [selectedMes, setSelectedMes] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const handleSyncTitulos = async () => {
    setSyncing(true);
    toast.info("Sincronizando títulos do IXC. Pode levar alguns minutos…");
    try {
      const { data, error } = await supabase.functions.invoke("k2cob-sync-titulos", {
        body: { months },
      });
      if (error) throw error;
      toast.success(`Sync concluído: ${data?.upserted ?? 0} títulos atualizados.`);
      refresh();
    } catch (e: any) {
      toast.error(`Falha no sync: ${e?.message ?? e}`);
    } finally {
      setSyncing(false);
    }
  };

  const chartData = useMemo(
    () =>
      rows.map((r) => ({
        ...r,
        label: fmtMonth(r.mes),
        churn_nao_vigente_qtd: Math.max(0, (r.churn_qtd ?? 0) - (r.churn_vigente_qtd ?? 0)),
      })),
    [rows],
  );

  const [syncingCancelados, setSyncingCancelados] = useState(false);
  const handleSyncCancelados = async () => {
    setSyncingCancelados(true);
    toast.info("Puxando contratos dos cancelados no IXC…");
    try {
      let totalInserted = 0;
      let loops = 0;
      // eslint-disable-next-line no-constant-condition
      while (true) {
        loops++;
        const { data, error } = await supabase.functions.invoke("k2cob-sync-contratos-cancelados", {
          body: { months, batch_size: 200, max_batches: 6 },
        });
        if (error) throw error;
        totalInserted += (data as any)?.inserted ?? 0;
        if (!(data as any)?.incompleto || loops >= 8) break;
      }
      toast.success(`Sync concluído: ${totalInserted} contratos importados.`);
      refresh();
    } catch (e: any) {
      toast.error(`Falha no sync: ${e?.message ?? e}`);
    } finally {
      setSyncingCancelados(false);
    }
  };

  const totalVigenteVis = chartData.reduce((a, r) => a + (r.churn_vigente_qtd ?? 0), 0);
  const totalChurnVis = chartData.reduce((a, r) => a + (r.churn_qtd ?? 0), 0);
  const pctMedioVigente = totalChurnVis > 0 ? Math.round((totalVigenteVis / totalChurnVis) * 100) : 0;

  const current = rows[rows.length - 1];
  const previous = rows[rows.length - 2];

  const churnVar = current && previous ? variation(current.churn_qtd, previous.churn_qtd) : null;
  const inadVar =
    current && previous ? variation(current.inadimplentes_qtd, previous.inadimplentes_qtd) : null;
  const bloqVar =
    current && previous ? variation(current.bloqueados_qtd, previous.bloqueados_qtd) : null;

  const hasPagamentosReais = rows.some((r) => r.pagaram_em_dia_qtd > 0);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-cyan-400" />
      </div>
    );
  }

  if (error) {
    return (
      <Card className="p-6 border-red-500/40 bg-red-500/5">
        <p className="text-sm text-red-300">Erro ao carregar analytics: {error}</p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Analytics K2Cob</h2>
          <p className="text-xs text-muted-foreground">
            Indicadores agregados de churn, inadimplência e bloqueios
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={handleSyncTitulos}
            disabled={syncing}
            className="gap-2"
          >
            {syncing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
            Sincronizar títulos IXC
          </Button>
          <Select value={String(months)} onValueChange={(v) => setMonths(Number(v))}>
            <SelectTrigger className="w-[180px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="6">Últimos 6 meses</SelectItem>
              <SelectItem value="12">Últimos 12 meses</SelectItem>
              <SelectItem value="24">Últimos 24 meses</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        <Card className="p-4 border-red-500/30 bg-red-500/5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-red-200">Churn do mês</span>
            <Ban className="h-4 w-4 text-red-400" />
          </div>
          <div className="text-2xl font-bold text-red-100">{current?.churn_qtd ?? 0}</div>
          <div className="text-xs text-red-200/70 mt-1">
            {current?.churn_pct ?? 0}% da base ativa
          </div>
        </Card>

        <Card className="p-4 border-emerald-500/30 bg-emerald-500/5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-emerald-200">Pagaram em dia</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-bold text-emerald-100">
            {current?.pagaram_em_dia_qtd ?? 0}
          </div>
          <div className="text-xs text-emerald-200/70 mt-1">no mês atual</div>
        </Card>

        <Card className="p-4 border-amber-500/30 bg-amber-500/5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-amber-200">Atrasaram</span>
            <AlertTriangle className="h-4 w-4 text-amber-400" />
          </div>
          <div className="text-2xl font-bold text-amber-100">
            {current?.inadimplentes_qtd ?? 0}
          </div>
          <div className="text-xs text-amber-200/70 mt-1">no mês atual</div>
        </Card>

        <Card className="p-4 border-red-500/30 bg-red-500/5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-red-200">Bloqueados</span>
            <Ban className="h-4 w-4 text-red-400" />
          </div>
          <div className="text-2xl font-bold text-red-100">
            {current?.bloqueados_qtd ?? 0}
          </div>
          <div className="text-xs text-red-200/70 mt-1">≥ 7 dias de atraso</div>
        </Card>

        <Card className="p-4 border-cyan-500/30 bg-cyan-500/5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-cyan-200">Var. bloqueios</span>
          </div>
          <div className="mt-1"><VariationBadge value={bloqVar} /></div>
          <div className="text-xs text-cyan-200/70 mt-1">vs mês anterior</div>
        </Card>

        <Card className="p-4 border-cyan-500/30 bg-cyan-500/5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-cyan-200">Var. inadimplência</span>
          </div>
          <div className="mt-1"><VariationBadge value={inadVar} /></div>
          <div className="text-xs text-cyan-200/70 mt-1">vs mês anterior</div>
        </Card>
      </div>

      {/* Churn chart */}
      <Card className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Churn mês a mês</h3>
            <p className="text-xs text-muted-foreground">
              Cancelamentos e percentual sobre a base ativa do início do mês.
              A fatia <span className="text-amber-400 font-medium">âmbar</span> destaca quem cancelou com{" "}
              <strong>contrato ainda vigente</strong> (cancelamento dentro dos 12 meses após a data de renovação) —
              público-alvo direto da campanha de renovação.
            </p>
            {totalChurnVis > 0 && (
              <p className="text-[11px] text-amber-300/80 mt-1">
                No período: <strong>{totalVigenteVis}</strong> de <strong>{totalChurnVis}</strong> cancelamentos
                ({pctMedioVigente}%) aconteceram com contrato vigente.
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              onClick={handleSyncCancelados}
              disabled={syncingCancelados}
              className="gap-2 bg-amber-500 text-slate-900 hover:bg-amber-400 border-0"
            >
              {syncingCancelados ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
              Sync contratos de cancelados
            </Button>
            <VariationBadge value={churnVar} />
          </div>
        </div>
        <ResponsiveContainer width="100%" height={280}>
          <ComposedChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
            <XAxis dataKey="label" stroke="#64748b" fontSize={11} />
            <YAxis yAxisId="left" stroke="#64748b" fontSize={11} />
            <YAxis yAxisId="right" orientation="right" stroke="#64748b" fontSize={11} unit="%" />
            <Tooltip
              contentStyle={{
                backgroundColor: "#0f172a",
                border: "1px solid #334155",
                borderRadius: 8,
                fontSize: 12,
              }}
            />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar
              yAxisId="left"
              dataKey="churn_vigente_qtd"
              stackId="churn"
              name="Cancelados c/ contrato vigente"
              fill="#f59e0b"
            />
            <Bar
              yAxisId="left"
              dataKey="churn_nao_vigente_qtd"
              stackId="churn"
              name="Cancelados c/ contrato encerrado"
              fill="#ef4444"
              radius={[4, 4, 0, 0]}
            />
            <Line
              yAxisId="right"
              type="monotone"
              dataKey="churn_pct"
              name="% Churn"
              stroke="#fbbf24"
              strokeWidth={2}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </Card>


      {/* Inadimplencia chart */}
      <Card className="p-4">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Evolução da inadimplência</h3>
            <p className="text-xs text-muted-foreground">
              Clique em um mês para ver o detalhamento por data de pagamento (5, 10, 15, 23, 30)
            </p>
          </div>
        </div>
        {!hasPagamentosReais && (
          <div className="mb-3 flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-200">
            <Info className="h-3.5 w-3.5 mt-0.5 flex-shrink-0" />
            <span>
              Pagamentos em dia dependem da sincronização histórica do IXC. Clique em "Sincronizar
              títulos IXC" acima para popular o histórico.
            </span>
          </div>
        )}
        <ResponsiveContainer width="100%" height={300}>
          <BarChart
            data={chartData}
            margin={{ top: 8, right: 16, left: 0, bottom: 0 }}
            onClick={(state: any) => {
              const idx = state?.activeTooltipIndex;
              if (typeof idx === "number" && chartData[idx]) {
                setSelectedMes(chartData[idx].mes);
              }
            }}
            style={{ cursor: "pointer" }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
            <XAxis dataKey="label" stroke="#64748b" fontSize={11} />
            <YAxis stroke="#64748b" fontSize={11} />
            <Tooltip
              contentStyle={{
                backgroundColor: "#0f172a",
                border: "1px solid #334155",
                borderRadius: 8,
                fontSize: 12,
              }}
              cursor={{ fill: "rgba(148,163,184,0.08)" }}
            />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar
              dataKey="pagaram_em_dia_qtd"
              name="Pagaram em dia"
              fill="#10b981"
              radius={[4, 4, 0, 0]}
            />
            <Bar
              dataKey="inadimplentes_qtd"
              name="Inadimplentes"
              fill="#f59e0b"
              radius={[4, 4, 0, 0]}
            />
            <Bar
              dataKey="bloqueados_qtd"
              name="Bloqueados (≥7d)"
              fill="#ef4444"
              radius={[4, 4, 0, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      </Card>

      <p className="text-[11px] text-muted-foreground">
        Dados agregados. Nenhuma informação individual de cliente é exibida nesta tela.
      </p>

      <K2CobMesBreakdownModal mes={selectedMes} onClose={() => setSelectedMes(null)} />
    </div>
  );
}
