// DataStoneLeadProvider — implementa LeadProvider consultando a edge
// function `datastone-leads`. Nunca fala com a Data Stone diretamente;
// nunca vê a API key. Se a chamada falhar, o fallback é responsabilidade
// do consumidor (RadarProvidersContext), que decide voltar ao mock.
import { supabase } from "@/integrations/supabase/client";
import type { BoundingBox, Lead, LeadProvider } from "../types";
import type { NormalizedLead } from "./types";
import { AddressDeduplicator } from "./AddressDeduplicator";
import { LeadEnrichmentMapper } from "./LeadEnrichmentMapper";

export interface DataStoneQueryStats {
  leads_returned: number;
  unique_addresses: number;
  removed_by_active_client: number;
  duration_ms: number;
  ceps: number;
  http_status?: number;
  error?: string | null;
}

export class DataStoneLeadProvider implements LeadProvider {
  readonly id = "datastone";
  lastStats: DataStoneQueryStats | null = null;
  lastError: string | null = null;

  constructor(private readonly tenantId: string) {}

  // Base do contrato — DataStone é orientado a CEP, então quando
  // chamado por bbox devolvemos vazio (o UI escolhe o modo por CEP).
  async listByBBox(_bbox: BoundingBox, _opts?: { limit?: number; minScore?: number }): Promise<Lead[]> {
    return [];
  }

  async count(_bbox?: BoundingBox) {
    return { total: 0, qualificados: 0 };
  }

  /** Consulta a Data Stone para uma lista de CEPs (feito no backend). */
  async listByCeps(ceps: string[], opts?: { bbox?: BoundingBox }): Promise<{
    leads: Lead[];
    normalized: NormalizedLead[];
    stats: DataStoneQueryStats;
  }> {
    const started = performance.now();
    this.lastError = null;
    try {
      const { data, error } = await supabase.functions.invoke("datastone-leads", {
        body: { ceps, bbox: opts?.bbox ?? null },
      });
      if (error) throw error;
      const raw = (data?.leads ?? []) as NormalizedLead[];
      const stats = (data?.stats ?? {}) as DataStoneQueryStats;
      const deduped = AddressDeduplicator.merge(raw);
      const { leads: pureLeads } = LeadEnrichmentMapper.splitByK2(deduped);
      const leads = pureLeads
        .map((n) => LeadEnrichmentMapper.toLead(n))
        .filter((x): x is Lead => x !== null)
        .filter((l) => (opts as any)?.minScore ? l.score >= (opts as any).minScore : true);
      this.lastStats = { ...stats, duration_ms: stats.duration_ms ?? Math.round(performance.now() - started) };
      return { leads, normalized: deduped, stats: this.lastStats };
    } catch (e: any) {
      this.lastError = String(e?.message ?? e).slice(0, 300);
      this.lastStats = {
        leads_returned: 0, unique_addresses: 0, removed_by_active_client: 0,
        duration_ms: Math.round(performance.now() - started), ceps: ceps.length,
        error: this.lastError,
      };
      console.error("[DataStoneLeadProvider] falha:", this.lastError);
      throw e;
    }
  }
}
