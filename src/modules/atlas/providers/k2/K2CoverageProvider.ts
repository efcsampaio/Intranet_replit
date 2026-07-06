// K2 — CoverageProvider (v1 stub). Retorna [] enquanto não temos KMZ processado
// em polígono. O Radar deriva "sem cobertura" e "potencial" a partir das NAPs.
import type { BoundingBox, CoverageProvider, LatLng } from "../types";

export class K2CoverageProvider implements CoverageProvider {
  constructor(private readonly tenantId: string) {}
  async listPolygons(_bbox: BoundingBox): Promise<Array<{ id: string; coords: LatLng[] }>> {
    return [];
  }
}
