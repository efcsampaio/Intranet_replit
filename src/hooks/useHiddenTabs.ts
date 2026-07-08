import { useAuth } from "@/contexts/AuthContext";

/**
 * Retorna o conjunto de abas escondidas para o usuário logado numa dada página.
 * Admins nunca têm abas escondidas (bypass).
 *
 * pageKey deve bater com a chave usada em role_permissions.hidden_tabs
 * (ex.: "dashboard", "k2cob", "k2talks").
 */
export function useHiddenTabs(pageKey: string): Set<string> {
  const { user } = useAuth();
  if (!user || user.role === "admin") return new Set();
  const tabs = user.hiddenTabs?.[pageKey] ?? [];
  return new Set(tabs);
}

export function useIsTabHidden(pageKey: string, tabValue: string): boolean {
  return useHiddenTabs(pageKey).has(tabValue);
}
