import { useEffect, useState } from "react";
import { useCopilot } from "../providers/CopilotProvidersContext";
import type { CopilotRun } from "../providers/types";
import { Button } from "@/components/ui/button";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "@/hooks/use-toast";

export function CopilotTechPanel() {
  const { runs, insights } = useCopilot();
  const [rows, setRows] = useState<CopilotRun[]>([]);
  const [running, setRunning] = useState(false);
  const load = () => runs.latest({ limit: 5 }).then(setRows).catch(() => setRows([]));
  useEffect(() => { load(); }, []);

  const regenerate = async () => {
    setRunning(true);
    try {
      const r = await insights.regenerate();
      toast({ title: "Motor executado", description: `${r.generated} novos · ${r.updated} atualizados` });
      load();
    } catch (e: any) {
      toast({ title: "Falha ao executar", description: e?.message, variant: "destructive" });
    } finally { setRunning(false); }
  };

  return (
    <div className="rounded-2xl border border-white/10 bg-[#0a1836]/60">
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
        <h3 className="text-sm font-semibold text-white">Motor de regras</h3>
        <Button size="sm" variant="outline" className="border-white/15 bg-transparent text-white hover:bg-white/10"
          onClick={regenerate} disabled={running}>
          {running ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1 h-3.5 w-3.5" />}
          Rodar agora
        </Button>
      </div>
      <div className="p-4 text-xs text-white/70">
        {rows.length === 0 ? "Sem execuções registradas." : (
          <ul className="space-y-2">
            {rows.map((r) => (
              <li key={r.id} className="flex items-center justify-between">
                <span className="capitalize">{r.run_type}</span>
                <span className="text-white/50">
                  {new Date(r.started_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}
                </span>
                <span>+{r.insights_generated} / ~{r.insights_updated}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
