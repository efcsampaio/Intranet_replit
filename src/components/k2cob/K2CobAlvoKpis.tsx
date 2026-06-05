import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Ban, AlertTriangle, RefreshCw, Loader2, Send } from "lucide-react";
import { useK2CobAlvoStats, type BucketStats } from "@/hooks/useK2CobAlvoStats";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import K2CobAlvoListDialog, { type AlvoListFilter } from "./K2CobAlvoListDialog";

const fmtMoney = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const fmtNum = (n: number) => n.toLocaleString("pt-BR");

type BucketKey =
  | "atr_ate_7" | "atr_7_10"
  | "bloq_ate_10" | "bloq_11_20" | "bloq_21_30"
  | "bloq_31_60" | "bloq_mais_60";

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
            bucketKey: "atr_ate_7",
            data: stats?.atr_ate_7,
            hint: "Antes do bloqueio",
            template: "k2cob_lembrete_suave_d2 + k2cob_aviso_corte_d6",
            onClick: () =>
              openFilter({
                statusLabel: "em_atraso",
                maxDias: 6,
                title: "Em atraso · até 6 dias",
                hint: "Antes do bloqueio",
                bucketKey: "atr_ate_7",
              }),
          },
          {
            label: "7 a 10 dias",
            bucketKey: "atr_7_10",
            data: stats?.atr_7_10,
            hint: "Desbloqueio de confiança",
            template: "k2cob_corte_d7",
            onClick: () =>
              openFilter({
                statusLabel: "em_atraso",
                minDias: 7,
                maxDias: 10,
                title: "Em atraso · 7 a 10 dias",
                hint: "Desbloqueio de confiança",
                bucketKey: "atr_7_10",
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
            bucketKey: "bloq_ate_10",
            data: stats?.bloq_ate_10,
            template: "k2cob_corte_d7",
            hint: "Desbloqueio de confiança",
            onClick: () =>
              openFilter({
                statusLabel: "bloqueio_auto",
                maxDias: 40,
                title: "Bloqueio automático · até 10 dias",
                bucketKey: "bloq_ate_10",
              }),
          },
          {
            label: "11 a 20 dias",
            bucketKey: "bloq_11_20",
            data: stats?.bloq_11_20,
            template: "k2cob_reengajamento_d11",
            hint: "Pós-desbloqueio de confiança",
            onClick: () =>
              openFilter({
                statusLabel: "bloqueio_auto",
                minDias: 41,
                maxDias: 50,
                title: "Bloqueio automático · 11 a 20 dias",
                hint: "Pós-desbloqueio de confiança",
                bucketKey: "bloq_11_20",
              }),
          },
          {
            label: "21 a 30 dias",
            bucketKey: "bloq_21_30",
            data: stats?.bloq_21_30,
            template: "k2cob_retencao_d21",
            hint: "Retenção · parcelamento 4x",
            onClick: () =>
              openFilter({
                statusLabel: "bloqueio_auto",
                minDias: 51,
                maxDias: 60,
                title: "Bloqueio automático · 21 a 30 dias",
                hint: "Retenção · parcelamento 4x",
                bucketKey: "bloq_21_30",
              }),
          },
          {
            label: "31 a 60 dias",
            bucketKey: "bloq_31_60",
            data: stats?.bloq_31_60,
            template: "novo: 6x · fiel: perdão",
            hint: "Template aplicado por base do cliente",
            onClick: () =>
              openFilter({
                statusLabel: "bloqueio_auto",
                minDias: 61,
                maxDias: 90,
                title: "Bloqueio automático · 31 a 60 dias",
                hint: "Template aplicado no disparo (novo <12m → 6x · fiel ≥12m → perdão)",
                bucketKey: "bloq_31_60",
              }),
          },
          {
            label: "+60 dias",
            bucketKey: "bloq_mais_60",
            data: stats?.bloq_mais_60,
            template: "novo: 12x · fiel: perdão",
            hint: "Template aplicado por base do cliente",
            onClick: () =>
              openFilter({
                statusLabel: "bloqueio_auto",
                minDias: 91,
                title: "Bloqueio automático · +60 dias",
                hint: "Template aplicado no disparo (novo <12m → 12x · fiel ≥12m → perdão)",
                bucketKey: "bloq_mais_60",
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
  buckets: { label: string; bucketKey?: BucketKey; data?: BucketStats; hint?: string; template?: string; onClick?: () => void }[];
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
            bucketKey={b.bucketKey}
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
  bucketKey,
}: {
  label: string;
  hint?: string;
  template?: string;
  data?: BucketStats;
  loading: boolean;
  onClick?: () => void;
  bucketKey?: BucketKey;
}) {
  const count = data?.count ?? 0;
  const f = data?.funnel;
  const pct = (n: number) => (count > 0 ? Math.min(100, Math.round((n / count) * 100)) : 0);
  const bars = [
    { label: "Acionados", v: f?.acionados ?? 0, color: "bg-sky-500" },
    { label: "Responderam", v: f?.interagiram ?? 0, color: "bg-indigo-500" },
    { label: "Solucionados", v: f?.solucionados ?? 0, color: "bg-emerald-500" },
    { label: "Evoluíram", v: f?.evoluiram ?? 0, color: "bg-rose-500" },
  ];
  const isHumano = template?.toLowerCase().includes("humano");
  const [dispatching, setDispatching] = useState(false);
  // Buckets sem template aprovado (novo/fiel) — botão desabilitado por enquanto.
  const dispatchBlocked = bucketKey === "bloq_31_60" || bucketKey === "bloq_mais_60";

  const handleDispatch = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!bucketKey || dispatching) return;
    if (dispatchBlocked) {
      toast.error("Templates novo/fiel ainda não aprovados para este card.");
      return;
    }
    const confirmMsg = `Disparar até 10 mensagens para "${label}"?\nO sistema escolhe o template correto por cliente e ignora quem já recebeu nesse bucket.`;
    if (!window.confirm(confirmMsg)) return;
    setDispatching(true);
    try {
      const { data: resp, error } = await supabase.functions.invoke("k2cob-batch-dispatch", {
        body: { bucket_key: bucketKey, limit: 10 },
      });
      if (error) throw error;
      const sent = (resp as any)?.sent ?? 0;
      const skipped = (resp as any)?.skipped ?? 0;
      if (sent > 0) {
        toast.success(`Enviadas ${sent} mensagem(ns). Ignoradas: ${skipped}.`);
      } else {
        toast.warning(`Nenhuma mensagem enviada (ignoradas: ${skipped}).`);
      }
    } catch (err: any) {
      toast.error(`Falha no disparo: ${err?.message ?? "erro desconhecido"}`);
    } finally {
      setDispatching(false);
    }
  };

  return (
    <div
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
      {bucketKey && !loading && count > 0 && (
        <Button
          size="sm"
          variant="outline"
          disabled={dispatching || dispatchBlocked}
          onClick={handleDispatch}
          title={
            dispatchBlocked
              ? "Templates novo/fiel ainda não aprovados"
              : "Dispara até 10 mensagens, escolhendo o template correto por cliente"
          }
          className="mt-2 h-7 text-[10px] gap-1.5 border-cyan-500/30 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20"
        >
          {dispatching ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Send className="h-3 w-3" />
          )}
          Disparar 10
        </Button>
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
    </div>
  );
}
