// Atlas — bundle de providers via Context.
// Consumidores fazem `const { customer, nap, ... } = useRadarProviders()`.
// A escolha de qual provider concreto usar acontece aqui — nunca no UI.
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useTenant } from "../tenant/TenantContext";
import type { ERPProvider, RadarProviders } from "./types";
import { K2CustomerProvider } from "./k2/K2CustomerProvider";
import { K2NapProvider } from "./k2/K2NapProvider";
import { K2CoverageProvider } from "./k2/K2CoverageProvider";
import { K2AddressProvider } from "./k2/K2AddressProvider";
import { MockLeadProvider } from "./mock/MockLeadProvider";
import { MockCampaignProvider } from "./mock/MockCampaignProvider";
import { MockAIProvider } from "./mock/MockAIProvider";

const K2_ERP: ERPProvider = {
  id: "ixc",
  name: "IXC Soft",
  supports: { clientes: true, naps: true, cobertura: false, campanhas: false },
};

const RadarProvidersCtx = createContext<RadarProviders | null>(null);

export function RadarProvidersProvider({ children }: { children: ReactNode }) {
  const tenant = useTenant();

  const providers = useMemo<RadarProviders>(() => {
    // Hoje o único bundle é o "k2 + mocks". Amanhã aqui teremos um switch
    // por tenant.erp (mk-solutions, hubsoft, voalle, ...) devolvendo o
    // conjunto adequado — sem alterar nenhum componente visual.
    return {
      tenantId: tenant.id,
      customer: new K2CustomerProvider(tenant.id),
      nap: new K2NapProvider(tenant.id),
      coverage: new K2CoverageProvider(tenant.id),
      address: new K2AddressProvider(tenant.id),
      lead: new MockLeadProvider(tenant.id),
      campaign: new MockCampaignProvider(tenant.id),
      ai: new MockAIProvider(tenant.id),
      erp: K2_ERP,
    };
  }, [tenant.id]);

  return <RadarProvidersCtx.Provider value={providers}>{children}</RadarProvidersCtx.Provider>;
}

export function useRadarProviders(): RadarProviders {
  const ctx = useContext(RadarProvidersCtx);
  if (!ctx) throw new Error("useRadarProviders precisa estar dentro de <RadarProvidersProvider>");
  return ctx;
}
