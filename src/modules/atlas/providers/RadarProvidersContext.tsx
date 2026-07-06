// Atlas — bundle de providers via Context.
// Consumidores fazem `const { customer, nap, ... } = useRadarProviders()`.
// A escolha de qual provider concreto usar acontece aqui — nunca no UI.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useTenant } from "../tenant/TenantContext";
import type { ERPProvider, LeadProvider, RadarProviders } from "./types";
import { K2CustomerProvider } from "./k2/K2CustomerProvider";
import { K2NapProvider } from "./k2/K2NapProvider";
import { K2CoverageProvider } from "./k2/K2CoverageProvider";
import { K2AddressProvider } from "./k2/K2AddressProvider";
import { K2NapCommercialProvider } from "./k2/K2NapCommercialProvider";
import { MockLeadProvider } from "./mock/MockLeadProvider";
import { MockCampaignProvider } from "./mock/MockCampaignProvider";
import { MockAIProvider } from "./mock/MockAIProvider";
import { DataStoneLeadProvider } from "./datastone/DataStoneLeadProvider";
import { getActiveLeadProvider, type LeadProviderId } from "./leadProviderFlag";

const K2_ERP: ERPProvider = {
  id: "ixc",
  name: "IXC Soft",
  supports: { clientes: true, naps: true, cobertura: false, campanhas: false },
};

const RadarProvidersCtx = createContext<(RadarProviders & { leadProviderId: LeadProviderId }) | null>(null);

export function RadarProvidersProvider({ children }: { children: ReactNode }) {
  const tenant = useTenant();
  const [leadProviderId, setLeadProviderId] = useState<LeadProviderId>(() => getActiveLeadProvider());

  useEffect(() => {
    const handler = (e: Event) => setLeadProviderId((e as CustomEvent).detail as LeadProviderId);
    window.addEventListener("atlas:leadProviderChanged", handler as EventListener);
    return () => window.removeEventListener("atlas:leadProviderChanged", handler as EventListener);
  }, []);

  const providers = useMemo(() => {
    // Feature-flag: alterna Mock ↔ DataStone sem tocar em UI.
    // Fallback é responsabilidade do consumidor (captura o erro e cai no mock).
    const lead: LeadProvider = leadProviderId === "datastone"
      ? new DataStoneLeadProvider(tenant.id)
      : new MockLeadProvider(tenant.id);

    return {
      tenantId: tenant.id,
      customer: new K2CustomerProvider(tenant.id),
      nap: new K2NapProvider(tenant.id),
      coverage: new K2CoverageProvider(tenant.id),
      address: new K2AddressProvider(tenant.id),
      lead,
      campaign: new MockCampaignProvider(tenant.id),
      ai: new MockAIProvider(tenant.id),
      erp: K2_ERP,
      napCommercial: new K2NapCommercialProvider(tenant.id),
      leadProviderId,
    };
  }, [tenant.id, leadProviderId]);

  return <RadarProvidersCtx.Provider value={providers}>{children}</RadarProvidersCtx.Provider>;
}

export function useRadarProviders() {
  const ctx = useContext(RadarProvidersCtx);
  if (!ctx) throw new Error("useRadarProviders precisa estar dentro de <RadarProvidersProvider>");
  return ctx;
}
