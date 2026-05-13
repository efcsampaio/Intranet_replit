import { useMemo } from "react";
import { Sun, Sunset, Moon, HelpCircle, Activity } from "lucide-react";
import { glassCardClass, sectionTitleClass } from "@/lib/theme";
import type { InstallationContact } from "@/hooks/useAgendaInstalacoes";

type Props = {
  rows: InstallationContact[];
};

type Bucket = {
  key: string;
  label: string;
  Icon: typeof Sun;
  horario?: string;
  agendadas: number;
  execucao: number;
  finalizadas: number;
  total: number;
};

const PERIODO_META: Record<string, { label: string; Icon: typeof Sun; horario?: string }> = {
  manha: { label: "Manhã", Icon: Sun, horario: "8h às 12h" },
  tarde: { label: "Tarde", Icon: Sunset, horario: "13h às 17h" },
  noite: { label: "Noite", Icon: Moon, horario: "18h às 20h" },
};

function periodoFromHour(h: number): keyof typeof PERIODO_META | null {
  if (h >= 13 && h < 18) return "tarde";
  if (h >= 18) return "noite";
  if (h >= 5 && h < 13) return "manha";
  return null;
}

function hourFromValue(value: unknown): number | null {
  const text = String(value ?? "").trim();
  if (!text || /^\d{4}-\d{2}-\d{2}$/.test(text)) return null;

  if (/(?:z|[+-]\d{2}:?\d{2})$/i.test(text)) {
    const d = new Date(text);
    return Number.isNaN(d.getTime()) ? null : d.getHours();
  }

  const timeOnly = text.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (timeOnly) {
    if (timeOnly[1] === "00" && timeOnly[2] === "00" && (!timeOnly[3] || timeOnly[3] === "00")) return null;
    const h = Number(timeOnly[1]);
    return Number.isFinite(h) ? h : null;
  }

  const dateTime = text.match(/[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (dateTime) {
    if (dateTime[1] === "00" && dateTime[2] === "00" && (!dateTime[3] || dateTime[3] === "00")) return null;
    const h = Number(dateTime[1]);
    return Number.isFinite(h) ? h : null;
  }

  return null;
}

function normalizePeriodo(raw: string | null | undefined, scheduledAt?: string | null): keyof typeof PERIODO_META {
  const s = (raw ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  if (s.startsWith("manh")) return "manha";
  if (s.startsWith("tard")) return "tarde";
  if (s.startsWith("noit")) return "noite";
  // Fallback: deriva do horário agendado quando o período não foi informado
  if (scheduledAt) {
    const fromSched = periodoFromHour(new Date(scheduledAt).getHours());
    if (fromSched) return fromSched;
  }
  return "manha";
}

// Para OSs finalizadas, o período do agendamento pode estar incorreto/genérico.
// Quando possível, usa o horário real de finalização da OS antes de qualquer fallback.
function bucketKeyFor(i: InstallationContact): keyof typeof PERIODO_META {
  const rawPeriodo = i.periodo;

  if (isFinished(i)) {
    const finishedHour = [
      i.data_finalizacao,
      i.data_fechamento,
      i.data_final,
      i.data_hora_final,
      i.hora_fim,
      i.updated_at,
    ].map(hourFromValue).find((h): h is number => h !== null);
    const fromFinished = finishedHour !== undefined ? periodoFromHour(finishedHour) : null;
    if (fromFinished) return fromFinished;
  }
  return normalizePeriodo(rawPeriodo, i.scheduled_at);
}

function isFinished(i: InstallationContact) {
  return (
    (i.status_contato as string) === "finalizada" ||
    (i.status_contato as string) === "concluida" ||
    String(i.status_ixc ?? "").toUpperCase() === "F"
  );
}
function isExecucao(i: InstallationContact) {
  return String(i.status_ixc ?? "").toUpperCase() === "EX" && !isFinished(i);
}

export default function PeriodoChart({ rows }: Props) {
  const buckets = useMemo<Bucket[]>(() => {
    const order: Array<keyof typeof PERIODO_META> = ["manha", "tarde", "noite"];
    const map = new Map<string, Bucket>();
    for (const k of order) {
      map.set(k, {
        key: k,
        label: PERIODO_META[k].label,
        Icon: PERIODO_META[k].Icon,
        horario: PERIODO_META[k].horario,
        agendadas: 0,
        execucao: 0,
        finalizadas: 0,
        total: 0,
      });
    }
    for (const r of rows) {
      const k = bucketKeyFor(r);
      const b = map.get(k)!;
      if (isFinished(r)) b.finalizadas++;
      else if (isExecucao(r)) b.execucao++;
      else b.agendadas++;
      b.total++;
    }
    return order.map((k) => map.get(k)!).filter((b) => b.total > 0);
  }, [rows]);

  const max = Math.max(1, ...buckets.map((b) => b.total));
  const totalGeral = buckets.reduce((acc, b) => acc + b.total, 0);

  if (buckets.length === 0) {
    return null;
  }

  return (
    <div className={glassCardClass + " !px-4 !py-5 sm:!px-6 sm:!py-6 animate-fade-in relative overflow-hidden"}>
      {/* Glow decorativo */}
      <div className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-cyan-500/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -left-24 h-64 w-64 rounded-full bg-emerald-500/10 blur-3xl" />

      <div className="relative flex items-start justify-between flex-wrap gap-3 mb-5">
        <div className="flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-k2-cyan/15">
            <Activity className="h-4 w-4 text-k2-cyan" />
          </div>
          <div>
            <h2 className={sectionTitleClass}>Carga por período</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Distribuição das OSs no período selecionado · {totalGeral} total
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap text-[11px] sm:text-xs">
          <LegendDot color="bg-cyan-400" label="Agendadas" />
          <LegendDot color="bg-amber-400" label="Em execução" pulse />
          <LegendDot color="bg-emerald-400" label="Finalizadas" />
        </div>
      </div>

      <div className="relative space-y-4">
        {buckets.map((b, idx) => {
          const widthPct = (b.total / max) * 100;
          const segs = [
            { val: b.agendadas, cls: "from-cyan-500 to-cyan-400", glow: "shadow-[0_0_18px_rgba(34,211,238,0.45)]" },
            { val: b.execucao,  cls: "from-amber-500 to-amber-400", glow: "shadow-[0_0_18px_rgba(251,191,36,0.5)]" },
            { val: b.finalizadas, cls: "from-emerald-500 to-emerald-400", glow: "shadow-[0_0_18px_rgba(52,211,153,0.45)]" },
          ];
          return (
            <div key={b.key} className="group">
              <div className="flex items-center justify-between mb-1.5 text-xs">
                <div className="flex items-center gap-2 text-slate-200">
                  <b.Icon className="h-3.5 w-3.5 text-slate-300" />
                  <span className="font-medium">{b.label}</span>
                  {b.horario && (
                    <span className="text-[10px] sm:text-[11px] text-slate-400 font-normal">
                      ({b.horario})
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 text-slate-400">
                  {b.execucao > 0 && (
                    <span className="text-amber-300 font-semibold inline-flex items-center gap-1">
                      <span className="relative flex h-2 w-2">
                        <span className="absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75 animate-ping" />
                        <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-400" />
                      </span>
                      {b.execucao} em execução
                    </span>
                  )}
                  <span className="text-slate-100 font-semibold tabular-nums">{b.total}</span>
                </div>
              </div>

              {/* Trilho */}
              <div className="relative h-9 sm:h-10 rounded-xl bg-white/[0.04] border border-white/10 overflow-hidden backdrop-blur-sm">
                {/* Barra do período (largura proporcional ao maior período) */}
                <div
                  className="absolute inset-y-0 left-0 flex transition-all duration-700 ease-out"
                  style={{ width: `${widthPct}%`, animationDelay: `${idx * 80}ms` }}
                >
                  {segs.map((s, i) => {
                    if (s.val === 0) return null;
                    const segPct = (s.val / b.total) * 100;
                    return (
                      <div
                        key={i}
                        className={`relative h-full bg-gradient-to-r ${s.cls} ${s.glow} flex items-center justify-center text-[11px] sm:text-xs font-bold text-slate-900 transition-all`}
                        style={{ width: `${segPct}%` }}
                        title={`${s.val}`}
                      >
                        {segPct > 10 && <span className="drop-shadow-sm">{s.val}</span>}
                      </div>
                    );
                  })}
                </div>

                {/* Brilho deslizante (shimmer) sutil */}
                <div className="pointer-events-none absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity">
                  <div className="absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent via-white/15 to-transparent animate-[shimmer_1.4s_ease-in-out_infinite]" />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <style>{`
        @keyframes shimmer {
          0% { transform: translateX(0); }
          100% { transform: translateX(400%); }
        }
      `}</style>
    </div>
  );
}

function LegendDot({ color, label, pulse }: { color: string; label: string; pulse?: boolean }) {
  return (
    <div className="inline-flex items-center gap-1.5 text-slate-300">
      <span className="relative inline-flex h-2.5 w-2.5">
        {pulse && (
          <span className={`absolute inline-flex h-full w-full rounded-full ${color} opacity-60 animate-ping`} />
        )}
        <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${color}`} />
      </span>
      {label}
    </div>
  );
}
