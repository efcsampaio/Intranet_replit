// HeatmapLayer — wrapper de leaflet.heat.
// Recebe pontos [lat, lng, intensidade(0..1)].
import { useEffect, useRef } from "react";
import { useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet.heat";

interface HeatmapLayerProps {
  points: Array<[number, number, number]>;
  radius?: number;
  blur?: number;
  maxZoom?: number;
  gradient?: Record<number, string>;
}

export function HeatmapLayer({
  points,
  radius = 28,
  blur = 22,
  maxZoom = 17,
  gradient,
}: HeatmapLayerProps) {
  const map = useMap();
  const layerRef = useRef<L.Layer | null>(null);

  useEffect(() => {
    // @ts-ignore leaflet.heat estende L com heatLayer
    const layer: L.Layer = L.heatLayer(points, {
      radius,
      blur,
      maxZoom,
      gradient: gradient ?? {
        0.2: "#312e81",
        0.4: "#6d28d9",
        0.6: "#a855f7",
        0.8: "#e879f9",
        1.0: "#f0abfc",
      },
    });
    layer.addTo(map);
    layerRef.current = layer;
    return () => {
      if (layerRef.current) map.removeLayer(layerRef.current);
      layerRef.current = null;
    };
  }, [map, points, radius, blur, maxZoom, gradient]);

  return null;
}
