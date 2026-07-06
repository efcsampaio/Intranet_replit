import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import { useMaestro } from "../providers/MaestroProvidersContext";
import type { WaTemplate } from "../providers/types";

export function TemplatePicker() {
  const { templates } = useMaestro();
  const [list, setList] = useState<WaTemplate[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => { templates.list().then(setList).catch(() => {}); }, [templates]);
  const sync = async () => {
    setLoading(true);
    try { await templates.sync(); setList(await templates.list()); } finally { setLoading(false); }
  };
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <div className="text-xs text-slate-400">{list.length} template(s) local(is)</div>
        <Button size="sm" variant="outline" onClick={sync} disabled={loading} className="border-white/10 text-slate-200">
          {loading ? <Loader2 className="h-3 w-3 mr-2 animate-spin" /> : null} Sincronizar
        </Button>
      </div>
      {list.length === 0 && <div className="text-xs text-slate-500 italic">Nenhum template cadastrado.</div>}
      <ul className="space-y-1">
        {list.map((t) => (
          <li key={t.id} className="text-xs rounded border border-white/5 bg-slate-900/60 px-2 py-1.5">
            <div className="text-slate-100">{t.meta_name}</div>
            <div className="text-[10px] text-slate-500">{t.language} · {t.category ?? "—"} · {t.status}</div>
            {t.body_preview && <div className="text-slate-400 mt-1">{t.body_preview}</div>}
          </li>
        ))}
      </ul>
    </div>
  );
}
