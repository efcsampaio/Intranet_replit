// Feature flag do LeadProvider ativo no Radar Comercial.
// Persistido em localStorage para o próprio usuário alternar sem redeploy.
// Fallback automático para mock em caso de falha (decidido no hook, não aqui).

export type LeadProviderId = "mock" | "datastone";
const KEY = "atlas.leadProvider";

export function getActiveLeadProvider(): LeadProviderId {
  if (typeof window === "undefined") return "mock";
  const v = window.localStorage.getItem(KEY);
  return v === "datastone" ? "datastone" : "mock";
}

export function setActiveLeadProvider(id: LeadProviderId): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(KEY, id);
  window.dispatchEvent(new CustomEvent("atlas:leadProviderChanged", { detail: id }));
}
