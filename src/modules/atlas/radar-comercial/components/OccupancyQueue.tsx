// OccupancyQueue — lista visual da fila de oportunidades de uma NAP.
import type { NapOpportunityItem } from "@/modules/atlas/providers/types";

export function OccupancyQueue({ items }: { items: NapOpportunityItem[] }) {
  return (
    <ol className="space-y-1.5">
      {items.map((o, i) => (
        <li
          key={o.address_key}
          className="flex items-start gap-2 rounded-md bg-slate-900/70 border border-white/5 px-2 py-1.5 text-xs"
        >
          <div className="w-6 text-center font-mono text-slate-400">{i + 1}º</div>
          <div className="flex-1 min-w-0">
            <div className="text-slate-100 truncate">
              {o.logradouro || "—"}{o.numero && o.numero !== "SN" ? `, ${o.numero}` : ""}
            </div>
            <div className="text-[10px] text-slate-500 truncate">
              {[o.bairro, o.cidade, o.uf].filter(Boolean).join(" · ")}
              {o.distancia_m != null && ` · ${o.distancia_m}m`}
            </div>
          </div>
          <div className="text-right">
            <div className="text-emerald-300 font-semibold">{o.score}</div>
            <div className="text-[10px] text-slate-500">score</div>
          </div>
        </li>
      ))}
    </ol>
  );
}
