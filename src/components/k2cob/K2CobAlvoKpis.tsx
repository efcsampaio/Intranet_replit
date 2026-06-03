import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Ban, AlertTriangle, RefreshCw, Loader2 } from "lucide-react";
import { useK2CobAlvoStats, type BucketStats } from "@/hooks/useK2CobAlvoStats";
import { useState } from "react";
import { toast } from "sonner";
import K2CobAlvoListDialog, { type AlvoListFilter } from "./K2CobAlvoListDialog";

const fmtMoney = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const fmtNum = (n: number) => n.toLocaleString("pt-BR");

export default function K2CobAlvoKpis() {
  const { stats, loading, triggerSync } = useK2CobAlvoStats();
  const [syncing, setSyncing] = useState(false);
  const [filter, setFilter] = useState<AlvoListFilter | null>(null);
  const openFilter = (f: AlvoListFilter) => setFilter(f);

  const handleSync = async () => {
    setSyncing(true);
    toast.info("Sincronizando contratos do IXC...");
    const ok = await triggerSync();
    setSyncing(false);
    if (ok) toast.success("Sync iniciado. Atualize em alguns segundos.");
    else toast.error("Falha ao iniciar sync.");
  };

  const snapshot = stats?.snapshot_em
    ? new Date(stats.snapshot_em).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

  return (
    <div className="mb-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Carteira de cobrança</h2>
          <p className="text-[11px] text-muted-foreground">
            Snapshot do IXC · atualizado {snapshot}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={handleSync}
          disabled={syncing}
          className="h-8 text-xs"
        >
          {syncing ? (
            <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
          )}
          Sincronizar agora
        </Button>
      </div>

      {/* Linha 1 — Em atraso */}
      <CategoryRow
        icon={<AlertTriangle className="h-4 w-4" />}
        label="Em atraso"
        count={stats?.em_atraso ?? 0}
        valor={stats?.valor_atraso ?? 0}
        loading={loading}
        color="text-amber-400"
        ring="border-amber-500/20 bg-amber-500/5"
        onOpenTotal={() =>
          openFilter({
            statusLabel: "em_atraso",
            title: "Em atraso — todos os contratos",
          })
        }
        buckets={[
          {
            label: "Até 6 dias",
            data: stats?.atr_ate_7,
            hint: "Antes do bloqueio",
            template: "k2cob_lembrete_suave_d2 + k2cob_aviso_corte_d6",
            onClick: () =>
              openFilter({
                statusLabel: "em_atraso",
                maxDias: 36,
                title: "Em atraso · até 6 dias",
                hint: "Antes do bloqueio",
              }),
          },
          {
            label: "7 a 10 dias",
            data: stats?.atr_7_10,
            hint: "Desbloqueio de confiança",
            template: "k2cob_corte_d7",
            onClick: () =>
              openFilter({
                statusLabel: "em_atraso",
                minDias: 37,
                maxDias: 40,
                title: "Em atraso · 7 a 10 dias",
                hint: "Desbloqueio de confiança",
              }),
          },
        ]}
      />

      {/* Linha 2 — Bloqueio automático */}
      <CategoryRow
        icon={<Ban className="h-4 w-4" />}
        label="Bloqueio automático"
        count={stats?.bloqueio_auto ?? 0}
        valor={stats?.valor_bloqueio ?? 0}
        loading={loading}
        color="text-red-400"
        ring="border-red-500/20 bg-red-500/5"
        onOpenTotal={() =>
          openFilter({
            statusLabel: "bloqueio_auto",
            title: "Bloqueio automático — todos os contratos",
          })
        }
        buckets={[
          {
            label: "Até 10 dias",
            data: stats?.bloq_ate_10,
            template: "k2cob_corte_d7",
            hint: "Desbloqueio de confiança",
            onClick: () =>
              openFilter({
                statusLabel: "bloqueio_auto",
                maxDias: 10,
                title: "Bloqueio automático · até 10 dias",
              }),
          },
          {
            label: "11 a 20 dias",
            data: stats?.bloq_11_20,
            template: "k2cob_reengajamento_d11",
            hint: "Pós-desbloqueio de confiança",
            onClick: () =>
              openFilter({
                statusLabel: "bloqueio_auto",
                minDias: 11,
                maxDias: 20,
                title: "Bloqueio automático · 11 a 20 dias",
                hint: "Pós-desbloqueio de confiança",
              }),
          },
          {
            label: "21 a 30 dias",
            data: stats?.bloq_21_30,
            template: "k2cob_retencao_d21",
            hint: "Retenção · parcelamento 4x",
            onClick: () =>
              openFilter({
                statusLabel: "bloqueio_auto",
                minDias: 21,
                maxDias: 30,
                title: "Bloqueio automático · 21 a 30 dias",
                hint: "Retenção · parcelamento 4x",
              }),
          },
          {
            label: "31 a 60 · novo (<12m)",
            data: stats?.bloq_31_60_novo,
            template: "k2cob_retencao_d31_novo",
            hint: "Parcelamento 6x sem juros",
            onClick: () =>
              openFilter({
                statusLabel: "bloqueio_auto",
                minDias: 31,
                maxDias: 60,
                tenure: "novo",
                title: "Bloqueio automático · 31 a 60 dias · cliente novo (<12 meses)",
                hint: "Parcelamento 6x sem juros",
              }),
          },
          {
            label: "31 a 60 · fiel (≥12m)",
            data: stats?.bloq_31_60_fiel,
            template: "k2cob_perdao_d31_fiel",
            hint: "Perdão da dívida (1x a cada 12m)",
            onClick: () =>
              openFilter({
                statusLabel: "bloqueio_auto",
                minDias: 31,
                maxDias: 60,
                tenure: "fiel",
                title: "Bloqueio automático · 31 a 60 dias · cliente fiel (≥12 meses)",
                hint: "Perdão da dívida — benefício único nos próximos 12 meses",
              }),
          },
          {
            label: "+60 · novo (<12m)",
            data: stats?.bloq_mais_60_novo,
            template: "k2cob_retencao_d61_novo",
            hint: "Parcelamento 12x sem juros",
            onClick: () =>
              openFilter({
                statusLabel: "bloqueio_auto",
                minDias: 61,
                tenure: "novo",
                title: "Bloqueio automático · +60 dias · cliente novo (<12 meses)",
                hint: "Parcelamento 12x sem juros",
              }),
          },
          {
            label: "+60 · fiel (≥12m)",
            data: stats?.bloq_mais_60_fiel,
            template: "k2cob_perdao_d61_fiel",
            hint: "Perdão da dívida (1x a cada 12m)",
            onClick: () =>
              openFilter({
                statusLabel: "bloqueio_auto",
                minDias: 61,
                tenure: "fiel",
                title: "Bloqueio automático · +60 dias · cliente fiel (≥12 meses)",
                hint: "Perdão da dívida — benefício único nos próximos 12 meses",
              }),
          },
        ]}
      />

      <K2CobAlvoListDialog
        open={!!filter}
        onOpenChange={(v) => !v && setFilter(null)}
        filter={filter}
      />
    </div>
  );
}

