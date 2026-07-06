// BaseMap — primitivo compartilhado por todos os módulos Atlas.
// Segue o mesmo visual do Mapa de Infraestrutura das NAPs (tile CartoDB dark).
import { MapContainer, TileLayer, useMap } from "react-leaflet";
import { useEffect, type ReactNode } from "react";
import type { Map as LMap } from "leaflet";
import "leaflet/dist/leaflet.css";

interface BaseMapProps {
  center?: [number, number];
  zoom?: number;
  className?: string;
  children?: ReactNode;
  onReady?: (map: LMap) => void;
}

function MapReady({ onReady }: { onReady?: (m: LMap) => void }) {
  const map = useMap();
  useEffect(() => {
    if (onReady) onReady(map);
  }, [map, onReady]);
  return null;
}

export function BaseMap({
  center = [-23.5505, -46.6333],
  zoom = 13,
  className = "h-full w-full",
  children,
  onReady,
}: BaseMapProps) {
  return (
    <MapContainer
      center={center}
      zoom={zoom}
      className={className}
      preferCanvas
      style={{ background: "#040c20" }}
    >
      <TileLayer
        url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
        attribution='&copy; <a href="https://carto.com/">CARTO</a> &copy; OpenStreetMap contributors'
        subdomains={["a", "b", "c", "d"]}
        maxZoom={19}
      />
      <MapReady onReady={onReady} />
      {children}
    </MapContainer>
  );
}
