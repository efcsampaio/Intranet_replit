// K2 — CustomerProvider baseado em clientes_geolocalizacao (Supabase).
// Não expõe Supabase a componentes visuais; consumidor usa apenas a interface.
import { supabase } from "@/integrations/supabase/client";
import type { BoundingBox, CustomerProvider, CustomerPoint } from "../types";

export class K2CustomerProvider implements CustomerProvider {
  constructor(private readonly tenantId: string) {}

  async listByBBox(bbox: BoundingBox, opts?: { limit?: number }): Promise<CustomerPoint[]> {
    const limit = Math.min(opts?.limit ?? 3000, 8000);
    const { data, error } = await supabase
      .from("clientes_geolocalizacao" as any)
      .select("id_cliente, endereco_completo, latitude, longitude")
      .gte("latitude", bbox.south)
      .lte("latitude", bbox.north)
      .gte("longitude", bbox.west)
      .lte("longitude", bbox.east)
      .not("latitude", "is", null)
      .not("longitude", "is", null)
      .limit(limit);
    if (error) throw error;
    return (data as any[]).map((r) => ({
      id: String(r.id_cliente),
      lat: Number(r.latitude),
      lng: Number(r.longitude),
      status: "ativo" as const,
      endereco: r.endereco_completo ?? undefined,
    }));
  }
}
