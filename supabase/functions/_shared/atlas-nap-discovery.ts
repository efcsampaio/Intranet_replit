// atlas-nap-discovery
// Pipe puro: dado um ponto (NAP), retorna as ruas dentro do raio + top ruas
// mais próximas (auditoria). Faz uma query em rua_osm; sem outros efeitos.
import { haversineMeters, type Point } from "./atlas-spatial-filter.ts";
import { normStr } from "./atlas-address-normalizer.ts";

const MAX_STREETS = 12;

export interface Street {
  nome: string;
  bairro: string | null;
  dist_m: number;
}

export interface DiscoveryResult {
  streets_scanned: number;
  streets_in_radius: Street[];
  top_closest: Street[];
}

export async function discoverStreetsInRadius(
  client: any,
  napPoint: Point,
  raio_m: number,
  bairroHint: string | null,
): Promise<DiscoveryResult> {
  let ruas: any[] = [];
  if (bairroHint) {
    const { data } = await client
      .from("rua_osm").select("nome, bairro, coords")
      .ilike("bairro", `%${bairroHint}%`).limit(400);
    ruas = (data as any[]) ?? [];
  }
  if (ruas.length === 0) {
    const { data } = await client
      .from("rua_osm").select("nome, bairro, coords").limit(4000);
    ruas = (data as any[]) ?? [];
  }

  const scanned = ruas.length;
  const allDistances: Street[] = [];
  for (const r of ruas) {
    const coords = Array.isArray(r.coords) ? r.coords : [];
    if (coords.length === 0) continue;
    let minD = Infinity;
    for (const pt of coords) {
      const lat = Number(pt?.[0]);
      const lng = Number(pt?.[1]);
      if (isNaN(lat) || isNaN(lng)) continue;
      const d = haversineMeters(napPoint, { lat, lng });
      if (d < minD) minD = d;
      if (minD <= raio_m * 0.3) break;
    }
    if (Number.isFinite(minD)) {
      allDistances.push({
        nome: String(r.nome ?? ""),
        bairro: r.bairro ?? null,
        dist_m: Math.round(minD),
      });
    }
  }
  allDistances.sort((a, b) => a.dist_m - b.dist_m);
  const inRadius = allDistances.filter((s) => s.dist_m <= raio_m).slice(0, MAX_STREETS);
  const topClosest = allDistances.slice(0, 10);
  return { streets_scanned: scanned, streets_in_radius: inRadius, top_closest: topClosest };
}

// Descobre a cidade dominante para um bairro (via clientes_ixc).
export async function resolveCidade(
  client: any,
  bairro: string | null,
  defaultCidade: string,
): Promise<string> {
  if (!bairro) return defaultCidade;
  const { data } = await client
    .from("clientes_ixc").select("cidade")
    .ilike("bairro", `%${bairro}%`).not("cidade", "is", null).limit(50);
  if (!data || (data as any[]).length === 0) return defaultCidade;
  const counts = new Map<string, number>();
  for (const r of data as any[]) {
    const c = String(r.cidade ?? "").trim();
    if (!c) continue;
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  let best = defaultCidade;
  let bestN = 0;
  for (const [c, n] of counts) if (n > bestN) { best = c; bestN = n; }
  return best;
}

export { normStr };
