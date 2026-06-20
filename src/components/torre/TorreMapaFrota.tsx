import { useEffect, useMemo, useRef, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { MapContainer, TileLayer, Marker, Popup, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

// Fix default marker icons (Vite doesn't resolve Leaflet's relative urls)
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
});

type Vehicle = {
  vehicle_id: string;
  placa: string | null;
  nome_tecnico: string | null;
  lat: number;
  lng: number;
  ts: string;
  speed_kmh: number | null;
  ignition: boolean | null;
  endereco: string | null;
};

const STALE_MIN = 15;

function vehicleIcon(v: Vehicle) {
  const ageMin = (Date.now() - new Date(v.ts).getTime()) / 60000;
  const stale = ageMin > STALE_MIN;
  const moving = (v.speed_kmh ?? 0) > 3;
  const color = stale ? "#64748b" : moving ? "#10b981" : "#f59e0b";
  const label = (v.placa || v.vehicle_id).slice(-4);
  const html = `
    <div style="display:flex;flex-direction:column;align-items:center;">
      <div style="background:${color};color:white;font-size:10px;font-weight:700;
        padding:2px 6px;border-radius:6px;white-space:nowrap;
        box-shadow:0 1px 3px rgba(0,0,0,.4);border:1px solid rgba(255,255,255,.6);">
        ${label}
      </div>
      <div style="width:10px;height:10px;background:${color};border:2px solid white;
        border-radius:50%;margin-top:-2px;box-shadow:0 1px 3px rgba(0,0,0,.5);"></div>
    </div>`;
  return L.divIcon({ html, className: "torre-veh-marker", iconSize: [40, 30], iconAnchor: [20, 28] });
}

function FitBounds({ points }: { points: [number, number][] }) {
  const map = useMap();
  const fittedRef = useRef(false);
  useEffect(() => {
    if (fittedRef.current || points.length === 0) return;
    if (points.length === 1) {
      map.setView(points[0], 14);
    } else {
      map.fitBounds(L.latLngBounds(points), { padding: [40, 40] });
    }
    fittedRef.current = true;
  }, [points, map]);
  return null;
}

export default function TorreMapaFrota() {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    const { data: mapeamento } = await supabase
      .from("torre_veiculos_mapeamento" as any)
      .select("vehicle_id, placa, nome_tecnico, ativo");
    const ativos = ((mapeamento as any[]) ?? []).filter((m) => m.ativo);
    if (ativos.length === 0) {
      setVehicles([]);
      setLoading(false);
      return;
    }
    const ids = ativos.map((m) => m.vehicle_id);
    // Last position per vehicle: pull recent events and reduce client-side
    const { data: eventos } = await supabase
      .from("torre_telemetria_eventos" as any)
      .select("vehicle_id, lat, lng, ts, speed_kmh, ignition, endereco")
      .in("vehicle_id", ids)
      .not("lat", "is", null)
      .order("ts", { ascending: false })
      .limit(2000);
    const last = new Map<string, any>();
    for (const ev of (eventos as any[]) ?? []) {
      if (!last.has(ev.vehicle_id)) last.set(ev.vehicle_id, ev);
    }
    const merged: Vehicle[] = ativos
      .map((m) => {
        const ev = last.get(m.vehicle_id);
        if (!ev) return null;
        return {
          vehicle_id: m.vehicle_id,
          placa: m.placa,
          nome_tecnico: m.nome_tecnico,
          lat: Number(ev.lat),
          lng: Number(ev.lng),
          ts: ev.ts,
          speed_kmh: ev.speed_kmh,
          ignition: ev.ignition,
          endereco: ev.endereco,
        } as Vehicle;
      })
      .filter(Boolean) as Vehicle[];
    setVehicles(merged);
    setLoading(false);
  };

  useEffect(() => {
    load();
    const ch = supabase
      .channel("torre-telemetria-rt")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "torre_telemetria_eventos" },
        () => load(),
      )
      .subscribe();
    const id = setInterval(load, 60_000);
    return () => {
      supabase.removeChannel(ch);
      clearInterval(id);
    };
  }, []);

  const points = useMemo<[number, number][]>(
    () => vehicles.map((v) => [v.lat, v.lng]),
    [vehicles],
  );

  const center: [number, number] = points[0] ?? [-23.55, -46.63];

  return (
    <Card>
      <CardContent className="p-0 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b">
          <div>
            <h3 className="text-sm font-semibold">Mapa de frota em tempo real</h3>
            <p className="text-xs text-muted-foreground">
              {loading ? "Carregando posições…" : `${vehicles.length} veículo(s) com posição recente`}
            </p>
          </div>
          <div className="flex items-center gap-2 text-[10px]">
            <Badge variant="outline" className="border-emerald-500 text-emerald-500">Movimento</Badge>
            <Badge variant="outline" className="border-amber-500 text-amber-500">Parado</Badge>
            <Badge variant="outline" className="border-slate-500 text-slate-400">Sem sinal</Badge>
          </div>
        </div>
        <div style={{ height: 520, width: "100%" }}>
          <MapContainer center={center} zoom={11} style={{ height: "100%", width: "100%" }} scrollWheelZoom>
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            <FitBounds points={points} />
            {vehicles.map((v) => (
              <Marker key={v.vehicle_id} position={[v.lat, v.lng]} icon={vehicleIcon(v)}>
                <Popup>
                  <div className="text-xs space-y-1">
                    <p className="font-semibold text-sm">
                      {v.placa || v.vehicle_id}
                    </p>
                    {v.nome_tecnico && <p>👤 {v.nome_tecnico}</p>}
                    <p>🕒 {new Date(v.ts).toLocaleString("pt-BR")}</p>
                    <p>🚗 {(v.speed_kmh ?? 0).toString()} km/h</p>
                    {v.endereco && <p className="text-muted-foreground">📍 {v.endereco}</p>}
                  </div>
                </Popup>
              </Marker>
            ))}
          </MapContainer>
        </div>
      </CardContent>
    </Card>
  );
}
