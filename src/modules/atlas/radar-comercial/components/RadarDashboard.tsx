// Dashboard superior — 5 KPIs do Radar Comercial.
import { Card } from "@/components/ui/card";
import type { RadarKpis } from "@/modules/atlas/providers/types";
import { Target, Award, Megaphone, TrendingUp, UserPlus } from "lucide-react";
import type { LucideIcon } from "lucide-react";

interface Props {
  kpis: RadarKpis | null;
  loading?: boolean;
}

const CARDS: { key: keyof RadarKpis; label: string; icon: LucideIcon; format?: (v: number) => string; accent: string }[] = [
  { key: "leads_encontrados", label: "Leads encontrados", icon: Target, accent: "text-cyan-300" },
  { key: "leads_qualificados", label: "Leads qualificados", icon: Award, accent: "text-emerald-300" },
  { key: "campanhas_ativas", label: "Campanhas ativas", icon: Megaphone, accent: "text-fuchsia-300" },
  { key: "conversao_pct", label: "Conversão", icon: TrendingUp, format: (v) => `${v.toFixed(1)}%`, accent: "text-amber-300" },
  { key: "clientes_adquiridos", label: "Clientes adquiridos", icon: UserPlus, accent: "text-blue-300" },
];

function fmt(v: number | undefined, formatter?: (v: number) => string) {
  if (v == null) return "—";
  if (formatter) return formatter(v);
  return v.toLocaleString("pt-BR");
}

export function RadarDashboard({ kpis, loading }: Props) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
      {CARDS.map((c) => {
        const Icon = c.icon;
        const raw = kpis?.[c.key];
        return (
          <Card
            key={c.key}
            className="bg-slate-900/70 border-white/10 backdrop-blur px-3 py-2.5 flex items-center gap-3"
          >
            <div className="h-9 w-9 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
              <Icon className={`h-4 w-4 ${c.accent}`} />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 truncate">{c.label}</div>
              <div className="text-base font-semibold text-slate-100">
                {loading ? <span className="inline-block h-4 w-14 bg-white/5 rounded animate-pulse" /> : fmt(raw as number, c.format)}
              </div>
            </div>
          </Card>
        );
      })}
    </div>
  );
}
