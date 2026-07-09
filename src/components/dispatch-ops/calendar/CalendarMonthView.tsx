import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useDispatchCalendar, type ScheduleRow } from "@/hooks/useDispatchCalendar";
import { CAMPAIGN_BY_KEY } from "./campaigns";
import { DayDetailModal } from "./DayDetailModal";
import { ScheduleEditorPopover } from "./ScheduleEditorPopover";
import { RescheduleRulesDrawer } from "./RescheduleRulesDrawer";
import { useAuth } from "@/contexts/AuthContext";

const WEEKDAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

function monthKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function buildGrid(year: number, monthIdx: number) {
  const first = new Date(year, monthIdx, 1);
  const last = new Date(year, monthIdx + 1, 0);
  // segunda = 0
  const startOffset = (first.getDay() + 6) % 7;
  const totalDays = last.getDate();
  const cells: Array<{ date: Date; inMonth: boolean; iso: string }> = [];
  for (let i = 0; i < startOffset; i++) {
    const d = new Date(year, monthIdx, -startOffset + i + 1);
    cells.push({ date: d, inMonth: false, iso: toISO(d) });
  }
  for (let d = 1; d <= totalDays; d++) {
    const dt = new Date(year, monthIdx, d);
    cells.push({ date: dt, inMonth: true, iso: toISO(dt) });
  }
  while (cells.length % 7 !== 0 || cells.length < 35) {
    const last = cells[cells.length - 1].date;
    const next = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1);
    cells.push({ date: next, inMonth: false, iso: toISO(next) });
    if (cells.length >= 42) break;
  }
  return cells;
}
function toISO(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function CalendarMonthView() {
  const { user } = useAuth();
  const canEdit = user?.role === "admin";
  const [cursor, setCursor] = useState(() => new Date());
  const yyyymm = monthKey(cursor);
  const { data: schedules = [], isLoading } = useDispatchCalendar(yyyymm);

  const [openDay, setOpenDay] = useState<string | null>(null);

  const grid = useMemo(() => buildGrid(cursor.getFullYear(), cursor.getMonth()), [cursor]);
  const byDate = useMemo(() => {
    const m = new Map<string, ScheduleRow[]>();
    for (const s of schedules) {
      const arr = m.get(s.scheduled_date) ?? [];
      arr.push(s);
      m.set(s.scheduled_date, arr);
    }
    return m;
  }, [schedules]);

  const todayISO = toISO(new Date());
  const openDayRows = openDay ? (byDate.get(openDay) ?? []) : [];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <button onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))}
            className="rounded-md border border-white/10 bg-white/5 p-1.5 hover:bg-white/10">
            <ChevronLeft className="h-4 w-4 text-white/80" />
          </button>
          <div className="text-lg font-bold text-white capitalize">
            {cursor.toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}
          </div>
          <button onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))}
            className="rounded-md border border-white/10 bg-white/5 p-1.5 hover:bg-white/10">
            <ChevronRight className="h-4 w-4 text-white/80" />
          </button>
          <button onClick={() => setCursor(new Date())}
            className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-xs text-white/70 hover:bg-white/10">
            Hoje
          </button>
        </div>
        <div className="flex items-center gap-2">
          <RescheduleRulesDrawer canEdit={canEdit} />
        </div>
      </div>

      <div className="rounded-xl border border-white/10 overflow-hidden">
        <div className="grid grid-cols-7 bg-white/5 text-[10px] md:text-xs font-semibold text-white/60">
          {WEEKDAYS.map((w) => <div key={w} className="px-1 py-1.5 md:px-2 md:py-2 border-l border-white/5 first:border-l-0">{w}</div>)}
        </div>
        <div className="grid grid-cols-7 auto-rows-[minmax(72px,auto)] md:auto-rows-[minmax(120px,auto)]">
          {grid.map((cell, i) => {
            const rows = byDate.get(cell.iso) ?? [];
            const isToday = cell.iso === todayISO;
            return (
              <div key={i}
                className={`border-l border-t border-white/5 p-1 md:p-1.5 flex flex-col gap-1 ${cell.inMonth ? "bg-slate-900/40" : "bg-slate-900/10 opacity-40"} ${isToday ? "ring-1 ring-inset ring-cyan-400/40" : ""}`}>
                <div className="flex items-center justify-between">
                  <span className={`text-[10px] md:text-xs ${isToday ? "text-cyan-300 font-bold" : "text-white/60"}`}>{cell.date.getDate()}</span>
                  {cell.inMonth && canEdit && (
                    <ScheduleEditorPopover date={cell.iso} canEdit={canEdit}
                      trigger={
                        <button className="hidden md:inline-flex text-white/30 hover:text-white/80 p-0.5 rounded" onClick={(e) => e.stopPropagation()}>
                          <Plus className="h-3 w-3" />
                        </button>
                      } />
                  )}
                </div>

                {/* Mobile: label + cap pills */}
                {cell.inMonth && rows.length > 0 && (
                  <button
                    onClick={() => setOpenDay(cell.iso)}
                    className="md:hidden flex flex-col gap-0.5 items-stretch text-left"
                  >
                    {rows.slice(0, 3).map((r) => {
                      const def = CAMPAIGN_BY_KEY[r.campaign_key];
                      const dim = r.status === "paused" || r.status === "skipped";
                      return (
                        <span
                          key={r.id}
                          className={`flex items-center gap-1 rounded px-1 py-0.5 text-[9px] leading-tight ${dim ? "opacity-40" : ""}`}
                          style={{ background: `${def?.color ?? "#666"}22` }}
                        >
                          <span className="h-1.5 w-1.5 rounded-full flex-shrink-0" style={{ background: def?.color ?? "#888" }} />
                          <span className="truncate text-white/85 font-medium">{def?.label ?? r.campaign_key}</span>
                          <span className="ml-auto text-white/50">{r.cap}</span>
                        </span>
                      );
                    })}
                    {rows.length > 3 && (
                      <span className="text-[9px] text-white/50 leading-none px-1">+{rows.length - 3}</span>
                    )}
                  </button>
                )}

                {/* Desktop: full campaign blocks */}
                <div className="hidden md:flex flex-col gap-1">
                  {rows.map((r) => {
                    const def = CAMPAIGN_BY_KEY[r.campaign_key];
                    const dim = r.status === "paused" || r.status === "skipped";
                    return (
                      <ScheduleEditorPopover key={r.id} date={cell.iso} existing={r} canEdit={canEdit}
                        trigger={
                          <button onClick={(e) => e.stopPropagation()}
                            className={`text-left rounded-md border border-white/10 px-1.5 py-1 text-[10px] leading-tight hover:border-white/30 ${dim ? "opacity-50" : ""}`}
                            style={{ background: `${def?.color ?? "#666"}22` }}
                            title={`${def?.label ?? r.campaign_key} · ${r.cap} · ${r.status}`}>
                            <div className="flex items-center gap-1">
                              <span className="h-1.5 w-1.5 rounded-full flex-shrink-0" style={{ background: def?.color ?? "#888" }} />
                              <span className="font-semibold truncate text-white/90">{def?.label ?? r.campaign_key}</span>
                            </div>
                            <div className="text-white/60">{r.cap} disparos</div>
                            {r.auto_generated && <div className="text-[9px] text-amber-300">reagendado</div>}
                          </button>
                        } />
                    );
                  })}
                  {cell.inMonth && rows.length > 0 && (
                    <button onClick={() => setOpenDay(cell.iso)}
                      className="text-[10px] text-cyan-300 hover:text-cyan-200 text-left mt-0.5">
                      Ver métricas →
                    </button>
                  )}
                </div>
              </div>

            );
          })}
        </div>
      </div>

      {isLoading && <div className="text-xs text-white/50">Carregando calendário…</div>}

      <DayDetailModal date={openDay} open={!!openDay} onClose={() => setOpenDay(null)} schedules={openDayRows} />
    </div>
  );
}
