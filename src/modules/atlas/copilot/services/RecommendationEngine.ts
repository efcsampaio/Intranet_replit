import type { RecommendedAction } from "../providers/types";

export function recommendForNap(prefixo: string): RecommendedAction[] {
  return [
    { label: "Visualizar NAP", kind: "open_url", target: `/atlas/radar-comercial?nap=${encodeURIComponent(prefixo)}` },
    { label: "Criar campanha", kind: "open_url", target: `/atlas/maestro?prefill_nap=${encodeURIComponent(prefixo)}` },
    { label: "Ignorar", kind: "dismiss" },
    { label: "Marcar como concluído", kind: "complete" },
  ];
}

export function recommendForCampaign(id: string): RecommendedAction[] {
  return [
    { label: "Abrir Maestro", kind: "open_url", target: `/atlas/maestro?campaign=${id}` },
    { label: "Trocar template", kind: "open_url", target: `/atlas/maestro?campaign=${id}&tab=template` },
    { label: "Ignorar", kind: "dismiss" },
  ];
}

export function recommendForChurn(): RecommendedAction[] {
  return [
    { label: "Abrir Radar Financeiro", kind: "open_url", target: "/financeiro" },
    { label: "Criar campanha de retenção", kind: "open_url", target: "/atlas/maestro?source=retencao" },
  ];
}

export function recommendForExpansion(bairro: string): RecommendedAction[] {
  return [
    { label: "Abrir Radar de Expansão", kind: "open_url", target: `/atlas/radar-comercial?bairro=${encodeURIComponent(bairro)}` },
  ];
}