function CategoryRow({
  icon,
  label,
  count,
  valor,
  loading,
  color,
  ring,
  buckets,
  onOpenTotal,
}: {
  icon: React.ReactNode;
  label: string;
  count: number;
  valor: number;
  loading: boolean;
  color: string;
  ring: string;
  buckets: { label: string; data?: BucketStats; hint?: string; template?: string; onClick?: () => void }[];
  onOpenTotal?: () => void;
}) {
  return (
    <Card className={`p-4 border ${ring}`}>
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mb-4">
        <div className={`flex items-center gap-2 text-sm ${color}`}>
          {icon}
          <span className="font-semibold">{label}</span>
        </div>
        <button
          type="button"
          onClick={onOpenTotal}
          className="flex items-center gap-6 text-left rounded-md px-2 py-1 -mx-2 hover:bg-white/5 transition-colors"
        >
          <div>
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Contratos
            </div>
            <div className="text-2xl font-bold text-foreground leading-none">
              {loading ? "…" : fmtNum(count)}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Valor em aberto
            </div>
            <div className="text-2xl font-bold text-emerald-400 leading-none">
              {loading ? "…" : fmtMoney(valor)}
            </div>
          </div>
        </button>
      </div>

      <div
        className="grid gap-2"
        style={{ gridTemplateColumns: `repeat(${buckets.length}, minmax(0, 1fr))` }}
      >
        {buckets.map((b) => (
          <SubCard
            key={b.label}
            label={b.label}
            hint={b.hint}
            template={b.template}
            data={b.data}
            loading={loading}
            onClick={b.onClick}
          />
        ))}
      </div>
    </Card>
  );
}

function SubCard({
  label,
  hint,
  template,
  data,
  loading,
  onClick,
}: {
  label: string;
  hint?: string;
  template?: string;
  data?: BucketStats;
  loading: boolean;
  onClick?: () => void;
}) {
  const count = data?.count ?? 0;
  const f = data?.funnel;
  const pct = (n: number) => (count > 0 ? Math.min(100, Math.round((n / count) * 100)) : 0);
  const bars = [
    { label: "Acionados", v: f?.acionados ?? 0, color: "bg-sky-500" },
    { label: "Interagiram", v: f?.interagiram ?? 0, color: "bg-indigo-500" },
    { label: "Solucionados", v: f?.solucionados ?? 0, color: "bg-emerald-500" },
    { label: "Evoluíram", v: f?.evoluiram ?? 0, color: "bg-rose-500" },
  ];
  const isHumano = template?.toLowerCase().includes("humano");
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-left rounded-md border border-white/10 bg-slate-950/60 p-3 hover:bg-slate-900/80 hover:border-white/20 transition-colors cursor-pointer flex flex-col"
    >
      <div className="text-[10px] uppercase tracking-wider text-slate-400 font-medium">
        {label}
      </div>
      {hint && <div className="text-[10px] text-slate-500 italic">{hint}</div>}
      <div className="mt-1.5 text-lg font-bold text-slate-100 leading-tight">
        {loading ? "…" : fmtNum(count)}
      </div>
      <div className="text-[11px] text-emerald-400 font-medium">
        {loading ? "" : fmtMoney(data?.valor ?? 0)}
      </div>
      {template && (
        <div
          className={`mt-2 inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9px] font-mono leading-tight w-fit ${
            isHumano
              ? "border-slate-500/30 bg-slate-500/10 text-slate-300"
              : "border-cyan-500/30 bg-cyan-500/10 text-cyan-300"
          }`}
          title={isHumano ? "Operação humana — sem template automático" : `Template WhatsApp: ${template}`}
        >
          <span className="opacity-60">tpl:</span>
          <span className="truncate max-w-[160px]">{template}</span>
        </div>
      )}
      {!loading && count > 0 && (
        <div className="mt-2 space-y-1.5 border-t border-white/5 pt-2">
          {bars.map((b) => {
            const p = pct(b.v);
            return (
              <div key={b.label}>
                <div className="flex items-center justify-between text-[9px] text-slate-400">
                  <span>{b.label}</span>
                  <span className="tabular-nums text-slate-300">
                    {fmtNum(b.v)} <span className="text-slate-500">({p}%)</span>
                  </span>
                </div>
                <div className="h-1 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div className={`h-full ${b.color} transition-all`} style={{ width: `${p}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </button>
  );
}
