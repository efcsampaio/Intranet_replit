// Mock LeadProvider — gera leads determinísticos a partir do bbox.
// Toda a lógica de leads reais mora fora dos componentes; trocar por
// DataStoneProvider/IXCProvider é implementar essa interface.
import type { BoundingBox, Lead, LeadProvider } from "../types";

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = (h * 16777619) >>> 0;
  }
  return h >>> 0;
}

function seededLeads(bbox: BoundingBox, count: number): Lead[] {
  const leads: Lead[] = [];
  const key = `${bbox.south.toFixed(3)}_${bbox.west.toFixed(3)}_${bbox.north.toFixed(3)}_${bbox.east.toFixed(3)}`;
  const base = hash(key);
  for (let i = 0; i < count; i++) {
    const rx = ((base + i * 9301) % 233280) / 233280;
    const ry = ((base + i * 49297) % 233280) / 233280;
    const rs = ((base + i * 7691) % 100);
    const lat = bbox.south + (bbox.north - bbox.south) * rx;
    const lng = bbox.west + (bbox.east - bbox.west) * ry;
    const score = 30 + Math.floor(((base + i * 131) % 70));
    leads.push({
      id: `mock-lead-${i}`,
      lat,
      lng,
      endereco: `Endereço simulado #${i + 1}`,
      score,
      qualificado: score >= 70,
      origem: ["Data Stone", "Formulário", "Indicação", "Prospecção"][rs % 4],
    });
  }
  return leads;
}

export class MockLeadProvider implements LeadProvider {
  constructor(private readonly tenantId: string) {}

  async listByBBox(bbox: BoundingBox, opts?: { limit?: number; minScore?: number }): Promise<Lead[]> {
    const limit = Math.min(opts?.limit ?? 300, 2000);
    const min = opts?.minScore ?? 0;
    return seededLeads(bbox, limit).filter((l) => l.score >= min);
  }

  async count(_bbox?: BoundingBox): Promise<{ total: number; qualificados: number }> {
    // valores estáveis para os KPIs iniciais
    return { total: 12480, qualificados: 3947 };
  }
}
