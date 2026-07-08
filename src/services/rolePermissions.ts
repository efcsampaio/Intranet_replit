import { supabase } from "@/integrations/supabase/client";
import type { UserRole } from "@/contexts/AuthContext";

export interface RolePermissionRecord {
  role: UserRole;
  sidebar_items: string[];
  dashboard_cards: string[];
  hidden_tabs?: Record<string, string[]>;
}

// IDs configuráveis (os globais NÃO entram aqui)
export const CONFIGURABLE_SIDEBAR_ITEMS = [
  { id: "home", label: "Principal" },
  { id: "vendas", label: "Comercial" },
  { id: "financeiro", label: "Financeiro" },
  { id: "crm", label: "CRM" },
  { id: "ia-analytics", label: "IA Analytics" },
  { id: "agenda-instalacoes", label: "Agenda" },
  { id: "ti", label: "TI" },
  { id: "rh", label: "RH" },
  { id: "k2cob", label: "K2Cob" },
  { id: "usuarios", label: "Usuários" },
] as const;

export const CONFIGURABLE_DASHBOARD_CARDS = [
  { id: "kpis_comercial", label: "KPIs Comercial" },
  { id: "kpis_financeiro", label: "KPIs Financeiro" },
] as const;

export const GLOBAL_SIDEBAR_ITEMS: string[] = [];

// Abas configuráveis por perfil (agrupadas por página).
export const CONFIGURABLE_PAGE_TABS: { pageKey: string; pageLabel: string; tabs: { id: string; label: string }[] }[] = [
  {
    pageKey: "dashboard",
    pageLabel: "Principal",
    tabs: [
      { id: "atual", label: "Atual" },
      { id: "historico", label: "Histórico" },
    ],
  },
  {
    pageKey: "k2cob",
    pageLabel: "Cobrança",
    tabs: [
      { id: "supervisao", label: "Supervisão" },
      { id: "analytics", label: "Analytics" },
    ],
  },
  {
    pageKey: "k2talks",
    pageLabel: "K2Talks",
    tabs: [
      { id: "dashboard", label: "Dashboard" },
      { id: "atendimento", label: "Atendimento" },
      { id: "filas", label: "Filas" },
      { id: "personas", label: "Personas" },
      { id: "admin", label: "Admin" },
    ],
  },
];


export const rolePermissionsService = {
  async listAll(): Promise<RolePermissionRecord[]> {
    const { data, error } = await supabase
      .from("role_permissions" as any)
      .select("role, sidebar_items, dashboard_cards, hidden_tabs");
    if (error) throw error;
    return (data ?? []) as unknown as RolePermissionRecord[];
  },

  async getByRole(role: UserRole): Promise<RolePermissionRecord | null> {
    const { data, error } = await supabase
      .from("role_permissions" as any)
      .select("role, sidebar_items, dashboard_cards, hidden_tabs")
      .eq("role", role)
      .maybeSingle();
    if (error) throw error;
    return (data as unknown as RolePermissionRecord) ?? null;
  },

  async upsert(input: RolePermissionRecord): Promise<void> {
    const { error } = await supabase
      .from("role_permissions" as any)
      .upsert(input as any, { onConflict: "role" });
    if (error) throw error;
  },
};

