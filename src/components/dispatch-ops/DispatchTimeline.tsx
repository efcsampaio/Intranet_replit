import { useMemo, useState } from "react";
import type { CampaignRow } from "@/hooks/useDispatchOps";
import { runsForSpDay, spHourFraction, spNowFraction, formatSpTime } from "@/lib/cron";

/** Swimlane 0h–24h SP com marcadores por campanha. */
export default function DispatchTimeline({ campaigns }: { campaigns: CampaignRow[] }) {
  const nowFrac = spNowFraction();
  const [hover, setHover] = useState<{ x: number; y: number; text: string } | null>(null);

  const lanes = useMemo(() => {
    return campaigns
      .filter((c) => !!c.cron_schedule)
      .map((c) => {
        const scheduled = runsForSpDay(c.cron_schedule);
        const executedTimes = c.last_runs.map((r) => new Date(r.started_at));
        return { c, scheduled, executed: c.last_runs, executedTimes };
      });
  }, [campaigns]);

  if (lanes.length === 0) {
    return (
      <div className="rounded-xl border border-white/10 bg-white/5 p-6 text-center text-white/50 text-sm">
        Nenhuma campanha com cron ativo.
      </div>
    );
  }

  const laneHeight = 22;
  const labelWidth = 190;
  const chartWidth = 900;
  const hours = Array.from({ length: 25 }, (_, i) => i);

  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-4 overflow-x-auto relative">
      <div className="text-xs text-white/60 mb-2">
        Hoje · America/Sao_Paulo · linha vermelha = agora
      </div>
      <svg
        width={labelWidth + chartWidth}
        height={lanes.length * laneHeight + 30}
        className="min-w-full"
      >
        {/* eixo horas */}
        {hours.map((h) => {
          const x = labelWidth + (h / 24) * chartWidth;
          return (
            <g key={h}>
              <line x1={x} y1={20} x2={x} y2={lanes.length * laneHeight + 25} stroke="rgba(255,255,255,0.06)" />
              {h % 3 === 0 && (
                <text x={x} y={14} fontSize="10" fill="rgba(255,255,255,0.5)" textAnchor="middle">
                  {String(h).padStart(2, "0")}h
                </text>
              )}
            </g>
          );
        })}

        {/* linha "agora" */}
        <line
          x1={labelWidth + (nowFrac / 24) * chartWidth}
          y1={20}
          x2={labelWidth + (nowFrac / 24) * chartWidth}
          y2={lanes.length * laneHeight + 25}
          stroke="rgba(239,68,68,0.7)"
          strokeWidth={1.5}
        />

        {lanes.map((lane, i) => {
          const y = 25 + i * laneHeight;
          return (
            <g key={lane.c.key}>
              {/* label */}
              <text x={labelWidth - 8} y={y + 12} fontSize="10" fill="rgba(255,255,255,0.75)" textAnchor="end">
                {lane.c.label.length > 28 ? lane.c.label.slice(0, 26) + "…" : lane.c.label}
              </text>
              {/* trilha */}
              <line
                x1={labelWidth}
                y1={y + 8}
                x2={labelWidth + chartWidth}
                y2={y + 8}
                stroke="rgba(255,255,255,0.05)"
              />
              {/* execuções agendadas (cinza) */}
              {lane.scheduled.map((d, k) => {
                const frac = spHourFraction(d);
                const x = labelWidth + (frac / 24) * chartWidth;
                const isFuture = frac > nowFrac;
                return (
                  <circle
                    key={`s-${k}`}
                    cx={x}
                    cy={y + 8}
                    r={2}
                    fill={isFuture ? "rgba(148,163,184,0.5)" : "rgba(148,163,184,0.25)"}
                  />
                );
              })}
              {/* execuções reais (sobrescreve por cima) */}
              {lane.executed.map((r, k) => {
                const d = new Date(r.started_at);
                // só render se for hoje SP
                const spDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
                const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
                if (spDate !== today) return null;
                const frac = spHourFraction(d);
                const x = labelWidth + (frac / 24) * chartWidth;
                const color =
                  r.status === "failed"
                    ? "#ef4444"
                    : r.status === "empty" || r.sent === 0
                    ? "#facc15"
                    : "#10b981";
                const text = `${lane.c.label}\n${formatSpTime(d)} · sent ${r.sent} · falha ${r.failed} · block ${r.blocked}`;
                return (
                  <circle
                    key={`e-${k}`}
                    cx={x}
                    cy={y + 8}
                    r={4}
                    fill={color}
                    stroke="rgba(0,0,0,0.4)"
                    onMouseEnter={(e) =>
                      setHover({ x: e.clientX, y: e.clientY, text })
                    }
                    onMouseLeave={() => setHover(null)}
                    style={{ cursor: "pointer" }}
                  />
                );
              })}
            </g>
          );
        })}
      </svg>

      {hover && (
        <div
          className="fixed z-50 pointer-events-none rounded bg-black/90 px-2 py-1 text-[11px] text-white whitespace-pre shadow-lg"
          style={{ left: hover.x + 12, top: hover.y + 12 }}
        >
          {hover.text}
        </div>
      )}

      <div className="mt-3 flex gap-4 text-[10px] text-white/50">
        <span>🟢 executado (sent&gt;0)</span>
        <span>🟡 vazio / 0 envios</span>
        <span>🔴 falha</span>
        <span>⚪ agendado</span>
      </div>
    </div>
  );
}
