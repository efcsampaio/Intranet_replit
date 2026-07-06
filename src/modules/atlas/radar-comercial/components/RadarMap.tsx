// RadarMap — orquestra camadas + heatmap sobre o BaseMap.
// Recarrega dados por bbox conforme o usuário move/zooma.
import { useEffect, useRef, useState } from "react";
import { CircleMarker, Popup, useMap } from "react-leaflet";
import { BaseMap } from "@/modules/atlas/shared/map/BaseMap";
import { HeatmapLayer } from "@/modules/atlas/shared/map/HeatmapLayer";
import { MapLayerToggle, type LayerOption } from "@/modules/atlas/shared/map/MapLayerToggle";
import { useRadarProviders } from "@/modules/atlas";
import type { BoundingBox, CustomerPoint, Lead, NapPoint, AddressDetail } from "@/modules/atlas/providers/types";
import type { RadarFilterState } from "./RadarFilters";

interface Props {
  filters: RadarFilterState;
  onAddressPick: (addr: AddressDetail) => void;
  focus: { lat: number; lng: number } | null;
  extraLeads?: Lead[];
}

// Componente interno que reage a moveend do Leaflet.
function BBoxWatcher({ onChange }: { onChange: (b: BoundingBox) => void }) {
  const map = useMap();
  useEffect(() => {
    const emit = () => {
      const b = map.getBounds();
      onChange({
        south: b.getSouth(), west: b.getWest(),
        north: b.getNorth(), east: b.getEast(),
      });
    };
    emit();
    map.on("moveend", emit);
    map.on("zoomend", emit);
    return () => {
      map.off("moveend", emit);
      map.off("zoomend", emit);
    };
  }, [map, onChange]);
  return null;
}

function FocusMover({ target }: { target: { lat: number; lng: number } | null }) {
  const map = useMap();
  useEffect(() => {
    if (target) map.flyTo([target.lat, target.lng], Math.max(map.getZoom(), 17), { duration: 0.8 });
  }, [map, target]);
  return null;
}

const DEFAULT_LAYERS: LayerOption[] = [
  { id: "heatmap", label: "Heatmap de oportunidade", color: "#a855f7", enabled: true },
  { id: "clientes_ativos", label: "Clientes ativos", color: "#22c55e", enabled: true },
  { id: "clientes_cancelados", label: "Clientes cancelados", color: "#fb923c", enabled: false },
  { id: "leads", label: "Leads", color: "#3b82f6", enabled: true },
  { id: "naps", label: "NAPs", color: "#eab308", enabled: true },
  { id: "potencial", label: "Áreas de potencial", color: "#c084fc", enabled: false },
];

