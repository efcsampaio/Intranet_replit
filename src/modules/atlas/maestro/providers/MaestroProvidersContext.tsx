import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useTenant } from "@/modules/atlas/tenant/TenantContext";
import type { MaestroProviders } from "./types";
import { K2CampaignProvider } from "./k2/K2CampaignProvider";
import { K2CampaignEventProvider } from "./k2/K2CampaignEventProvider";
import { K2FlowProvider } from "./k2/K2FlowProvider";
import { K2TemplateProvider } from "./k2/K2TemplateProvider";
import { MetaWhatsAppProvider } from "./meta/MetaWhatsAppProvider";

const Ctx = createContext<MaestroProviders | null>(null);

export function MaestroProvidersProvider({ children }: { children: ReactNode }) {
  const tenant = useTenant();
  const value = useMemo<MaestroProviders>(() => ({
    tenantId: tenant.id,
    campaign: new K2CampaignProvider(tenant.id),
    events: new K2CampaignEventProvider(),
    flows: new K2FlowProvider(),
    templates: new K2TemplateProvider(),
    whatsapp: new MetaWhatsAppProvider(),
  }), [tenant.id]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useMaestro() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useMaestro precisa estar dentro de <MaestroProvidersProvider>");
  return c;
}
