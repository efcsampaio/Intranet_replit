import { Card } from "@/components/ui/card";
import type { CampaignMetrics } from "../services/CampaignMetricsCalculator";

interface Props {
  totals: {
    campanhas_ativas: number;
    leads_em_curso: number;
    taxa_entrega: number;
    taxa_interacao: number;
    taxa_conversao: number;
  };
}

export function MaestroDashboard({ totals }: Props) {
  const items = [
    { label: "Campanhas ativas", value: totals.campanhas_ativas, color: "text-cyan-300" },
    { label: "Leads em curso", value: totals.leads_em_curso, color: "text-slate-100" },
    { label: "Entrega (média)", value: `${totals.taxa_entrega}%`, color: "text-emerald-300" },
    { label: "Interação (média)", value: `${totals.taxa_interacao}%`, color: "text-fuchsia-300" },
    { label: "Conversão (média)", value: `${totals.taxa_conversao}%`, color: "text-amber-300" },
  ];
  return (
    <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
      {items.map((it) => (
        <Card key={it.label} className="bg-slate-900/60 border-white/10 p-3">
          <div className="text-[10px] uppercase tracking-wider text-slate-400">{it.label}</div>
          <div className={`text-xl font-semibold ${it.color}`}>{it.value}</div>
        </Card>
      ))}
    </div>
  );
}

export type { CampaignMetrics };
