// Catálogo estático das campanhas cobertas pelo calendário de disparos.
// A "key" bate com dispatch_calendar_schedule.campaign_key e é usada
// pela edge function dispatch-calendar-day-report para agregar métricas.

export type CalendarCampaignKey =
  | "renov_ia"
  | "lembrete_d1"
  | "k2cob_d1_d7"
  | "sorte_ultima_chamada"  // @deprecated — mantido só para compatibilidade com registros antigos; não listar
  | "retencao_final"
  | "winback"
  | "atlas_piloto";

export interface CalendarCampaignDef {
  key: CalendarCampaignKey;
  label: string;
  color: string; // hex — só para a bolinha do bloco
  descricao: string;
  hidden?: boolean; // true = não listar em seletores/listas (mantido só para dados legados)
}

export const CALENDAR_CAMPAIGNS: CalendarCampaignDef[] = [
  { key: "renov_ia",             label: "Renov_IA",             color: "#22d3ee", descricao: "Renovação de contratos (Cecília)" },
  { key: "lembrete_d1",          label: "Lembrete D1",           color: "#a78bfa", descricao: "Aviso vencimento D-1" },
  { key: "k2cob_d1_d7",           label: "K2Cob D+1..D+7",       color: "#f472b6", descricao: "Cobrança pós-vencimento (Isabela)" },
  { key: "sorte_ultima_chamada",  label: "Sorte em Dia — Última", color: "#fbbf24", descricao: "Última chamada Sorte em Dia", hidden: true },
  { key: "retencao_final",        label: "Retenção Final",        color: "#f97316", descricao: "Retenção antes do cancelamento" },
  { key: "winback",               label: "Winback",               color: "#34d399", descricao: "Recuperação de ex-clientes" },
  { key: "atlas_piloto",          label: "Atlas Piloto",          color: "#38bdf8", descricao: "Pilotos Atlas Maestro (Silvina, etc.)" },
];

export const CAMPAIGN_BY_KEY: Record<CalendarCampaignKey, CalendarCampaignDef> =
  Object.fromEntries(CALENDAR_CAMPAIGNS.map((c) => [c.key, c])) as any;
