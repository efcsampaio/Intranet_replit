import { Button } from "@/components/ui/button";
import { useNavigate } from "react-router-dom";
import type { ActionItem, InsightPriority } from "../providers/types";
import { cn } from "@/lib/utils";

const PRIO_DOT: Record<InsightPriority, string> = {
  critica: "bg-red-400", alta: "bg-orange-400", media: "bg-yellow-300", baixa: "bg-white/40",
};

export function ActionCenter({
  actions, onExecute,
}: { actions: ActionItem[]; onExecute: (a: ActionItem) => Promise<{ target_url: string | null }> }) {
  const nav = useNavigate();
  if (actions.length === 0) {
    return (
      <div className="rounded-2xl border border-white/10 bg-[#0a1836]/50 p-5 text-sm text-white/60">
        Nenhuma ação pendente.
      </div>
    );
  }
  return (
    <div className="rounded-2xl border border-white/10 bg-[#0a1836]/60">
      <div className="border-b border-white/10 px-5 py-3">
        <h3 className="text-sm font-semibold text-white">Action Center</h3>
        <p className="text-xs text-white/60">Ações priorizadas pelo Copilot.</p>
      </div>
      <ul className="divide-y divide-white/10">
        {actions.map((a) => (
          <li key={a.id} className="flex items-center gap-3 px-5 py-3">
            <span className={cn("h-2 w-2 rounded-full", PRIO_DOT[a.prioridade])} />
            <div className="min-w-0 flex-1">
              <div className="text-sm text-white">{a.titulo}</div>
              {a.descricao && <div className="text-xs text-white/60">{a.descricao}</div>}
            </div>
            <Button size="sm" className="bg-k2-cyan text-black hover:bg-k2-cyan/80"
              onClick={async () => {
                const r = await onExecute(a);
                if (r?.target_url) nav(r.target_url);
              }}>Executar</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
