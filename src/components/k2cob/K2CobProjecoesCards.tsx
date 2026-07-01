import { useState, useEffect } from "react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TrendingDown, ShieldCheck, Lock, ExternalLink, History } from "lucide-react";
import {
  useK2CobProjecoes,
  FONTE_LABELS,
  type ProjecaoFonte,
  type ProjecaoRow,
} from "@/hooks/useK2CobProjecoes";
import { useAuth } from "@/contexts/AuthContext";
import K2CobAlvoListDialog, { type AlvoListFilter } from "./K2CobAlvoListDialog";
import K2CobProjecoesHistoricoModal from "./K2CobProjecoesHistoricoModal";

type Mode = "cancel" | "retido";

const MES_LABELS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

export default function K2CobProjecoesCards() {
  const { rows, loading, ano, mes, totals, save, inadimplenciaMinDias } = useK2CobProjecoes();
  const { user } = useAuth();
  const canEdit = user?.role === "admin" || user?.role === "supervisor";
  const [filter, setFilter] = useState<AlvoListFilter | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  const openInadimplencia = (mode: Mode) => {
    if (mode === "cancel") {
      setFilter({
        statusLabel: "bloqueio_auto",
        minDias: inadimplenciaMinDias,
        title: `Projeção de cancelamentos · Inadimplência (${MES_LABELS[mes - 1]}/${ano})`,
        hint: `Contratos projetados a cruzar 90 dias de atraso até o fim do mês (mais os que já cancelaram no período).`,
        projecao: { ano, mes },
        projViews: ["projetados", "cancelados", "retidos"],
        defaultProjView: "projetados",
      });
    } else {
      setFilter({
        statusLabel: "em_atraso",
        minDias: inadimplenciaMinDias,
        maxDias: 89,
        title: `Retidos · Inadimplência (${MES_LABELS[mes - 1]}/${ano})`,
        hint: `Contratos da projeção que voltaram a ficar ativos (retidos).`,
        projecao: { ano, mes },
        projViews: ["projetados", "cancelados", "retidos"],
        defaultProjView: "retidos",
      });
    }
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
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <ProjecaoCard
          title="Projeção de cancelamentos"
          subtitle={`${MES_LABELS[mes - 1]}/${ano}`}
          icon={<TrendingDown className="h-4 w-4" />}
          tone="rose"
          mode="cancel"
          rows={rows}
          loading={loading}
          canEdit={canEdit}
          save={save}
          totalProj={totals.projetado_cancel}
          totalReal={totals.real_cancel}
          onOpenInadimplencia={() => openInadimplencia("cancel")}
        />
        <ProjecaoCard
          title="Retidos"
          subtitle={`${MES_LABELS[mes - 1]}/${ano}`}
          icon={<ShieldCheck className="h-4 w-4" />}
          tone="emerald"
          mode="retido"
          rows={rows}
          loading={loading}
          canEdit={canEdit}
          save={save}
          totalProj={totals.projetado_retido}
          totalReal={totals.real_retido}
          onOpenInadimplencia={() => openInadimplencia("retido")}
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
}: {
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  tone: "rose" | "emerald";
  mode: Mode;
  rows: ProjecaoRow[];
  loading: boolean;
  canEdit: boolean;
  save: ReturnType<typeof useK2CobProjecoes>["save"];
  totalProj: number;
  totalReal: number;
  onOpenInadimplencia: () => void;
}) {
  const toneIcon =
    tone === "rose"
      ? "text-rose-300 bg-rose-500/10 border-rose-500/30"
      : "text-emerald-300 bg-emerald-500/10 border-emerald-500/30";
  const totalPct = totalProj > 0 ? Math.min(100, Math.round((totalReal / totalProj) * 100)) : 0;

  return (
    <Card className={`p-4 bg-[#0a0f1d] ${tone === "rose" ? "border-rose-500/50" : "border-emerald-500/50"}`}>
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
        <div className="text-right">
          <div className="text-xs uppercase tracking-wide text-white/60">
            {mode === "cancel" ? "Cancelados / projetado" : "Retidos / projetado"}
          </div>
          <div className="text-base font-bold text-white">
            <span className={tone === "rose" ? "text-rose-300" : "text-emerald-300"}>
              {totalReal}
            </span>
            <span className="text-white/60"> / {totalProj}</span>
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
  tone: "rose" | "emerald";
  canEdit: boolean;
  save: ReturnType<typeof useK2CobProjecoes>["save"];
  onOpenInadimplencia: () => void;
}) {
  const projField = mode === "cancel" ? "projetado_cancel" : "projetado_retido";
  const realField = mode === "cancel" ? "real_cancel" : "real_retido";
  const proj = row[projField];
  const real = row[realField];
  const projAuto = row.auto[projField];
  const realAuto = row.auto[realField];
  const pct = proj > 0 ? Math.min(100, Math.round((real / proj) * 100)) : 0;
  const barColor =
    tone === "rose"
      ? "bg-rose-500"
      : "bg-emerald-500";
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
            tone={tone === "rose" ? "text-rose-300" : "text-emerald-300"}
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