export function RadarMap({ filters, onAddressPick, focus, extraLeads = [] }: Props) {
  const { customer, nap, lead, address } = useRadarProviders();
  const [bbox, setBbox] = useState<BoundingBox | null>(null);
  const [layers, setLayers] = useState<LayerOption[]>(DEFAULT_LAYERS);
  const [customers, setCustomers] = useState<CustomerPoint[]>([]);
  const [naps, setNaps] = useState<NapPoint[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const activeReq = useRef(0);

  const enabled = Object.fromEntries(layers.map((l) => [l.id, l.enabled])) as Record<string, boolean>;

  useEffect(() => {
    if (!bbox) return;
    const id = ++activeReq.current;
    (async () => {
      const jobs: Promise<any>[] = [];
      if (enabled.clientes_ativos && filters.clientes_ativos) {
        jobs.push(customer.listByBBox(bbox, { limit: 3000 }));
      } else {
        jobs.push(Promise.resolve([]));
      }
      jobs.push(enabled.naps ? nap.listByBBox(bbox, { limit: 500 }) : Promise.resolve([]));
      jobs.push(enabled.leads ? lead.listByBBox(bbox, { limit: 300, minScore: filters.lead_score_min }) : Promise.resolve([]));

      const [c, n, l] = await Promise.all(jobs);
      if (id !== activeReq.current) return;
      setCustomers(c);
      setNaps((n as NapPoint[]).filter((x) => x.portas_livres >= filters.portas_livres_min));
      setLeads(l);
    })();
  }, [bbox, filters, customer, nap, lead, enabled.clientes_ativos, enabled.naps, enabled.leads]);

  // Heatmap: peso combinado — lead score + portas livres de NAP próxima.
  const heatPoints: Array<[number, number, number]> = enabled.heatmap
    ? [
        ...leads.map((x) => [x.lat, x.lng, Math.min(x.score / 100, 1)] as [number, number, number]),
        ...naps.filter((n) => n.portas_livres > 4).map((n) => [n.lat, n.lng, Math.min(n.portas_livres / 16, 1)] as [number, number, number]),
      ]
    : [];

  const toggleLayer = (id: string, en: boolean) =>
    setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, enabled: en } : l)));

  return (
    <div className="relative h-full w-full">
      <BaseMap center={[-23.5505, -46.6333]} zoom={13} className="h-full w-full rounded-lg overflow-hidden">
        <BBoxWatcher onChange={setBbox} />
        <FocusMover target={focus} />

        {enabled.heatmap && heatPoints.length > 0 && <HeatmapLayer points={heatPoints} />}

        {enabled.clientes_ativos && customers.map((c) => (
          <CircleMarker
            key={`c-${c.id}`}
            center={[c.lat, c.lng]}
            radius={3}
            pathOptions={{ color: "#22c55e", fillColor: "#22c55e", fillOpacity: 0.7, weight: 0 }}
            eventHandlers={{
              click: async () => {
                const a = await address.getById(`cli-${c.id}`);
                if (a) onAddressPick(a);
              },
            }}
          />
        ))}

        {enabled.leads && leads.map((l) => (
          <CircleMarker
            key={`l-${l.id}`}
            center={[l.lat, l.lng]}
            radius={l.score >= 70 ? 6 : 4}
            pathOptions={{
              color: l.qualificado ? "#60a5fa" : "#3b82f6",
              fillColor: "#3b82f6", fillOpacity: 0.5, weight: 1,
            }}
            eventHandlers={{
              click: () => onAddressPick({
                id: l.id,
                logradouro: l.endereco,
                numero: "",
                lat: l.lat, lng: l.lng,
                cobertura: true,
                lead_score: l.score,
                cliente_k2: false,
                ultima_campanha: null,
              }),
            }}
          />
        ))}

        {extraLeads.map((l) => (
          <CircleMarker
            key={`x-${l.id}`}
            center={[l.lat, l.lng]}
            radius={l.score >= 70 ? 7 : 5}
            pathOptions={{ color: "#a855f7", fillColor: "#a855f7", fillOpacity: 0.55, weight: 1 }}
            eventHandlers={{
              click: () => onAddressPick({
                id: l.id, logradouro: l.endereco, numero: "",
                lat: l.lat, lng: l.lng, cobertura: true,
                lead_score: l.score, cliente_k2: false, ultima_campanha: null,
              }),
            }}
          />
        ))}

        {enabled.naps && naps.map((n) => (
          <CircleMarker
            key={`n-${n.id}`}
            center={[n.lat, n.lng]}
            radius={5}
            pathOptions={{
              color: n.portas_livres > 4 ? "#eab308" : "#f97316",
              fillColor: "#eab308", fillOpacity: 0.85, weight: 1,
            }}
          >
            <Popup>
              <div className="text-xs">
                <div className="font-semibold">{n.prefixo}</div>
                <div>Ocupação: {n.ocupacao}/{n.capacidade}</div>
                <div>Portas livres: {n.portas_livres}</div>
              </div>
            </Popup>
          </CircleMarker>
        ))}
      </BaseMap>

      <div className="absolute top-3 right-3 w-64 z-[400]">
        <MapLayerToggle layers={layers} onToggle={toggleLayer} />
      </div>
    </div>
  );
}
