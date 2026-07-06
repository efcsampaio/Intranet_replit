// K2NapCommercialProvider — lê nap_commercial + atlas_nap_score e chama
// a edge function atlas-nap-opportunities.
import { supabase } from "@/integrations/supabase/client";
import type {
  NapCommercialProvider,
  NapCommercialMetrics,
  NapOpportunitiesResponse,
} from "../types";

export class K2NapCommercialProvider implements NapCommercialProvider {
  constructor(private readonly tenantId: string) {}

  async listNapsWithMetrics(): Promise<NapCommercialMetrics[]> {
    const [{ data: napsRaw, error }, { data: scoresRaw }] = await Promise.all([
      supabase.from("nap_commercial" as any).select("*").limit(5000),
      supabase.from("atlas_nap_score" as any).select("prefixo_nap, score, componentes"),
    ]);
    if (error) throw error;
    const scoreMap = new Map<string, { score: number; componentes: any }>();
    for (const s of (scoresRaw as any[]) ?? []) {
      scoreMap.set(s.prefixo_nap, { score: Number(s.score) || 0, componentes: s.componentes });
    }
    return ((napsRaw as any[]) ?? []).map((n) => ({
      prefixo_nap: String(n.prefixo_nap),
      nome_exibido: String(n.nome_exibido ?? n.prefixo_nap),
      bairro: n.bairro ?? null,
      lat: Number(n.lat),
      lng: Number(n.lng),
      capacidade: Number(n.capacidade) || 0,
      ocupados: Number(n.ocupados) || 0,
      livres: Number(n.livres) || 0,
      ocupacao_pct: n.ocupacao_pct == null ? null : Number(n.ocupacao_pct),
      cancelados_prox_12m: Number(n.cancelados_prox_12m) || 0,
      score: scoreMap.get(String(n.prefixo_nap))?.score ?? 0,
      score_componentes: scoreMap.get(String(n.prefixo_nap))?.componentes,
    }));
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
}
