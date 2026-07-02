import { useState, useEffect } from "react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TrendingDown, ShieldCheck, Lock, ExternalLink, History, CalendarClock, RefreshCw } from "lucide-react";
import {
  useK2CobProjecoes,
  FONTE_LABELS,
  type ProjecaoFonte,
  type ProjecaoRow,
} from "@/hooks/useK2CobProjecoes";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import K2CobAlvoListDialog, { type AlvoListFilter } from "./K2CobAlvoListDialog";
import K2CobProjecoesHistoricoModal from "./K2CobProjecoesHistoricoModal";

type Mode = "cancel" | "retido" | "retido_vs_cancel";

const MES_LABELS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

export default function K2CobProjecoesCards() {
  const current = useK2CobProjecoes(0);
  const next = useK2CobProjecoes(1);
  const { user } = useAuth();
  const canEdit = user?.role === "admin" || user?.role === "supervisor";
  const [filter, setFilter] = useState<AlvoListFilter | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncingRetidos, setSyncingRetidos] = useState(false);

  const openInadimplencia = (mode: Mode) => {
    if (mode === "cancel") {
      setFilter({
        statusLabel: "bloqueio_auto",
        minDias: current.inadimplenciaMinDias,
        title: `Projeção de cancelamentos · Inadimplência (${MES_LABELS[current.mes - 1]}/${current.ano})`,
        hint: `Contratos projetados a cruzar 90 dias de atraso até o fim do mês (mais os que já cancelaram no período).`,
        projecao: { ano: current.ano, mes: current.mes },
        projViews: ["projetados", "cancelados", "retidos"],
        defaultProjView: "projetados",
      });
    } else {
      setFilter({
        statusLabel: "em_atraso",
        minDias: current.inadimplenciaMinDias,
        maxDias: 89,
        title: `Retidos · Inadimplência (${MES_LABELS[current.mes - 1]}/${current.ano})`,
        hint: `Contratos da projeção que voltaram a ficar ativos (retidos).`,
        projecao: { ano: current.ano, mes: current.mes },
        projViews: ["projetados", "cancelados", "retidos"],
        defaultProjView: "retidos",
      });
    }
  };

  const syncNextMonth = async () => {
    setSyncing(true);
    const { data, error } = await supabase.functions.invoke("k2cob-sync-cancelamentos-proximo-mes", { body: {} });
    setSyncing(false);
    if (error) {
      toast.error("Falha ao sincronizar OS de cancelamento", { description: String((error as any)?.message ?? error) });
      return;
    }
    const total = Number((data as any)?.total_os ?? 0);
    const cls = (data as any)?.classificacao ?? {};
    toast.success(`Sincronizado: ${total} OS analisadas`, {
      description: `Mudança: ${cls.mudanca_endereco ?? 0} · Insatisfação: ${cls.insatisfacao ?? 0} · Outros: ${cls.outros ?? 0}`,
    });
    await next.reload();
  };

  const syncRetidos = async () => {
    setSyncingRetidos(true);
    const { data, error } = await supabase.functions.invoke("k2cob-sync-retidos-mes-atual", { body: {} });
    setSyncingRetidos(false);
    if (error) {
      toast.error("Falha ao sincronizar OS de retidos", { description: String((error as any)?.message ?? error) });
      return;
    }
    const total = Number((data as any)?.total_os ?? 0);
    const cls = (data as any)?.classificacao ?? {};
    toast.success(`Retidos sincronizados: ${total} OS analisadas`, {
      description: `Mudança: ${cls.mudanca_endereco ?? 0} · Insatisfação: ${cls.insatisfacao ?? 0} · Outros: ${cls.outros ?? 0}`,
    });
    await current.reload();
  };

  return (
    <>
      <div className="flex items-center justify-end mb-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => setHistoryOpen(true)}
          className="border-cyan-500/30 bg-cyan-500/5 text-cyan-300 hover:bg-cyan-500/10 hover:text-cyan-200 h-7"
        >
          <History className="h-3.5 w-3.5 mr-1" />
          Histórico
        </Button>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <ProjecaoCard
          title="Projeção de cancelamentos"
          subtitle={`${MES_LABELS[current.mes - 1]}/${current.ano}`}
          icon={<TrendingDown className="h-4 w-4" />}
          tone="rose"
          mode="cancel"
          rows={current.rows}
          loading={current.loading}
          canEdit={canEdit}
          save={current.save}
          totalProj={current.totals.projetado_cancel}
          totalReal={current.totals.real_cancel}
          onOpenInadimplencia={() => openInadimplencia("cancel")}
        />
        <ProjecaoCard
          title="Retidos"
          subtitle={`${MES_LABELS[current.mes - 1]}/${current.ano}`}
          icon={<ShieldCheck className="h-4 w-4" />}
          tone="emerald"
          mode="retido"
          rows={current.rows}
          loading={current.loading}
          canEdit={canEdit}
          save={current.save}
          totalProj={current.totals.projetado_retido}
          totalReal={current.totals.real_retido}
          onOpenInadimplencia={() => openInadimplencia("retido")}
          headerExtra={
            <Button
              variant="outline"
              size="sm"
              onClick={syncRetidos}
              disabled={syncingRetidos}
              className="h-6 px-2 border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20 hover:text-emerald-100 text-[11px]"
              title="Ler OS 'Abordagem Inicial do Cancelamento' com diagnóstico 'Cliente retido' e classificar por motivo"
            >
              <RefreshCw className={`h-3 w-3 mr-1 ${syncingRetidos ? "animate-spin" : ""}`} />
              Sincronizar
            </Button>
          }
        />
        <ProjecaoCard
          title="Projeção próximo mês"
          subtitle={`${MES_LABELS[next.mes - 1]}/${next.ano}`}
          icon={<CalendarClock className="h-4 w-4" />}
          tone="amber"
          mode="retido_vs_cancel"
          rows={next.rows}
          loading={next.loading}
          canEdit={false}
          save={next.save}
          totalProj={next.totals.projetado_cancel}
          totalReal={next.totals.real_retido}
          onOpenInadimplencia={() => {
            setFilter({
              statusLabel: "bloqueio_auto",
              minDias: next.inadimplenciaMinDias,
              title: `Projeção próximo mês · Inadimplência (${MES_LABELS[next.mes - 1]}/${next.ano})`,
              hint: `Contratos projetados a cruzar 90 dias de atraso no próximo mês.`,
              projecao: { ano: next.ano, mes: next.mes },
              projViews: ["projetados", "cancelados", "retidos"],
              defaultProjView: "projetados",
            });
          }}
          headerExtra={
            <Button
              variant="outline"
              size="sm"
              onClick={syncNextMonth}
              disabled={syncing}
              className="h-6 px-2 border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 hover:text-amber-100 text-[11px]"
              title="Ler OS 'Abordagem Inicial do Cancelamento' finalizadas no mês: seguiu com cancelamento vira projeção; cliente retido vira retidos."
            >
              <RefreshCw className={`h-3 w-3 mr-1 ${syncing ? "animate-spin" : ""}`} />
              Sincronizar
            </Button>
          }
        />
      </div>
      <K2CobAlvoListDialog
        open={!!filter}
        onOpenChange={(v) => !v && setFilter(null)}
        filter={filter}
      />
      <K2CobProjecoesHistoricoModal open={historyOpen} onOpenChange={setHistoryOpen} />
    </>
  );
}


