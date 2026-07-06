import type { TimelineEvent } from "../providers/types";
import { cn } from "@/lib/utils";

function hhmm(iso: string) {
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
}

const SEV: Record<TimelineEvent["severity"], string> = {
  info: "bg-white/40", warn: "bg-yellow-300", success: "bg-emerald-400", error: "bg-red-400",
};

export function CopilotTimeline({ events }: { events: TimelineEvent[] }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-[#0a1836]/60">
      <div className="border-b border-white/10 px-5 py-3">
        <h3 className="text-sm font-semibold text-white">Timeline</h3>
      </div>
      {events.length === 0 ? (
        <div className="px-5 py-6 text-sm text-white/60">Sem eventos recentes.</div>
      ) : (
        <ul className="max-h-[520px] space-y-3 overflow-auto p-5">
          {events.map((e) => (
            <li key={e.id} className="flex gap-3">
              <div className="mt-1 flex flex-col items-center">
                <span className={cn("h-2 w-2 rounded-full", SEV[e.severity])} />
                <span className="mt-1 h-full w-px bg-white/10" />
              </div>
              <div className="min-w-0">
                <div className="text-xs text-white/50">{hhmm(e.created_at)}</div>
                <div className="text-sm text-white">{e.titulo}</div>
                {e.descricao && <div className="text-xs text-white/60">{e.descricao}</div>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
