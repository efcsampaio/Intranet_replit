// Helpers de geometria para fatiar polylines (lat/lng) por proporção.

export type Coord = [number, number]; // [lat, lng]

export function haversineMeters(a: Coord, b: Coord): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function interpolate(a: Coord, b: Coord, t: number): Coord {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

export function computeTotalLength(coords: Coord[]): number {
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    total += haversineMeters(coords[i - 1], coords[i]);
  }
  return total;
}

/**
 * Retorna o subtrecho da polyline entre as frações [startFrac, endFrac] (0..1).
 * Se startFrac >= endFrac ou polyline inválida, retorna [].
 */
export function sliceLineByFraction(
  coords: Coord[],
  startFrac: number,
  endFrac: number,
): Coord[] {
  if (!coords || coords.length < 2) return [];
  const s = Math.max(0, Math.min(1, Math.min(startFrac, endFrac)));
  const e = Math.max(0, Math.min(1, Math.max(startFrac, endFrac)));
  if (e - s < 1e-9) return [];

  const total = computeTotalLength(coords);
  if (total <= 0) return [];

  const startDist = total * s;
  const endDist = total * e;

  const out: Coord[] = [];
  let acc = 0;

  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1];
    const b = coords[i];
    const segLen = haversineMeters(a, b);
    if (segLen <= 0) continue;
    const nextAcc = acc + segLen;

    if (nextAcc >= startDist && acc <= endDist) {
      if (out.length === 0) {
        const tStart = Math.max(0, (startDist - acc) / segLen);
        out.push(interpolate(a, b, tStart));
      }
      if (nextAcc >= endDist) {
        const tEnd = Math.min(1, (endDist - acc) / segLen);
        out.push(interpolate(a, b, tEnd));
        break;
      } else {
        out.push(b);
      }
    }
    acc = nextAcc;
  }

  return out;
}

export function closestFractionOnLine(
  coords: Coord[],
  point: Coord,
): { fraction: number; distanceMeters: number } | null {
  if (!coords || coords.length < 2) return null;

  const total = computeTotalLength(coords);
  if (total <= 0) return null;

  const lat0 = point[0];
  const lng0 = point[1];
  const cosLat = Math.cos((lat0 * Math.PI) / 180);
  const toXY = (c: Coord) => ({
    x: (c[1] - lng0) * 111320 * cosLat,
    y: (c[0] - lat0) * 111320,
  });

  let bestDistance = Number.POSITIVE_INFINITY;
  let bestDistanceAlong = 0;
  let distanceAlong = 0;

  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1];
    const b = coords[i];
    const segLen = haversineMeters(a, b);
    if (segLen <= 0) continue;

    const ax = toXY(a).x;
    const ay = toXY(a).y;
    const bx = toXY(b).x;
    const by = toXY(b).y;
    const vx = bx - ax;
    const vy = by - ay;
    const denom = vx * vx + vy * vy;
    const t = denom > 0 ? Math.max(0, Math.min(1, -(ax * vx + ay * vy) / denom)) : 0;
    const px = ax + vx * t;
    const py = ay + vy * t;
    const d = Math.hypot(px, py);

    if (d < bestDistance) {
      bestDistance = d;
      bestDistanceAlong = distanceAlong + segLen * t;
    }

    distanceAlong += segLen;
  }

  return { fraction: bestDistanceAlong / total, distanceMeters: bestDistance };
}

export function sliceLineAroundPoint(
  coords: Coord[],
  point: Coord,
  lengthMeters: number,
  maxDistanceMeters = 120,
): Coord[] {
  const closest = closestFractionOnLine(coords, point);
  const total = computeTotalLength(coords);
  if (!closest || total <= 0 || closest.distanceMeters > maxDistanceMeters) return [];

  const halfFrac = Math.max(5, lengthMeters / 2) / total;
  return sliceLineByFraction(coords, closest.fraction - halfFrac, closest.fraction + halfFrac);
}
