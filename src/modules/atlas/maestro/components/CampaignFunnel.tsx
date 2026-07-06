import type { CampaignLead } from "../providers/types";
import { STAGES, STAGE_LABEL, STAGE_COLOR } from "../services/FunnelStageMachine";
import { calculateMetrics } from "../services/CampaignMetricsCalculator";

export function CampaignFunnel({ leads, onPickStage }: { leads: CampaignLead[]; onPickStage?: (s: string) => void }) {
  const m = calculateMetrics(leads);
  const max = Math.max(1, ...STAGES.map((s) => m.por_stage[s]));
  return (
    <div className="space-y-1.5">
      {STAGES.map((s) => {
        const count = m.por_stage[s];
        const pct = (count / max) * 100;
        return (
          <button
            key={s}
            onClick={() => onPickStage?.(s)}
            className="w-full text-left group"
            disabled={!onPickStage}
          >
            <div className="flex items-center gap-2 text-xs">
              <div className="w-32 text-slate-300 truncate">{STAGE_LABEL[s]}</div>
              <div className="flex-1 h-4 bg-slate-900/60 rounded overflow-hidden border border-white/5">
                <div className="h-full rounded" style={{ width: `${pct}%`, backgroundColor: STAGE_COLOR[s], opacity: 0.75 }} />
              </div>
              <div className="w-10 text-right font-mono text-slate-200">{count}</div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
