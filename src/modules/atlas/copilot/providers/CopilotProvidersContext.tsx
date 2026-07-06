import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useTenant } from "@/modules/atlas/tenant/TenantContext";
import type { CopilotProviders } from "./types";
import { K2InsightProvider } from "./k2/K2InsightProvider";
import { K2ActionProvider } from "./k2/K2ActionProvider";
import { K2TimelineProvider } from "./k2/K2TimelineProvider";
import { K2CopilotSearchProvider } from "./k2/K2CopilotSearchProvider";
import { K2CopilotRunsProvider } from "./k2/K2CopilotRunsProvider";
import { K2RecommendationHistoryProvider } from "./k2/K2RecommendationHistoryProvider";

const Ctx = createContext<(CopilotProviders & { history: K2RecommendationHistoryProvider }) | null>(null);

export function CopilotProvidersProvider({ children }: { children: ReactNode }) {
  const tenant = useTenant();
  const value = useMemo(() => ({
    tenantId: tenant.id,
    insights: new K2InsightProvider(tenant.id),
    actions: new K2ActionProvider(tenant.id),
    timeline: new K2TimelineProvider(tenant.id),
    search: new K2CopilotSearchProvider(tenant.id),
    runs: new K2CopilotRunsProvider(tenant.id),
    history: new K2RecommendationHistoryProvider(tenant.id),
  }), [tenant.id]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCopilot() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCopilot precisa estar dentro de <CopilotProvidersProvider>");
  return c;
}
