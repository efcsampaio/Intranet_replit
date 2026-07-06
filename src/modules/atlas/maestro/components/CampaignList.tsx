import { Badge } from "@/components/ui/badge";
import { Link } from "react-router-dom";
import { Rocket } from "lucide-react";
import type { Campaign } from "../providers/types";

interface Props {
  campaigns: Campaign[];
  selectedId: string | null;
  onSelect: (c: Campaign) => void;
}

const STATUS_COLOR: Record<string, string> = {
  draft: "bg-slate-500/20 text-slate-300 border-slate-500/30",
  ready: "bg-sky-500/20 text-sky-300 border-sky-500/30",
  running: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
  paused: "bg-amber-500/20 text-amber-300 border-amber-500/30",
  finished: "bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/30",
  archived: "bg-slate-500/10 text-slate-400 border-slate-500/20",
};

export function CampaignList({ campaigns, selectedId, onSelect }: Props) {
  if (!campaigns.length) {
    return <div className="text-xs text-slate-500 py-4 italic">Nenhuma campanha ainda. Crie uma a partir do Radar Comercial.</div>;
  }
  return (
    <div className="space-y-1">
      {campaigns.map((c) => (
        <div
          key={c.id}
          className={`w-full rounded-md px-2 py-2 border transition-colors ${
            selectedId === c.id
              ? "bg-cyan-500/10 border-cyan-500/40"
              : "bg-slate-900/60 border-white/5 hover:border-white/20"
          }`}
        >
          <button onClick={() => onSelect(c)} className="w-full text-left">
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <div className="text-sm text-slate-100 truncate flex items-center gap-1.5">
                  {c.pilot_mode && <Rocket className="h-3 w-3 text-emerald-300 shrink-0" />}
                  {c.name}
                </div>
                <div className="text-[10px] text-slate-500 truncate">
                  {c.source === "radar_nap" && c.source_nap_id ? `NAP ${c.source_nap_id}` : c.source} · {new Date(c.created_at).toLocaleDateString("pt-BR")}
                </div>
              </div>
              <Badge className={`text-[10px] border ${STATUS_COLOR[c.status] ?? STATUS_COLOR.draft}`}>{c.status}</Badge>
              {c.pilot_mode ? (
                c.pilot_confirmed_at
                  ? <Badge variant="outline" className="text-[10px] border-red-500/40 text-red-300">REAL</Badge>
                  : <Badge variant="outline" className="text-[10px] border-emerald-500/40 text-emerald-300">PILOTO</Badge>
              ) : (
                c.dry_run && <Badge variant="outline" className="text-[10px] border-amber-500/30 text-amber-300">DRY</Badge>
              )}
            </div>
          </button>
          {c.pilot_mode && (
            <Link
              to={`/atlas/maestro/piloto/${c.id}`}
              className="mt-1 inline-block text-[10px] text-emerald-300 hover:text-emerald-200"
            >
              Abrir tela do Piloto →
            </Link>
          )}
        </div>
      ))}
    </div>
  );
}
