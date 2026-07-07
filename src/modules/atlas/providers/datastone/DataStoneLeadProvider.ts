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
  queries?: number;
  queries_with_address?: number;
  http_status?: number;
  error?: string | null;
  request_id?: string;
}

export interface DataStoneQuery {
  cep: string;
  address?: string;
  uf?: string;
}

export class DataStoneLeadProvider implements LeadProvider {
  readonly id = "datastone";
  lastStats: DataStoneQueryStats | null = null;
  lastError: string | null = null;

  constructor(private readonly tenantId: string) {}

  // Base do contrato — DataStone é orientado a CEP/rua, então quando
  // chamado por bbox devolvemos vazio (o UI escolhe o modo por CEP/rua).
  async listByBBox(_bbox: BoundingBox, _opts?: { limit?: number; minScore?: number }): Promise<Lead[]> {
    return [];
  }

  async count(_bbox?: BoundingBox) {
    return { total: 0, qualificados: 0 };
  }

  /**
   * v3 — consulta Data Stone com queries CEP × rua × UF.
   * Reduz drasticamente o ruído de CEPs genéricos (retorna leads da rua,
   * não do CEP inteiro). Suporta fallback CEP-only (address vazio).
   */
  async listByQueries(
    queries: DataStoneQuery[],
    opts?: { bbox?: BoundingBox; minScore?: number },
  ): Promise<{ leads: Lead[]; normalized: NormalizedLead[]; stats: DataStoneQueryStats }> {
    const started = performance.now();
    // request_id propagado ponta-a-ponta (frontend → edge → Data Stone).
    // Exposto no diagnóstico para o usuário compartilhar com suporte.
    const requestId = (typeof crypto !== "undefined" && crypto.randomUUID)
      ? crypto.randomUUID()
      : `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    this.lastError = null;
    try {
      const { data, error } = await supabase.functions.invoke("datastone-leads", {
        body: { queries, bbox: opts?.bbox ?? null },
        headers: { "X-Request-ID": requestId },
      });
      if (error) throw error;
      const raw = (data?.leads ?? []) as NormalizedLead[];
      const stats = (data?.stats ?? {}) as DataStoneQueryStats;
      const deduped = AddressDeduplicator.merge(raw);
      const { leads: pureLeads } = LeadEnrichmentMapper.splitByK2(deduped);
      const leads = pureLeads
        .map((n) => LeadEnrichmentMapper.toLead(n))
        .filter((x): x is Lead => x !== null)
        .filter((l) => (opts?.minScore ?? 0) > 0 ? l.score >= (opts!.minScore as number) : true);
      this.lastStats = {
        ...stats,
        request_id: stats.request_id ?? requestId,
        duration_ms: stats.duration_ms ?? Math.round(performance.now() - started),
      };
      return { leads, normalized: deduped, stats: this.lastStats };
    } catch (e: any) {
      this.lastError = String(e?.message ?? e).slice(0, 300);
      this.lastStats = {
        leads_returned: 0, unique_addresses: 0, removed_by_active_client: 0,
        duration_ms: Math.round(performance.now() - started),
        ceps: new Set(queries.map((q) => q.cep)).size,
        queries: queries.length,
        request_id: requestId,
        error: this.lastError,
      };
      console.error(`[DataStoneLeadProvider] req=${requestId} falha:`, this.lastError);
      throw e;
    }
  }

  /** Compat: mantém a API antiga por CEP puro. Internamente delega para listByQueries. */
  async listByCeps(ceps: string[], opts?: { bbox?: BoundingBox; minScore?: number }) {
    const queries: DataStoneQuery[] = ceps.map((cep) => ({ cep }));
    return this.listByQueries(queries, opts);
  }
}
