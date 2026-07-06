import type { CampaignLead, FunnelStage } from "../providers/types";
import { STAGES } from "./FunnelStageMachine";

export interface CampaignMetrics {
  selecionados: number;
  disparados: number;
  falhas: number;
  entregues: number;
  interacoes: number;
  vendas: number;
  parou_interagir: number;
  sem_interacao_48h: number;
  taxa_entrega: number;
  taxa_interacao: number;
  taxa_conversao: number;
  por_stage: Record<FunnelStage, number>;
}

export function calculateMetrics(leads: CampaignLead[]): CampaignMetrics {
  const por_stage = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<FunnelStage, number>;
  for (const l of leads) por_stage[l.current_stage] = (por_stage[l.current_stage] ?? 0) + 1;

  const selecionados = leads.length;
  const disparados = leads.filter((l) => l.attempts > 0 || l.current_stage !== "selecionado").length;
  const falhas = por_stage.falha;
  const entregues = por_stage.entregue + por_stage.interagiu + por_stage.venceu + por_stage.sem_interacao_48h + por_stage.parou_interagir + por_stage.reimpacto_agendado;
  const interacoes = por_stage.interagiu + por_stage.venceu;
  const vendas = por_stage.venceu;

  const div = (a: number, b: number) => (b > 0 ? +((a / b) * 100).toFixed(1) : 0);
  return {
    selecionados, disparados, falhas, entregues, interacoes, vendas,
    parou_interagir: por_stage.parou_interagir,
    sem_interacao_48h: por_stage.sem_interacao_48h,
    taxa_entrega: div(entregues, disparados),
    taxa_interacao: div(interacoes, entregues),
    taxa_conversao: div(vendas, selecionados),
    por_stage,
  };
}
