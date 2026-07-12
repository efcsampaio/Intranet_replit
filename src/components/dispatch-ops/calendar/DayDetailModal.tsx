import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, TrendingUp, XCircle, MessageCircle, CheckCircle2, ArrowRightCircle } from "lucide-react";
import { useDayReport, type ScheduleRow } from "@/hooks/useDispatchCalendar";
import { CAMPAIGN_BY_KEY, type CalendarCampaignKey } from "./campaigns";

export function DayDetailModal({
  date, open, onClose, schedules,
}: {
  date: string | null;
  open: boolean;
  onClose: () => void;
  schedules: ScheduleRow[];
}) {
  const { data, isLoading } = useDayReport(open ? date : null);

  const activeKeys = new Set<CalendarCampaignKey>(schedules.map((s) => s.campaign_key));

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-3xl w-[calc(100vw-1.5rem)] max-h-[85vh] overflow-y-auto p-4 md:p-6 bg-slate-900 border-white/10 text-white">
        <DialogHeader>
          <DialogTitle className="text-white text-base md:text-lg pr-8 break-words">
            Disparos de {date && new Date(`${date}T12:00:00-03:00`).toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", year: "numeric" })}
          </DialogTitle>
        </DialogHeader>

        {isLoading && (
          <div className="flex items-center gap-2 text-white/60 text-sm py-8 justify-center">
            <Loader2 className="h-4 w-4 animate-spin" /> Agregando métricas…
          </div>
        )}

        {data && (
          <div className="space-y-3">
            {data.items
              .filter((i) => !CAMPAIGN_BY_KEY[i.campaign_key]?.hidden)
              .filter((i) => activeKeys.has(i.campaign_key) || i.sent > 0 || i.carryover_in > 0)
              .map((it) => {
                const def = CAMPAIGN_BY_KEY[it.campaign_key];
                return (
                  <div key={it.campaign_key} className="rounded-xl border border-white/10 bg-white/5 p-3">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <span className="h-2 w-2 rounded-full" style={{ background: def?.color ?? "#888" }} />
                        <span className="font-semibold">{def?.label ?? it.campaign_key}</span>
                        {it.status && <span className="text-[10px] uppercase tracking-wide text-white/40 border border-white/10 rounded px-1.5 py-0.5">{it.status}</span>}
                      </div>
                      <div className="text-xs text-white/50">
                        Meta do dia: <span className="text-white/80 font-semibold">{it.scheduled_cap}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-xs">
                      <Metric icon={<TrendingUp className="h-3 w-3" />} label="Disparados" value={it.sent} tone="cyan" />
                      <Metric icon={<XCircle className="h-3 w-3" />} label="Falhas" value={it.failed} tone="rose" />
                      <Metric icon={<MessageCircle className="h-3 w-3" />} label="Interagiram" value={it.interagiu} tone="violet" />
                      <Metric icon={<CheckCircle2 className="h-3 w-3" />} label="Finalizados c/ sucesso" value={it.success} tone="emerald" />
                      <Metric icon={<ArrowRightCircle className="h-3 w-3" />} label="Reagendados p/ hoje" value={it.carryover_in} tone="amber" />
                    </div>

                    {it.breakdown && it.breakdown.length > 0 && (
                      <div className="mt-2 rounded-lg border border-white/10 bg-black/20 p-2">
                        <div className="text-[10px] uppercase tracking-wider text-white/50 mb-1">Mailling do dia</div>
                        <ul className="text-xs text-white/80 space-y-1">
                          {it.breakdown.map((b) => (
                            <li key={b.template_name} className="flex items-center justify-between gap-2">
                              <span className="truncate">{b.mailling}</span>
                              <span className="text-white/60 shrink-0">
                                <span className="text-cyan-300 font-semibold">{b.sent}</span> disparados
                                {" · "}<span className="text-violet-300">{b.interagiu}</span> interagiram
                                {" · "}<span className="text-emerald-300">{b.success}</span> ok
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                );
              })}

            {data.carryover_in_details.length > 0 && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
                <div className="text-xs font-semibold text-amber-200 mb-2">Clientes reagendados para hoje</div>
                <ul className="text-xs text-white/70 space-y-1">
                  {data.carryover_in_details
                    .filter((c) => !CAMPAIGN_BY_KEY[c.campaign_key as CalendarCampaignKey]?.hidden)
                    .map((c, idx) => (
                    <li key={idx} className="flex items-center justify-between">
                      <span>
                        {CAMPAIGN_BY_KEY[c.campaign_key as CalendarCampaignKey]?.label ?? c.campaign_key} —
                        1º disparo em {new Date(`${c.from_date}T12:00:00-03:00`).toLocaleDateString("pt-BR")}
                        {c.mailling && <span className="text-white/40"> · mailling {c.mailling}</span>}
                        <span className="text-white/40"> · {c.reason}</span>
                      </span>
                      <span className="font-semibold text-amber-200">{c.count}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Metric({
  icon, label, value, tone,
}: { icon: React.ReactNode; label: string; value: number; tone: "cyan" | "rose" | "violet" | "emerald" | "amber" }) {
  const toneClass: Record<string, string> = {
    cyan: "text-cyan-300 border-cyan-400/20 bg-cyan-500/5",
    rose: "text-rose-300 border-rose-400/20 bg-rose-500/5",
    violet: "text-violet-300 border-violet-400/20 bg-violet-500/5",
    emerald: "text-emerald-300 border-emerald-400/20 bg-emerald-500/5",
    amber: "text-amber-300 border-amber-400/20 bg-amber-500/5",
  };
  return (
    <div className={`rounded-lg border p-2 ${toneClass[tone]}`}>
      <div className="flex items-center gap-1 opacity-70 uppercase tracking-wide text-[10px]">
        {icon} {label}
      </div>
      <div className="text-lg font-bold mt-0.5">{value}</div>
    </div>
  );
}
