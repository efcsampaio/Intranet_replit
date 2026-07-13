import { useState, useEffect } from "react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TrendingDown, ShieldCheck, Lock, ExternalLink, History, CalendarClock } from "lucide-react";
import {
  useK2CobProjecoes,
  FONTE_LABELS,
  type ProjecaoFonte,
  type ProjecaoRow,
} from "@/hooks/useK2CobProjecoes";
import { useK2CobInadimplenciaTitulos } from "@/hooks/useK2CobInadimplenciaTitulos";
import { useK2CobInadimplenciaBaselineStats } from "@/hooks/useK2CobInadimplenciaBaselineStats";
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
  // Regra: inadimplência = último mês FECHADO (base(fechado) - base(fechado-1)).
  // Meses correntes/futuros ainda têm todas as faturas em status=A (ninguém pagou),
  // então só o último mês encerrado representa inadimplência real.
  const lastClosed = (() => {
    const nowSp = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date());
    const [y, m] = nowSp.split("-").map(Number);
    const prevY = m === 1 ? y - 1 : y;
    const prevM = m === 1 ? 12 : m - 1;
    return { ano: prevY, mes: prevM };
  })();
  const inadTitulos = useK2CobInadimplenciaTitulos(lastClosed.ano, lastClosed.mes);
  const baselineStats = useK2CobInadimplenciaBaselineStats(lastClosed.ano, lastClosed.mes);
  const { user } = useAuth();
  const canEdit = user?.role === "admin" || user?.role === "supervisor";
  const [filter, setFilter] = useState<AlvoListFilter | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  // ─────────────────────────────────────────────────────────────────────────
  // Card MÊS ATUAL – linha "Inadimplência"
  // Regra oficial (safra M-2 do IXC):
  //   - projetado (congelado no dia 1º do mês) = títulos em aberto AGORA na
  //     janela IXC do mês M-2 (com rollover fim de semana), contrato ativo.
  //     Persistido em `k2cob_projecoes_mensais` (fonte='inadimplencia').
  //   - restante_atual = mesma query, mas recalculada ao vivo (cai conforme
  //     clientes vão pagando).
  //   - retido = projetado − restante_atual.
  // Ex.: Julho/2026 usa safra Maio (01/05 → 01/06, com rollover). No dia 1º:
  //   projetado = 295 títulos (foto do IXC). No dia 13: restante = 297 e
  //   retido = 0 até que quitações comecem.
  const safraAtual = (() => {
    const m2 = current.mes - 2;
    if (m2 >= 1) return { ano: current.ano, mes: m2 };
    return { ano: current.ano - 1, mes: m2 + 12 };
  })();
  const safraTitulos = useK2CobInadimplenciaTitulos(safraAtual.ano, safraAtual.mes);
  const restanteAtualSafra = safraTitulos.target?.clientes ?? 0;

  // Projetado congelado – lido diretamente de k2cob_projecoes_mensais para
  // ignorar o override "auto" que o hook aplica na inadimplência.
  const [projetadoCongelado, setProjetadoCongelado] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("k2cob_projecoes_mensais" as any)
        .select("projetado_cancel")
        .eq("ano", current.ano)
        .eq("mes", current.mes)
        .eq("fonte", "inadimplencia")
        .maybeSingle();
      if (cancelled) return;
      const v = Number((data as any)?.projetado_cancel ?? 0);
      setProjetadoCongelado(v > 0 ? v : null);
    })();
    return () => { cancelled = true; };
  }, [current.ano, current.mes]);

  // ─────────────────────────────────────────────────────────────────────────
  // Card PRÓXIMO MÊS – linha "Inadimplência" (mantém a lógica antiga:
  // delta base(fechado)−base(fechado-1) + retidos do baseline persistido).
  const netDeltaAtual = inadTitulos.projecao_titulos;
  const retidosBaseline = baselineStats.retidos_titulos;
  const projetadoInicial = netDeltaAtual + retidosBaseline;

  const nextRowsOverride: ProjecaoRow[] = next.rows.map((r) =>
    r.fonte === "inadimplencia"
      ? {
          ...r,
          projetado_cancel: projetadoInicial,
          projetado_retido: projetadoInicial,
          real_retido: retidosBaseline,
          auto: { ...r.auto, real_retido: true },
        }
      : r
  );
  const nextTotalProjOverride = nextRowsOverride.reduce((s, r) => s + r.projetado_cancel, 0);
  const nextTotalRealOverride = nextRowsOverride.reduce((s, r) => s + r.real_retido, 0);

  // Override do mês corrente aplicando projetado congelado + retido dinâmico.
  const currentRowsOverride: ProjecaoRow[] = current.rows.map((r) => {
    if (r.fonte !== "inadimplencia" || projetadoCongelado == null) return r;
    const projInicial = projetadoCongelado;
    const retido = Math.max(0, projInicial - restanteAtualSafra);
    return {
      ...r,
      projetado_cancel: projInicial,
      projetado_retido: projInicial,
      real_cancel: retido,
      auto: { ...r.auto, real_cancel: true, projetado_cancel: true, projetado_retido: true },
    };
  });
  const currentTotalProjOverride = currentRowsOverride.reduce((s, r) => s + r.projetado_cancel, 0);
  const currentTotalRealOverride = currentRowsOverride.reduce((s, r) => s + r.real_cancel, 0);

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
          subtitle={`${MES_LABELS[current.mes - 1]}/${current.ano}`}
          icon={<TrendingDown className="h-4 w-4" />}
          tone="rose"
          mode="cancel"
          rows={currentRowsOverride}
          loading={current.loading || projetadoCongelado === null || safraTitulos.loading}
          canEdit={canEdit}
          save={current.save}
          totalProj={currentTotalProjOverride}
          totalReal={currentTotalRealOverride}
          onOpenInadimplencia={() => openInadimplencia("cancel")}
        />
        <ProjecaoCard
          title="Projeção próximo mês"
          subtitle={`${MES_LABELS[next.mes - 1]}/${next.ano}`}
          icon={<CalendarClock className="h-4 w-4" />}
          tone="amber"
          mode="retido_vs_cancel"
          rows={nextRowsOverride}
          loading={next.loading || inadTitulos.loading || baselineStats.loading}
          canEdit={false}
          save={next.save}
          totalProj={nextTotalProjOverride}
          totalReal={nextTotalRealOverride}
          unitLabel="títulos"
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
  unitLabel,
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
  unitLabel?: string;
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
  const pctRetidoTotal = totalProj > 0 ? (totalReal / totalProj) * 100 : 0;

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
              {unitLabel && <span className="text-white/50 text-xs font-medium ml-1">{unitLabel}</span>}
            </div>
            <div className="text-[11px] text-white/60 mt-0.5">
              <span className={accentText}>{pctRetidoTotal.toFixed(1).replace(".", ",")}%</span> retido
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
      <div className="flex justify-between text-[11px] text-white/60 mt-1">
        {isInad ? (
          <span>A reter = {proj - real}</span>
        ) : (
          <span>Total {real + proj}</span>
        )}
        <span>
          <span className={accentText}>
            {(isInad
              ? proj > 0
                ? (real / proj) * 100
                : 0
              : real + proj > 0
              ? (real / (real + proj)) * 100
              : 0
            ).toFixed(1).replace(".", ",")}%
          </span>{" "}
          retido
        </span>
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
