// K2NapCommercialProvider — lê nap_commercial + atlas_nap_score e chama
// a edge function atlas-nap-opportunities.
import { supabase } from "@/integrations/supabase/client";
import type {
  NapCommercialProvider,
  NapCommercialMetrics,
  NapOpportunitiesResponse,
  NapEligibility,
} from "../types";

export class K2NapCommercialProvider implements NapCommercialProvider {
  constructor(private readonly tenantId: string) {}

  async listNapsWithMetrics(): Promise<NapCommercialMetrics[]> {
    const [{ data: napsRaw, error }, { data: scoresRaw }, { data: coverageRaw }] = await Promise.all([
      supabase.from("nap_commercial" as any).select("*").limit(5000),
      supabase.from("atlas_nap_score" as any).select("prefixo_nap, score, componentes"),
      supabase
        .from("naps")
        .select("prefixo_nap")
        .not("logradouro_base", "is", null)
        .not("num_min", "is", null)
        .not("num_max", "is", null),
    ]);
    if (error) throw error;
    const scoreMap = new Map<string, { score: number; componentes: any }>();
    for (const s of (scoresRaw as any[]) ?? []) {
      scoreMap.set(s.prefixo_nap, { score: Number(s.score) || 0, componentes: s.componentes });
    }
    const coveredSet = new Set<string>();
    for (const c of (coverageRaw as any[]) ?? []) coveredSet.add(String(c.prefixo_nap));

    return ((napsRaw as any[]) ?? []).map((n) => {
      const prefixo = String(n.prefixo_nap);
      const baseScore = scoreMap.get(prefixo)?.score ?? 0;
      const hasCoverage = coveredSet.has(prefixo);
      // Atlas Native: cobertura oficial dá boost forte no ranking comercial.
      const score = hasCoverage ? Math.min(100, baseScore + 15) : baseScore;
      return {
        prefixo_nap: prefixo,
        nome_exibido: String(n.nome_exibido ?? prefixo),
        bairro: n.bairro ?? null,
        lat: Number(n.lat),
        lng: Number(n.lng),
        capacidade: Number(n.capacidade) || 0,
        ocupados: Number(n.ocupados) || 0,
        livres: Number(n.livres) || 0,
        ocupacao_pct: n.ocupacao_pct == null ? null : Number(n.ocupacao_pct),
        cancelados_prox_12m: Number(n.cancelados_prox_12m) || 0,
        score,
        score_componentes: scoreMap.get(prefixo)?.componentes,
        has_official_coverage: hasCoverage,
      };
    });
  }

  async getNapOpportunities(args: {
    prefixo_nap: string;
    raio_m: number;
    multiplicador: number;
    ceps?: string[];
  }): Promise<NapOpportunitiesResponse> {
    const { data, error } = await supabase.functions.invoke("atlas-nap-opportunities", {
      body: args,
    });
    if (error) throw error;
    return data as NapOpportunitiesResponse;
  }

  async listEligibility(): Promise<NapEligibility[]> {
    const { data, error } = await supabase
      .from("atlas_nap_eligibility" as any)
      .select("*")
      .limit(5000);
    if (error) throw error;
    return ((data as any[]) ?? []).map((r) => ({
      prefixo_nap: String(r.prefixo_nap),
      eligible: Boolean(r.eligible),
      reason: String(r.reason ?? "nao_verificado"),
      has_geo: Boolean(r.has_geo),
      has_addresses: Boolean(r.has_addresses),
      has_datastone: Boolean(r.has_datastone),
      has_leads: Boolean(r.has_leads),
      opportunities_count: Number(r.opportunities_count) || 0,
      addresses_count: Number(r.addresses_count) || 0,
      active_clients_count: Number(r.active_clients_count) || 0,
      error: r.error ?? null,
      checked_at: String(r.checked_at),
    }));
  }

  async scanEligibility(args?: {
    prefixo_nap?: string;
    batch?: boolean;
    limit?: number;
    max_age_hours?: number;
  }): Promise<{ results: NapEligibility[]; count: number }> {
    const { data, error } = await supabase.functions.invoke("atlas-nap-eligibility", {
      body: args ?? { batch: true, limit: 15, max_age_hours: 24 },
    });
    if (error) throw error;
    return data as { results: NapEligibility[]; count: number };
  }
}