type Tone = "rose" | "emerald" | "amber";

function ProjecaoCard({
  title,
  subtitle,
  icon,
  tone,
  mode,
  rows,
  loading,
  canEdit,
  save,
  totalProj,
  totalReal,
  onOpenInadimplencia,
  headerExtra,
}: {
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  tone: Tone;
  mode: Mode;
  rows: ProjecaoRow[];
  loading: boolean;
  canEdit: boolean;
  save: ReturnType<typeof useK2CobProjecoes>["save"];
  totalProj: number;
  totalReal: number;
  onOpenInadimplencia: () => void;
  headerExtra?: React.ReactNode;
}) {
  const toneIcon =
    tone === "rose"
      ? "text-rose-300 bg-rose-500/10 border-rose-500/30"
      : tone === "emerald"
      ? "text-emerald-300 bg-emerald-500/10 border-emerald-500/30"
      : "text-amber-300 bg-amber-500/10 border-amber-500/30";
  const borderClass =
    tone === "rose" ? "border-rose-500/50" : tone === "emerald" ? "border-emerald-500/50" : "border-amber-500/50";
  const accentText =
    tone === "rose" ? "text-rose-300" : tone === "emerald" ? "text-emerald-300" : "text-amber-300";
  const totalPct = totalProj > 0 ? Math.min(100, Math.round((totalReal / totalProj) * 100)) : 0;

  return (
    <Card className={`p-4 bg-[#0a0f1d] ${borderClass}`}>
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <span className={`h-7 w-7 rounded-md border flex items-center justify-center ${toneIcon}`}>
            {icon}
          </span>
          <div>
            <h3 className="font-semibold text-base leading-tight text-white">{title}</h3>
            <p className="text-xs text-white/60">{subtitle}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {headerExtra}
          <div className="text-right">
            <div className="text-xs uppercase tracking-wide text-white/60">
              {mode === "cancel"
                ? "Cancelados / projetado"
                : mode === "retido_vs_cancel"
                ? "Retidos / Projetado"
                : "Retidos / projetado"}
            </div>
            <div className="text-base font-bold text-white">
              <span className={accentText}>{totalReal}</span>
              <span className="text-white/60"> / {totalProj}</span>
            </div>
          </div>
        </div>
      </div>


      <div className="mb-3">
        <Progress value={totalPct} className="h-1.5" />
        <div className="flex justify-between text-xs text-white/60 mt-1">
          <span>{totalPct}% do projetado</span>
          {totalProj > 0 && (
            <span>
              {totalReal > totalProj
                ? `+${totalReal - totalProj} acima`
                : `${totalProj - totalReal} restantes`}
            </span>
          )}
        </div>
      </div>

      {loading ? (
        <div className="space-y-2">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-12 rounded-md bg-muted/30 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="space-y-2.5">
          {rows.map((r) => (
            <FonteRow
              key={r.fonte}
              row={r}
              mode={mode}
              tone={tone}
              canEdit={canEdit}
              save={save}
              onOpenInadimplencia={onOpenInadimplencia}
            />
          ))}
        </div>
      )}
    </Card>
  );
}

