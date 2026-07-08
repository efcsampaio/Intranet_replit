import { useMemo } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Info, TrendingDown, TrendingUp, Minus, Camera } from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  LabelList,
} from "recharts";
import { useK2CobProjecaoSnapshots } from "@/hooks/useK2CobProjecaoSnapshots";
import {
  FONTE_LABELS,
  FONTES_ORDER,
  type ProjecaoFonte,
} from "@/hooks/useK2CobProjecoes";
import { tooltipStyle } from "@/lib/theme";

const MARGEM = 3;

function addMonth(y: number, m: number, delta: number) {
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1 };
}

function saoPauloToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const [y, m, d] = parts.split("-").map(Number);
  return { y, m, d };
}

function fmtDate(iso: string) {
  return new Date(iso + "T00:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

function statusColor(delta: number) {
  if (Math.abs(delta) <= MARGEM) return { hex: "#f59e0b", label: "Estável", cls: "text-amber-300 bg-amber-500/10 border-amber-500/30" };
  if (delta < 0) return { hex: "#10b981", label: "Melhor", cls: "text-emerald-300 bg-emerald-500/10 border-emerald-500/30" };
  return { hex: "#ef4444", label: "Pior", cls: "text-red-300 bg-red-500/10 border-red-500/30" };
}

export default function K2CobProjecaoComparativo() {
  const today = saoPauloToday();
  const current = { ano: today.y, mes: today.m };
  const next = addMonth(today.y, today.m, 1);

  // Buscamos snapshots dos DOIS "próximos meses":
  // - projeção próximo mês tirada durante o mês atual  → target = mês seguinte
  // - projeção próximo mês tirada durante o mês passado → target = mês atual
  const prev = addMonth(today.y, today.m, -1);
  const targets = [next, current, prev].map((t) => ({ ano: t.y, mes: t.m }));

  const { data: snapshots = [], isLoading } = useK2CobProjecaoSnapshots(targets, 90);

  // Snapshot mais recente da projeção do próximo mês (mês vigente + 1) — "hoje"
  const latestNextByFonte = useMemo(() => {
    const map = new Map<ProjecaoFonte, { row: any; date: string }>();
    for (const r of snapshots) {
      if (r.ano !== next.y || r.mes !== next.m) continue;
      const existing = map.get(r.fonte);
      if (!existing || r.snapshot_date > existing.date) {
        map.set(r.fonte, { row: r, date: r.snapshot_date });
      }
    }
    return map;
  }, [snapshots, next.y, next.m]);

  // Comparativo: snapshot do mês passado (na mesma "posição relativa" – i.e. quando o mês atual era o "próximo mês")
  // Usamos o snapshot mais recente cujo target = current (mês vigente), o que corresponde ao snapshot feito no mês anterior.
  const compareByFonte = useMemo(() => {
    const map = new Map<ProjecaoFonte, { row: any; date: string }>();
    for (const r of snapshots) {
      if (r.ano !== current.ano || r.mes !== current.mes) continue;
      const existing = map.get(r.fonte);
      if (!existing || r.snapshot_date > existing.date) {
        map.set(r.fonte, { row: r, date: r.snapshot_date });
      }
    }
    return map;
  }, [snapshots, current.ano, current.mes]);

  const barData = useMemo(() => {
    return FONTES_ORDER.map((fonte) => {
      const now = latestNextByFonte.get(fonte)?.row?.projetado_cancel ?? 0;
      const past = compareByFonte.get(fonte)?.row?.projetado_cancel ?? 0;
      const hasPast = compareByFonte.has(fonte);
      return {
        fonte,
        label: FONTE_LABELS[fonte],
        atual: now,
        anterior: past,
        delta: hasPast ? now - past : null,
      };
    });
  }, [latestNextByFonte, compareByFonte]);

  // Série diária: snapshots do próximo mês (mês vigente + 1) ao longo dos dias
  const dailySeries = useMemo(() => {
    // agrega por snapshot_date × fonte para o target `next`
    const buckets = new Map<string, any>();
    for (const r of snapshots) {
      if (r.ano !== next.y || r.mes !== next.m) continue;
      const key = r.snapshot_date;
      if (!buckets.has(key)) buckets.set(key, { date: key, label: fmtDate(key) });
      const b = buckets.get(key);
      b[r.fonte] = r.projetado_cancel;
    }
    return Array.from(buckets.values()).sort((a, b) => a.date.localeCompare(b.date));
  }, [snapshots, next.y, next.m]);

  const monthLabel = (y: number, m: number) =>
    new Date(y, m - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });

  if (isLoading) {
    return (
      <Card className="p-6 border-white/10 bg-white/[0.02]">
        <p className="text-sm text-slate-400">Carregando comparativo…</p>
      </Card>
    );
  }

  const hasAnyComparison = barData.some((r) => r.delta !== null);

  return (
    <Card className="p-5 border-white/10 bg-white/[0.02] space-y-5">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <div className="flex items-center gap-2">
            <Camera className="h-4 w-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-white">
              Comparativo — Projeção do próximo mês
            </h3>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Foto diária do card "Projeção próximo mês" ({monthLabel(next.y, next.m)}) comparada com o
            snapshot do mês anterior ({monthLabel(prev.y, prev.m)} → projetava {monthLabel(current.ano, current.mes)}).
            Margem de ±{MARGEM} sinaliza estabilidade.
          </p>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-400" /> Melhor</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-amber-400" /> Estável (±{MARGEM})</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-red-400" /> Pior</span>
        </div>
      </div>

      {!hasAnyComparison && (
        <div className="flex items-start gap-2 rounded-lg border border-cyan-500/20 bg-cyan-500/5 p-3 text-xs text-cyan-100">
          <Info className="h-4 w-4 mt-0.5 shrink-0" />
          <span>
            Ainda não há histórico do mês anterior para comparar. O snapshot é gravado automaticamente
            todo dia às 00h10 (SP) — o comparativo passa a ficar completo a partir do próximo ciclo mensal.
            Enquanto isso, o gráfico já mostra a evolução diária da projeção atual.
          </span>
        </div>
      )}

      {/* Cards por fonte */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {barData.map((r) => {
          const color = r.delta === null ? null : statusColor(r.delta);
          const Icon = r.delta === null ? Minus : r.delta < 0 ? TrendingDown : r.delta > 0 ? TrendingUp : Minus;
          return (
            <div
              key={r.fonte}
              className={`rounded-xl border p-3 ${
                color ? color.cls : "border-white/10 bg-white/[0.03] text-slate-300"
              }`}
            >
              <div className="text-[11px] uppercase tracking-wide opacity-80">{r.label}</div>
              <div className="mt-1 flex items-end justify-between gap-2">
                <div>
                  <div className="text-2xl font-bold text-white">{r.atual}</div>
                  <div className="text-[10px] opacity-70">
                    {r.delta === null ? "sem histórico" : `vs ${r.anterior} (mês ant.)`}
                  </div>
                </div>
                {r.delta !== null && (
                  <Badge variant="outline" className="text-[10px] font-semibold gap-1 border-current">
                    <Icon className="h-3 w-3" />
                    {r.delta > 0 ? "+" : ""}
                    {r.delta}
                  </Badge>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Barras lado a lado por fonte */}
      <div className="h-[280px]">
        <ResponsiveContainer>
          <BarChart data={barData} margin={{ top: 20, right: 20, left: 0, bottom: 10 }}>
            <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
            <XAxis dataKey="label" tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} />
            <Tooltip {...tooltipStyle} cursor={{ fill: "rgba(34,211,238,0.06)" }} />
            <Legend wrapperStyle={{ fontSize: 11, color: "#94a3b8" }} />
            <Bar dataKey="anterior" name={`Snapshot ${monthLabel(prev.y, prev.m)}`} fill="#64748b" radius={[4, 4, 0, 0]}>
              <LabelList dataKey="anterior" position="top" fill="#cbd5e1" fontSize={10} />
            </Bar>
            <Bar dataKey="atual" name={`Snapshot ${monthLabel(today.y, today.m)}`} radius={[4, 4, 0, 0]}>
              <LabelList dataKey="atual" position="top" fill="#e2e8f0" fontSize={10} />
              {barData.map((r, i) => (
                <Cell key={i} fill={r.delta === null ? "#22d3ee" : statusColor(r.delta).hex} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Evolução diária */}
      {dailySeries.length > 1 && (
        <div>
          <div className="text-xs text-slate-400 mb-2">
            Evolução diária da projeção de {monthLabel(next.y, next.m)}
          </div>
          <div className="h-[240px]">
            <ResponsiveContainer>
              <BarChart data={dailySeries} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip {...tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: 11, color: "#94a3b8" }} />
                <Bar dataKey="mudanca_endereco" name="Mudança" stackId="a" fill="#22d3ee" />
                <Bar dataKey="inadimplencia" name="Inadimplência" stackId="a" fill="#f59e0b" />
                <Bar dataKey="insatisfacao" name="Insatisfação" stackId="a" fill="#a78bfa" />
                <Bar dataKey="outros" name="Outros" stackId="a" fill="#64748b" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </Card>
  );
}

// Recharts Cell precisa ser importado separadamente
import { Cell } from "recharts";
