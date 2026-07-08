import { Clock, Zap, Activity, Send, XCircle, Ban } from "lucide-react";
import type { CampaignRow } from "@/hooks/useDispatchOps";
import { detectAlerts } from "./alerts";
import { formatSpTime } from "@/lib/cron";

const grupoColor: Record<string, string> = {
  renovacao: "border-emerald-500/40 bg-emerald-500/5",
  lembrete: "border-yellow-500/40 bg-yellow-500/5",
  k2cob: "border-red-500/40 bg-red-500/5",
  winback: "border-slate-500/40 bg-slate-500/5",
  agenda: "border-blue-500/40 bg-blue-500/5",
  atlas: "border-purple-500/40 bg-purple-500/5",
  outros: "border-white/10 bg-white/5",
};

const statusDot: Record<string, string> = {
  ok: "bg-emerald-400",
  partial: "bg-yellow-400",
  failed: "bg-red-400",
  empty: "bg-slate-500",
  running: "bg-blue-400 animate-pulse",
};

export default function CampaignCard({ c }: { c: CampaignRow }) {
  const alerts = detectAlerts(c);
  const tone = grupoColor[c.grupo] ?? grupoColor.outros;

  return (
    <div className={`rounded-xl border ${tone} p-4 space-y-3`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-semibold text-sm text-white truncate">{c.label}</h3>
          <p className="text-xs text-white/50 truncate">{c.edge_function}</p>
        </div>
        {c.persona && (
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-white/70 shrink-0">
            {c.persona}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 text-xs text-white/60">
        <Clock className="h-3 w-3" />
        <span className="truncate">{c.cadencia_humana ?? "—"}</span>
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg bg-black/20 px-2 py-1.5">
          <div className="text-white/50 text-[10px]">Realizados hoje</div>
          <div className="text-lg font-semibold text-white flex items-center gap-1">
            <Send className="h-3 w-3 text-emerald-400" />
            {c.sent_today}
          </div>
        </div>
        <div className="rounded-lg bg-black/20 px-2 py-1.5">
          <div className="text-white/50 text-[10px]">Teto teórico/dia</div>
          <div className="text-lg font-semibold text-white/80 flex items-center gap-1">
            <Zap className="h-3 w-3 text-yellow-400" />
            {c.teto_teorico_dia ?? "—"}
          </div>
        </div>
      </div>

      {alerts.length > 0 && (
        <div className="space-y-1">
          {alerts.map((a, i) => (
            <div
              key={i}
              className={`text-[11px] rounded-md px-2 py-1 ${
                a.severity === "red"
                  ? "bg-red-500/15 text-red-200"
                  : a.severity === "orange"
                  ? "bg-orange-500/15 text-orange-200"
                  : "bg-yellow-500/15 text-yellow-200"
              }`}
            >
              <span className="font-medium">⚠ {a.label}:</span> {a.detail}
            </div>
          ))}
        </div>
      )}

      <div>
        <div className="text-[10px] uppercase tracking-wide text-white/40 mb-1 flex items-center gap-1">
          <Activity className="h-3 w-3" /> Últimas 5 execuções
        </div>
        {c.last_runs.length === 0 ? (
          <div className="text-xs text-white/40 italic">Sem histórico registrado</div>
        ) : (
          <div className="space-y-1">
            {c.last_runs.map((r, i) => (
              <div key={i} className="flex items-center gap-2 text-[11px] text-white/70">
                <span className={`h-2 w-2 rounded-full ${statusDot[r.status ?? "empty"]}`} />
                <span className="tabular-nums text-white/50 w-10">
                  {formatSpTime(new Date(r.started_at))}
                </span>
                <span className="text-emerald-300">✓{r.sent}</span>
                {r.failed > 0 && (
                  <span className="text-red-300 flex items-center gap-0.5">
                    <XCircle className="h-2.5 w-2.5" />
                    {r.failed}
                  </span>
                )}
                {r.blocked > 0 && (
                  <span className="text-orange-300 flex items-center gap-0.5">
                    <Ban className="h-2.5 w-2.5" />
                    {r.blocked}
                  </span>
                )}
                {r.pool_size != null && (
                  <span className="text-white/40 ml-auto">pool {r.pool_size}</span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
