import type { FunnelStage } from "../providers/types";

export const STAGES: FunnelStage[] = [
  "selecionado", "disparo_simulado", "falha", "entregue", "interagiu",
  "venceu", "parou_interagir", "sem_interacao_48h", "reimpacto_agendado",
  "perdido", "opt_out",
];

export const STAGE_LABEL: Record<FunnelStage, string> = {
  selecionado: "Selecionados",
  disparo_simulado: "Disparo simulado",
  falha: "Falha",
  entregue: "Entregue",
  interagiu: "Interagiu",
  venceu: "Venceu",
  parou_interagir: "Parou de interagir",
  sem_interacao_48h: "Sem interação 48h",
  reimpacto_agendado: "Reimpacto agendado",
  perdido: "Perdido",
  opt_out: "Opt-out",
};

export const STAGE_COLOR: Record<FunnelStage, string> = {
  selecionado: "#38bdf8",
  disparo_simulado: "#818cf8",
  falha: "#ef4444",
  entregue: "#22d3ee",
  interagiu: "#a78bfa",
  venceu: "#10b981",
  parou_interagir: "#f59e0b",
  sem_interacao_48h: "#f97316",
  reimpacto_agendado: "#fbbf24",
  perdido: "#64748b",
  opt_out: "#475569",
};

const ALLOWED: Record<FunnelStage, FunnelStage[]> = {
  selecionado: ["disparo_simulado", "falha", "opt_out"],
  disparo_simulado: ["entregue", "falha"],
  falha: ["reimpacto_agendado", "perdido"],
  entregue: ["interagiu", "sem_interacao_48h", "parou_interagir", "opt_out"],
  interagiu: ["venceu", "perdido", "parou_interagir", "opt_out"],
  venceu: [],
  parou_interagir: ["reimpacto_agendado", "perdido"],
  sem_interacao_48h: ["reimpacto_agendado", "perdido"],
  reimpacto_agendado: ["disparo_simulado", "entregue", "perdido"],
  perdido: [],
  opt_out: [],
};

export function canTransition(from: FunnelStage, to: FunnelStage): boolean {
  return ALLOWED[from]?.includes(to) ?? false;
}
