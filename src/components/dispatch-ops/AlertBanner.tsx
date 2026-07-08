import { AlertTriangle } from "lucide-react";
import type { CampaignRow } from "@/hooks/useDispatchOps";
import { detectAlerts } from "./alerts";

export default function AlertBanner({ campaigns }: { campaigns: CampaignRow[] }) {
  const alerts = campaigns.flatMap((c) =>
    detectAlerts(c).map((a) => ({ ...a, campaign: c.label, key: c.key })),
  );
  const red = alerts.filter((a) => a.severity === "red").length;
  const orange = alerts.filter((a) => a.severity === "orange").length;
  const yellow = alerts.filter((a) => a.severity === "yellow").length;

  if (alerts.length === 0) {
    return (
      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-300 flex items-center gap-2">
        ✓ Nenhum alerta ativo no momento
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3">
      <div className="flex items-center gap-3 text-sm">
        <AlertTriangle className="h-4 w-4 text-amber-400" />
        <span className="font-medium text-amber-200">
          {alerts.length} alerta{alerts.length > 1 ? "s" : ""} ativo{alerts.length > 1 ? "s" : ""}
        </span>
        <div className="flex gap-2 text-xs">
          {red > 0 && <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-red-300">🔴 {red} crítico</span>}
          {orange > 0 && <span className="rounded-full bg-orange-500/20 px-2 py-0.5 text-orange-300">🟠 {orange} gargalo</span>}
          {yellow > 0 && <span className="rounded-full bg-yellow-500/20 px-2 py-0.5 text-yellow-300">🟡 {yellow} atenção</span>}
        </div>
      </div>
    </div>
  );
}
