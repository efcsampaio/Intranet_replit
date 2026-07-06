import type { InsightPriority } from "../providers/types";
import { cn } from "@/lib/utils";

const CFG: Record<InsightPriority, { label: string; ring: string; text: string }> = {
  critica: { label: "Críticos", ring: "ring-red-500/50 bg-red-500/10", text: "text-red-300" },
  alta:    { label: "Altos",    ring: "ring-orange-400/50 bg-orange-500/10", text: "text-orange-300" },
  media:   { label: "Médios",   ring: "ring-yellow-400/40 bg-yellow-500/10", text: "text-yellow-200" },
  baixa:   { label: "Baixos",   ring: "ring-white/15 bg-white/5", text: "text-white/70" },
};

export interface StripCounts { critica: number; alta: number; media: number; baixa: number; }

export function InsightSummaryStrip({
  counts, active, onChange,
}: { counts: StripCounts; active: InsightPriority | "todos"; onChange: (p: InsightPriority | "todos") => void }) {
  const items: (InsightPriority | "todos")[] = ["todos", "critica", "alta", "media", "baixa"];
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((p) => {
        if (p === "todos") {
          const total = counts.critica + counts.alta + counts.media + counts.baixa;
          return (
            <button key="todos" onClick={() => onChange("todos")}
              className={cn("rounded-xl border px-4 py-3 text-left transition ring-1 ring-white/10 bg-white/5",
                active === "todos" && "ring-2 ring-k2-cyan bg-k2-cyan/10")}>
              <div className="text-xs uppercase text-white/60">Todos</div>
              <div className="text-xl font-semibold text-white">{total}</div>
            </button>
          );
        }
        const c = CFG[p];
        const n = counts[p];
        return (
          <button key={p} onClick={() => onChange(p)}
            className={cn("rounded-xl border px-4 py-3 text-left transition ring-1", c.ring,
              active === p && "ring-2 ring-k2-cyan")}>
            <div className={cn("text-xs uppercase", c.text)}>{c.label}</div>
            <div className="text-xl font-semibold text-white">{n}</div>
          </button>
        );
      })}
    </div>
  );
}
