import { Badge } from "@/components/ui/badge";
import type { Campaign } from "../providers/types";
import type { CampaignMetrics } from "../services/CampaignMetricsCalculator";

export function MaestroTechPanel({ campaign, metrics }: { campaign: Campaign | null; metrics: CampaignMetrics | null }) {
  return (
    <div className="rounded-md border border-white/10 bg-slate-900/40 p-3 text-xs space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-[10px] uppercase tracking-wider text-slate-400">Painel técnico</span>
        <Badge variant="outline" className="border-amber-500/30 text-amber-300 text-[10px]">DRY-RUN GLOBAL</Badge>
      </div>
      {!campaign && <div className="text-slate-500 italic">Selecione uma campanha.</div>}
      {campaign && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          <Metric label="Campanha" value={campaign.name} />
          <Metric label="Origem" value={campaign.source_nap_id ? `NAP ${campaign.source_nap_id}` : campaign.source} />
          <Metric label="Status" value={campaign.status} />
          <Metric label="Iniciada" value={campaign.started_at ? new Date(campaign.started_at).toLocaleString("pt-BR") : "—"} />
          {metrics && (
            <>
              <Metric label="Selecionados" value={metrics.selecionados} />
              <Metric label="Disparados" value={metrics.disparados} />
              <Metric label="Entregues" value={metrics.entregues} />
              <Metric label="Falhas" value={metrics.falhas} />
              <Metric label="Interações" value={metrics.interacoes} />
              <Metric label="Vendas" value={metrics.vendas} />
              <Metric label="Sem interação 48h" value={metrics.sem_interacao_48h} />
              <Metric label="Parou de interagir" value={metrics.parou_interagir} />
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded border border-white/5 bg-slate-900/60 p-2">
      <div className="text-[10px] uppercase tracking-wider text-slate-400">{label}</div>
      <div className="text-sm text-slate-100 truncate">{value}</div>
    </div>
  );
}
