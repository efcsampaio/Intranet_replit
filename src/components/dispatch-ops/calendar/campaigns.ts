// Catálogo estático das campanhas cobertas pelo calendário de disparos.
// A "key" bate com dispatch_calendar_schedule.campaign_key e é usada
// pela edge function dispatch-calendar-day-report para agregar métricas.

export type CalendarCampaignKey =
  | "renov_ia"
  | "renovacao_72h"
  | "lembrete_d1"
  | "k2cob_d1_d7"
  | "sorte_ultima_chamada"
  | "retencao_final"
  | "winback"
  | "atlas_piloto"
  | "kommo_outbound";

export interface CalendarCampaignDef {
  key: CalendarCampaignKey;
  label: string;
  color: string; // hex — só para a bolinha do bloco
  descricao: string;
  hidden?: boolean; // true = não listar em seletores/listas (mantido só para dados legados)
}

export const CALENDAR_CAMPAIGNS: CalendarCampaignDef[] = [
  { key: "renov_ia",             label: "Renov_IA",             color: "#22d3ee", descricao: "Renovação de contratos (Cecília)" },
  { key: "renovacao_72h",        label: "Renov_IA 72h+",         color: "#0ea5e9", descricao: "Lembrete Assinatura 72h+ (AA) — Cecília" },
  { key: "lembrete_d1",          label: "Lembrete D1",           color: "#a78bfa", descricao: "Aviso vencimento D-1" },
  { key: "k2cob_d1_d7",           label: "K2Cob D+1..D+7",       color: "#f472b6", descricao: "Cobrança pós-vencimento (Isabela)" },
  { key: "sorte_ultima_chamada",  label: "Sorte em Dia — Última", color: "#fbbf24", descricao: "Última chamada Sorte em Dia (boleto do dia ainda em aberto)" },
  { key: "retencao_final",        label: "Retenção Final",        color: "#f97316", descricao: "Retenção antes do cancelamento" },
  { key: "winback",               label: "Winback",               color: "#34d399", descricao: "Recuperação de ex-clientes" },
  { key: "atlas_piloto",          label: "Atlas Piloto",          color: "#38bdf8", descricao: "Pilotos Atlas Maestro (Silvina, etc.)" },
  { key: "kommo_outbound",        label: "Kommo Outbound",        color: "#c084fc", descricao: "Disparo outbound comercial via Kommo" },
];

export const CAMPAIGN_BY_KEY: Record<CalendarCampaignKey, CalendarCampaignDef> =
  Object.fromEntries(CALENDAR_CAMPAIGNS.map((c) => [c.key, c])) as any;
