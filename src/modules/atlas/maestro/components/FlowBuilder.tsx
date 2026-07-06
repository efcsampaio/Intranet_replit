import { useEffect, useState } from "react";
import { useMaestro } from "../providers/MaestroProvidersContext";
import type { Flow, FlowStep } from "../providers/types";

export function FlowBuilder() {
  const { flows } = useMaestro();
  const [list, setList] = useState<Flow[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [steps, setSteps] = useState<FlowStep[]>([]);
  useEffect(() => { flows.list().then(setList).catch(() => {}); }, [flows]);
  useEffect(() => { if (sel) flows.listSteps(sel).then(setSteps); else setSteps([]); }, [sel, flows]);
  return (
    <div className="grid grid-cols-2 gap-2 text-xs">
      <div className="space-y-1">
        <div className="text-[10px] uppercase tracking-wider text-slate-400">Fluxos</div>
        {list.length === 0 && <div className="text-slate-500 italic">Nenhum fluxo. (Editor drag-and-drop virá em nova iteração.)</div>}
        {list.map((f) => (
          <button key={f.id} onClick={() => setSel(f.id)}
            className={`w-full text-left rounded px-2 py-1.5 border ${sel === f.id ? "bg-cyan-500/10 border-cyan-500/30" : "bg-slate-900/60 border-white/5"}`}>
            <div className="text-slate-100">{f.name}</div>
            <div className="text-[10px] text-slate-500">{f.status}</div>
          </button>
        ))}
      </div>
      <div>
        <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1">Passos</div>
        {!sel && <div className="text-slate-500 italic">Selecione um fluxo.</div>}
        <ol className="space-y-1">
          {steps.map((s) => (
            <li key={s.id} className="rounded border border-white/5 bg-slate-900/60 px-2 py-1">
              <div className="text-slate-100">{s.step_order}. {s.step_type}</div>
              <div className="text-[10px] text-slate-500">
                {s.wait_hours != null && `espera ${s.wait_hours}h · `}
                {s.template_id && `tpl ${s.template_id.slice(0, 6)}…`}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
