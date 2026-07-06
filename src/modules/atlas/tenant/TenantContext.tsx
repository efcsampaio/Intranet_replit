// Atlas — TenantContext
// Preparado para SaaS multi-tenant. Hoje devolve sempre "k2".
// No futuro o tenantId virá do subdomínio, JWT ou config do usuário.
import { createContext, useContext, type ReactNode } from "react";

export interface Tenant {
  id: string;
  name: string;
  erp: "ixc" | "mk" | "hubsoft" | "voalle" | "sgp" | "sisnet" | "custom";
}

const DEFAULT_TENANT: Tenant = {
  id: "k2",
  name: "K2 Network",
  erp: "ixc",
};

const TenantContext = createContext<Tenant>(DEFAULT_TENANT);

export function TenantProvider({ tenant, children }: { tenant?: Tenant; children: ReactNode }) {
  return <TenantContext.Provider value={tenant ?? DEFAULT_TENANT}>{children}</TenantContext.Provider>;
}

export function useTenant(): Tenant {
  return useContext(TenantContext);
}
