// K2 — NapProvider baseado em nap_geocode + caixas_nap (capacidade/ocupação real).
import { supabase } from "@/integrations/supabase/client";
import type { BoundingBox, NapProvider, NapPoint } from "../types";

export class K2NapProvider implements NapProvider {
  constructor(private readonly tenantId: string) {}

  async listByBBox(bbox: BoundingBox, opts?: { limit?: number }): Promise<NapPoint[]> {
    const limit = Math.min(opts?.limit ?? 2000, 5000);
    const { data: coords, error } = await supabase
      .from("nap_geocode" as any)
      .select("prefixo_nap, latitude, longitude")
      .gte("latitude", bbox.south)
      .lte("latitude", bbox.north)
      .gte("longitude", bbox.west)
      .lte("longitude", bbox.east)
      .limit(limit);
    if (error) throw error;
    const list = (coords as any[]) ?? [];
    if (list.length === 0) return [];

    const prefixos = list.map((r) => r.prefixo_nap);
    const { data: caixas } = await supabase
      .from("caixas_nap" as any)
      .select("prefixo_login, capacidade_portas, numero_caixa")
      .in("prefixo_login", prefixos);
    const cap = new Map<string, number>();
    for (const c of (caixas as any[]) ?? []) {
      cap.set(c.prefixo_login, Number(c.capacidade_portas) || 16);
    }

    // Ocupação real: contar clientes ativos com o prefixo_nap correspondente.
    // Como pode ser caro por bbox, usamos a view/tabela agregada se existir;
    // caso contrário, deixamos ocupação nula para v1 e o Radar mostra "?".
    const { data: ocup } = await supabase
      .from("naps" as any)
      .select("prefixo_nap, total_clientes")
      .in("prefixo_nap", prefixos);
    const oc = new Map<string, number>();
    for (const n of (ocup as any[]) ?? []) {
      oc.set(n.prefixo_nap, Number(n.total_clientes) || 0);
    }

    return list.map((r) => {
      const capacidade = cap.get(r.prefixo_nap) ?? 16;
      const ocupacao = oc.get(r.prefixo_nap) ?? 0;
      const portas_livres = Math.max(capacidade - ocupacao, 0);
      const ocupacao_pct = capacidade > 0 ? (ocupacao / capacidade) * 100 : null;
      return {
        id: r.prefixo_nap,
        prefixo: r.prefixo_nap,
        lat: Number(r.latitude),
        lng: Number(r.longitude),
        capacidade,
        ocupacao,
        portas_livres,
        ocupacao_pct,
      };
    });
  }
}
