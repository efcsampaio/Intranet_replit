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


export const rolePermissionsService = {
  async listAll(): Promise<RolePermissionRecord[]> {
    const { data, error } = await supabase
      .from("role_permissions" as any)
      .select("role, sidebar_items, dashboard_cards");
    if (error) throw error;
    return (data ?? []) as unknown as RolePermissionRecord[];
  },

  async getByRole(role: UserRole): Promise<RolePermissionRecord | null> {
    const { data, error } = await supabase
      .from("role_permissions" as any)
      .select("role, sidebar_items, dashboard_cards")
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
