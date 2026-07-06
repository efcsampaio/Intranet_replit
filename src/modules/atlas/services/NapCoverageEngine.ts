// NapCoverageEngine
// Cálculos geodésicos para área de influência das NAPs.
export interface LatLng { lat: number; lng: number }

export function haversineMeters(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/** Gera anel poligonal aproximado (72 lados) do círculo de cobertura, em GeoJSON [lng,lat]. */
export function circleGeoJSON(center: LatLng, radiusM: number, sides = 72): [number, number][] {
  const coords: [number, number][] = [];
  const R = 6371000;
  const lat = (center.lat * Math.PI) / 180;
  const d = radiusM / R;
  for (let i = 0; i <= sides; i++) {
    const brng = (i * 2 * Math.PI) / sides;
    const latP = Math.asin(Math.sin(lat) * Math.cos(d) + Math.cos(lat) * Math.sin(d) * Math.cos(brng));
    const lngP = (center.lng * Math.PI) / 180 +
      Math.atan2(
        Math.sin(brng) * Math.sin(d) * Math.cos(lat),
        Math.cos(d) - Math.sin(lat) * Math.sin(latP),
      );
    coords.push([(lngP * 180) / Math.PI, (latP * 180) / Math.PI]);
  }
  return coords;
}
