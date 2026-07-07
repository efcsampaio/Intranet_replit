// atlas-spatial-filter
// Utilitários espaciais puros: Haversine, bbox e filtro de leads por raio.
import { normStr, normNumero, stripStreetType } from "./atlas-address-normalizer.ts";

export interface Point {
  lat: number;
  lng: number;
}

export function haversineMeters(a: Point, b: Point): number {
  const R = 6371000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export function bboxAround(center: Point, meters: number) {
  const dLat = meters / 111_320;
  const dLng = meters / (111_320 * Math.cos((center.lat * Math.PI) / 180));
  return {
    minLat: center.lat - dLat, maxLat: center.lat + dLat,
    minLng: center.lng - dLng, maxLng: center.lng + dLng,
  };
}

export interface RawLead {
  key: string;
  cep: string;
  logradouro: string;
  numero: string;
  latitude: number | null;
  longitude: number | null;
}

export interface FilterResult {
  eligible_count: number;
  discarded_active_clients: number;
  discarded_out_of_radius: number;
  discarded_by_street: number; // "cep_generico"
  nearest_lead: { endereco: string; cep: string; distancia_m: number } | null;
  samples: Array<{
    endereco: string;
    cep: string;
    motivo: string;
    distancia_m: number | null;
    cliente_ativo: boolean;
  }>;
}

// Filtra leads por: (a) cliente já ativo, (b) fora do raio Haversine,
// (c) sem geo E rua não pertence às ruas do raio → CEP genérico.
export function filterLeadsByRadius(
  leads: RawLead[],
  napPoint: Point,
  raio_m: number,
  streetsNoRaio: Array<{ nome: string }>,
  clientesAtivos: Set<string>,
): FilterResult {
  const ruasSet = new Set(streetsNoRaio.map((s) => stripStreetType(s.nome)));
  const result: FilterResult = {
    eligible_count: 0,
    discarded_active_clients: 0,
    discarded_out_of_radius: 0,
    discarded_by_street: 0,
    nearest_lead: null,
    samples: [],
  };

  for (const l of leads) {
    const k = normStr(l.logradouro) + "|" + normNumero(l.numero);
    const clienteAtivo = clientesAtivos.has(k);
    const ruaNorm = stripStreetType(l.logradouro || "");
    const ruaBateNoRaio = ruaNorm.length > 0 && ruasSet.has(ruaNorm);
    let dist: number | null = null;
    if (l.latitude != null && l.longitude != null) {
      dist = Math.round(haversineMeters(napPoint, { lat: l.latitude, lng: l.longitude }));
      if (result.nearest_lead == null || dist < result.nearest_lead.distancia_m) {
        result.nearest_lead = {
          endereco: `${l.logradouro || "?"}, ${l.numero || "SN"}`,
          cep: l.cep || "",
          distancia_m: dist,
        };
      }
    }

    let motivo: string | null = null;
    if (clienteAtivo) {
      result.discarded_active_clients++;
      motivo = "cliente_ativo";
    } else if (dist != null && dist > raio_m) {
      result.discarded_out_of_radius++;
      motivo = "fora_do_raio";
    } else if (dist == null && !ruaBateNoRaio) {
      result.discarded_by_street++;
      motivo = "cep_generico";
    } else if (dist == null) {
      result.eligible_count++;
      motivo = "sem_geo_lead";
    } else {
      result.eligible_count++;
    }
    if (motivo && result.samples.length < 10) {
      result.samples.push({
        endereco: `${l.logradouro || "?"}, ${l.numero || "SN"}`,
        cep: l.cep || "",
        motivo,
        distancia_m: dist,
        cliente_ativo: clienteAtivo,
      });
    }
  }
  return result;
}
