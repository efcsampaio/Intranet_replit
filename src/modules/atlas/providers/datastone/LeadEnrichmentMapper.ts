// LeadEnrichmentMapper — traduz NormalizedLead (fonte externa) para o
// contrato interno `Lead` que o mapa/heatmap consomem. Também gera
// AddressDetail para o painel lateral. Endereços com cliente K2 ativo
// não viram lead principal (retornados à parte).
import type { AddressDetail, Lead } from "../types";
import type { NormalizedLead } from "./types";

export const LeadEnrichmentMapper = {
  toLead(n: NormalizedLead): Lead | null {
    if (n.latitude == null || n.longitude == null) return null;
    return {
      id: `ds-${n.address_key}`,
      lat: n.latitude,
      lng: n.longitude,
      endereco: [n.logradouro, n.numero, n.complemento].filter(Boolean).join(", "),
      score: n.score_confiabilidade,
      origem: n.origem,
      qualificado: n.score_confiabilidade >= 70,
    };
  },
  toAddressDetail(n: NormalizedLead): AddressDetail {
    return {
      id: `ds-${n.address_key}`,
      logradouro: n.logradouro,
      numero: n.numero,
      bairro: n.bairro,
      cidade: n.cidade,
      lat: n.latitude ?? 0,
      lng: n.longitude ?? 0,
      cobertura: true, // decisão real deve vir do CoverageProvider
      lead_score: n.score_confiabilidade,
      cliente_k2: n.cliente_ativo_k2,
      cliente_antigo: false,
      ultima_campanha: null,
      moradores: n.moradores.map((m) => m.nome).filter(Boolean),
    };
  },
  splitByK2(list: NormalizedLead[]): { leads: NormalizedLead[]; ativos: NormalizedLead[] } {
    const leads: NormalizedLead[] = [];
    const ativos: NormalizedLead[] = [];
    for (const n of list) (n.cliente_ativo_k2 ? ativos : leads).push(n);
    return { leads, ativos };
  },
};
