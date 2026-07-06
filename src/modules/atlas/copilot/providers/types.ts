// Atlas · Copilot — contratos de providers.
// UI não importa Supabase; toda leitura/escrita passa por estas interfaces.

export type InsightCategory =
  | "comercial" | "campanhas" | "financeiro" | "infraestrutura"
  | "expansao" | "churn" | "operacional" | "executivo";

export type InsightPriority = "critica" | "alta" | "media" | "baixa";

export type InsightStatus =
  | "novo" | "visto" | "em_andamento" | "concluido" | "ignorado" | "expirado";

export type InsightImpact =
  | "receita_alta" | "receita_media" | "reducao_churn" | "economia_operacional" | "baixo";

export type InsightSource = "rule_engine" | "ai" | "manual";
export type ActionStatus = "pendente" | "em_andamento" | "concluida" | "descartada";

export interface RecommendedAction {
  label: string;
  kind: "open_url" | "call_function" | "dismiss" | "complete";
  target?: string; // rota interna ou nome de função
  params?: Record<string, unknown>;
}

export interface Insight {
  id: string;
  tenant_id: string;
  categoria: InsightCategory;
  prioridade: InsightPriority;
  status: InsightStatus;
  titulo: string;
  descricao: string | null;
  impacto: InsightImpact;
  confianca: number;
  modulo: string;
  origem: InsightSource;
  rule_key: string;
  entity_ref: { type?: string; id?: string; label?: string } & Record<string, unknown>;
  acao_recomendada: RecommendedAction[];
  payload: Record<string, unknown>;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ActionItem {
  id: string;
  tenant_id: string;
  insight_id: string | null;
  titulo: string;
  descricao: string | null;
  prioridade: InsightPriority;
  modulo: string;
  assigned_to: string | null;
  due_at: string | null;
  status: ActionStatus;
  result_metric: Record<string, unknown>;
  target_url: string | null;
  executed_at: string | null;
  executed_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface TimelineEvent {
  id: string;
  tenant_id: string;
  event_type: string;
  titulo: string;
  descricao: string | null;
  modulo: string;
  severity: "info" | "warn" | "success" | "error";
  entity_ref: Record<string, unknown>;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface CopilotRun {
  id: string;
  run_type: string;
  started_at: string;
  finished_at: string | null;
  insights_generated: number;
  insights_updated: number;
  errors: unknown[];
  duration_ms: number;
}

export interface SearchResult {
  kind: "nap" | "campaign" | "bairro" | "insight";
  id: string;
  titulo: string;
  descricao?: string;
  target_url?: string;
  related_insight_id?: string;
  payload?: Record<string, unknown>;
}

export interface InsightProvider {
  list(opts?: { status?: InsightStatus[]; limit?: number }): Promise<Insight[]>;
  updateStatus(id: string, status: InsightStatus): Promise<void>;
  regenerate(): Promise<{ generated: number; updated: number }>;
}

export interface ActionProvider {
  list(opts?: { status?: ActionStatus[] }): Promise<ActionItem[]>;
  execute(id: string): Promise<{ target_url: string | null }>;
  updateStatus(id: string, status: ActionStatus): Promise<void>;
}

export interface TimelineProvider {
  list(opts?: { limit?: number }): Promise<TimelineEvent[]>;
}

export interface CopilotSearchProvider {
  search(query: string): Promise<SearchResult[]>;
}

export interface CopilotRunsProvider {
  latest(opts?: { limit?: number }): Promise<CopilotRun[]>;
}

export interface CopilotProviders {
  tenantId: string;
  insights: InsightProvider;
  actions: ActionProvider;
  timeline: TimelineProvider;
  search: CopilotSearchProvider;
  runs: CopilotRunsProvider;
}
