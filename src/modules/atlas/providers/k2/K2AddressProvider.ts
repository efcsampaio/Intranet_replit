// K2 — AddressProvider. Busca em clientes_geolocalizacao e naps como fallback.
// Em versão futura, delegar para Google Maps (via connector) para reverse/lookup real.
import { supabase } from "@/integrations/supabase/client";
import type { AddressDetail, AddressProvider, LatLng } from "../types";

function hashScore(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) h = (h * 31 + input.charCodeAt(i)) >>> 0;
  return 40 + (h % 60); // 40-99
}

export class K2AddressProvider implements AddressProvider {
  constructor(private readonly tenantId: string) {}

  async search(query: string): Promise<AddressDetail[]> {
    const q = query.trim();
    if (q.length < 3) return [];

    const { data } = await supabase
      .from("clientes_geolocalizacao" as any)
      .select("id_cliente, endereco_completo, latitude, longitude")
      .ilike("endereco_completo", `%${q}%`)
      .not("latitude", "is", null)
      .limit(15);

    return ((data as any[]) ?? []).map((r) => ({
      id: `cli-${r.id_cliente}`,
      logradouro: (r.endereco_completo ?? "").split(",")[0] ?? "",
      numero: "",
      lat: Number(r.latitude),
      lng: Number(r.longitude),
      cobertura: true,
      cliente_k2: true,
      lead_score: hashScore(String(r.id_cliente)),
    }));
  }

  async getById(id: string): Promise<AddressDetail | null> {
    if (!id.startsWith("cli-")) return null;
    const clienteId = id.slice(4);
    const { data } = await supabase
      .from("clientes_geolocalizacao" as any)
      .select("id_cliente, endereco_completo, latitude, longitude")
      .eq("id_cliente", clienteId)
      .maybeSingle();
    if (!data) return null;
    const r = data as any;
    return {
      id,
      logradouro: (r.endereco_completo ?? "").split(",")[0] ?? "",
      numero: "",
      lat: Number(r.latitude),
      lng: Number(r.longitude),
      cobertura: true,
      cliente_k2: true,
      lead_score: hashScore(String(r.id_cliente)),
    };
  }

  async reverse(latlng: LatLng): Promise<AddressDetail | null> {
    // Placeholder: pega o cliente mais próximo por bounding box pequeno.
    const d = 0.0009; // ~100m
    const { data } = await supabase
      .from("clientes_geolocalizacao" as any)
      .select("id_cliente, endereco_completo, latitude, longitude")
      .gte("latitude", latlng.lat - d)
      .lte("latitude", latlng.lat + d)
      .gte("longitude", latlng.lng - d)
      .lte("longitude", latlng.lng + d)
      .limit(1);
    const row = (data as any[])?.[0];
    if (!row) {
      const idFake = `addr-${latlng.lat.toFixed(5)}-${latlng.lng.toFixed(5)}`;
      return {
        id: idFake,
        logradouro: "Endereço aproximado",
        numero: "",
        lat: latlng.lat,
        lng: latlng.lng,
        cobertura: false,
        cliente_k2: false,
        lead_score: hashScore(idFake),
      };
    }
    return {
      id: `cli-${row.id_cliente}`,
      logradouro: (row.endereco_completo ?? "").split(",")[0] ?? "",
      numero: "",
      lat: Number(row.latitude),
      lng: Number(row.longitude),
      cobertura: true,
      cliente_k2: true,
      lead_score: hashScore(String(row.id_cliente)),
    };
  }
}
