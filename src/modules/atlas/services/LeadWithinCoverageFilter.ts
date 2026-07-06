// LeadWithinCoverageFilter — filtra leads dentro do raio de cobertura de uma NAP.
import { haversineMeters, type LatLng } from "./NapCoverageEngine";

export function filterLeadsWithinCoverage<T extends { lat?: number | null; lng?: number | null; latitude?: number | null; longitude?: number | null }>(
  leads: T[],
  center: LatLng,
  radiusM: number,
): Array<T & { distancia_m: number | null }> {
  const out: Array<T & { distancia_m: number | null }> = [];
  for (const l of leads) {
    const lat = (l as any).lat ?? (l as any).latitude;
    const lng = (l as any).lng ?? (l as any).longitude;
    if (lat == null || lng == null) {
      out.push({ ...l, distancia_m: null });
      continue;
    }
    const d = haversineMeters(center, { lat: Number(lat), lng: Number(lng) });
    if (d <= radiusM) out.push({ ...l, distancia_m: Math.round(d) });
  }
  return out;
}