function FonteRow({
  row,
  mode,
  tone,
  canEdit,
  save,
  onOpenInadimplencia,
}: {
  row: ProjecaoRow;
  mode: Mode;
  tone: Tone;
  canEdit: boolean;
  save: ReturnType<typeof useK2CobProjecoes>["save"];
  onOpenInadimplencia: () => void;
}) {
  const projField = mode === "retido" ? "projetado_retido" : "projetado_cancel";
  const realField = mode === "cancel" ? "real_cancel" : "real_retido";
  const proj = row[projField];
  const real = row[realField];
  const projAuto = row.auto[projField];
  const realAuto = row.auto[realField];
  const pct = proj > 0 ? Math.min(100, Math.round((real / proj) * 100)) : 0;
  const barColor =
    tone === "rose" ? "bg-rose-500" : tone === "emerald" ? "bg-emerald-500" : "bg-amber-500";
  const accentText =
    tone === "rose" ? "text-rose-300" : tone === "emerald" ? "text-emerald-300" : "text-amber-300";
  const isInad = row.fonte === "inadimplencia";

  return (
    <div className="rounded-md border border-border/40 px-3 py-2 bg-[#0a0f1d]">
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          {isInad ? (
            <button
              type="button"
              onClick={onOpenInadimplencia}
              className="inline-flex items-center gap-1 text-sm font-medium truncate text-white hover:text-cyan-300 hover:underline"
              title="Ver clientes desta projeção"
            >
              {FONTE_LABELS[row.fonte]}
              <ExternalLink className="h-3.5 w-3.5 opacity-60" />
            </button>
          ) : (
            <span className="text-sm font-medium truncate text-white">{FONTE_LABELS[row.fonte]}</span>
          )}
          {isInad && (
            <Badge
              variant="secondary"
              className="text-[11px] px-1 py-0 h-5 bg-cyan-500/10 text-cyan-300 border-cyan-500/20"
              title="Calculado automaticamente a partir do bloqueio automático"
            >
              auto
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-1.5 text-sm">
          <EditableNumber
            value={real}
            disabled={!canEdit || realAuto}
            onChange={(v) => save(row.fonte, { [realField]: v } as any)}
            tone={accentText}
            label="real"
          />
          <span className="text-white/60">/</span>
          <EditableNumber
            value={proj}
            disabled={!canEdit || projAuto}
            onChange={(v) => save(row.fonte, { [projField]: v } as any)}
            tone="text-white"
            label="projetado"
          />
        </div>
      </div>
      <div className="relative h-1 w-full overflow-hidden rounded-full bg-muted/40">
        <div
          className={`h-full ${barColor} transition-all`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function EditableNumber({
  value,
  disabled,
  onChange,
  tone,
  label,
}: {
  value: number;
  disabled: boolean;
  onChange: (v: number) => void;
  tone: string;
  label: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  if (disabled) {
    return (
      <span
        className={`inline-flex items-center gap-0.5 font-semibold ${tone}`}
        title={label}
      >
        {value}
        {label === "real" && <Lock className="h-2.5 w-2.5 opacity-50" />}
      </span>
    );
  }

  if (editing) {
    return (
      <Input
        type="number"
        autoFocus
        min={0}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setEditing(false);
          const n = Math.max(0, Math.floor(Number(draft) || 0));
          if (n !== value) onChange(n);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setDraft(String(value));
            setEditing(false);
          }
        }}
        className="h-5 w-14 px-1 text-[11px] text-right"
      />
    );
  }

  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      className={`font-semibold ${tone} hover:underline cursor-pointer`}
      title={`Clique para editar (${label})`}
    >
      {value}
    </button>
  );
}
