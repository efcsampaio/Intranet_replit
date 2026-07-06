// RadarMap — NAP First: as NAPs (com sua área de influência) são a camada
// principal. Leads/clientes viram camadas opcionais. Clicar em uma NAP
// aciona onNapPick, que abre o NapDetailPanel na página.
import { useEffect, useMemo, useRef, useState } from "react";
import { Circle, CircleMarker, Popup, useMap } from "react-leaflet";
import { BaseMap } from "@/modules/atlas/shared/map/BaseMap";
import { HeatmapLayer } from "@/modules/atlas/shared/map/HeatmapLayer";
import { useRadarProviders } from "@/modules/atlas";
import type {
  BoundingBox, CustomerPoint, Lead, AddressDetail, NapCommercialMetrics,
} from "@/modules/atlas/providers/types";
import { analyzeCapacity } from "@/modules/atlas/services/NapCapacityAnalyzer";
import type { RadarFilterState } from "./RadarFilters";

interface Props {
  filters: RadarFilterState;
  onAddressPick: (addr: AddressDetail) => void;
  onNapPick?: (prefixo: string) => void;
  focus: { lat: number; lng: number } | null;
  extraLeads?: Lead[];
  highlightedNap?: string | null;
  onFilteredNapsChange?: (naps: NapCommercialMetrics[]) => void;
}

function BBoxWatcher({ onChange }: { onChange: (b: BoundingBox) => void }) {
  const map = useMap();
  useEffect(() => {
    const emit = () => {
      const b = map.getBounds();
      onChange({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() });
    };
    emit();
    map.on("moveend", emit);
    map.on("zoomend", emit);
    return () => { map.off("moveend", emit); map.off("zoomend", emit); };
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

function napColor(nap: NapCommercialMetrics): string {
  if (nap.score >= 80) return "#22c55e";
  if (nap.score >= 60) return "#84cc16";
  if (nap.score >= 40) return "#eab308";
  if (nap.score >= 20) return "#f97316";
  return "#6b7280";
}

export function RadarMap({ filters, onAddressPick, onNapPick, focus, extraLeads = [], highlightedNap = null, onFilteredNapsChange }: Props) {
  const { customer, lead, napCommercial } = useRadarProviders();
  const [bbox, setBbox] = useState<BoundingBox | null>(null);
  const [customers, setCustomers] = useState<CustomerPoint[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [napsCom, setNapsCom] = useState<NapCommercialMetrics[]>([]);
  const activeReq = useRef(0);

  // Carrega NAPs comerciais uma vez (todas), filtragem no cliente.
  useEffect(() => {
    let cancelled = false;
    napCommercial.listNapsWithMetrics()
      .then((rows) => { if (!cancelled) setNapsCom(rows); })
      .catch((e) => console.error("[RadarMap] listNapsWithMetrics", e));
    return () => { cancelled = true; };
  }, [napCommercial]);

  // Camadas opcionais por bbox
  useEffect(() => {
    if (!bbox) return;
    const id = ++activeReq.current;
    (async () => {
      const [c, l] = await Promise.all([
        filters.clientes_ativos ? customer.listByBBox(bbox, { limit: 2000 }) : Promise.resolve([]),
        filters.layer_leads ? lead.listByBBox(bbox, { limit: 300, minScore: filters.lead_score_min }) : Promise.resolve([]),
      ]);
      if (id !== activeReq.current) return;
      setCustomers(c as any);
      setLeads(l as any);
    })();
  }, [bbox, filters.clientes_ativos, filters.layer_leads, filters.lead_score_min, customer, lead]);

  // Aplica filtros NAP First
  const napsFiltrados = useMemo(() => {
    return napsCom.filter((n) => {
      if (filters.somente_com_capacidade && n.livres <= 0) return false;
      if (n.livres < filters.portas_livres_min) return false;
      if (n.score < filters.score_min) return false;
      const pct = n.ocupacao_pct ?? 0;
      if (pct < filters.ocupacao_min || pct > filters.ocupacao_max) return false;
      if (filters.bairro && !(n.bairro ?? "").toLowerCase().includes(filters.bairro.toLowerCase())) return false;
      if (filters.nap && !n.prefixo_nap.toLowerCase().includes(filters.nap.toLowerCase())) return false;
      return true;
    });
  }, [napsCom, filters]);

  // Emite a lista filtrada para consumidores externos (painel de oportunidades).
  useEffect(() => {
    onFilteredNapsChange?.(napsFiltrados);
  }, [napsFiltrados, onFilteredNapsChange]);

  // Heatmap: pontos ponderados apenas nas NAPs filtradas (peso = score * livres).
  const heatPoints: Array<[number, number, number]> = filters.layer_heatmap
    ? napsFiltrados.map((n) => [n.lat, n.lng, Math.min((n.score / 100) * Math.min(n.livres / 10, 1) + 0.1, 1)] as [number, number, number])
    : [];

  return (
    <div className="relative h-full w-full">
      <BaseMap center={[-23.5505, -46.6333]} zoom={13} className="h-full w-full rounded-lg overflow-hidden">
        <BBoxWatcher onChange={setBbox} />
        <FocusMover target={focus} />

        {filters.layer_heatmap && heatPoints.length > 0 && <HeatmapLayer points={heatPoints} />}

        {filters.clientes_ativos && customers.map((c) => (
          <CircleMarker
            key={`c-${c.id}`}
            center={[c.lat, c.lng]}
            radius={2}
            pathOptions={{ color: "#22c55e", fillColor: "#22c55e", fillOpacity: 0.5, weight: 0 }}
          />
        ))}

        {filters.layer_leads && leads.map((l) => (
          <CircleMarker
            key={`l-${l.id}`}
            center={[l.lat, l.lng]}
            radius={4}
            pathOptions={{ color: "#3b82f6", fillColor: "#3b82f6", fillOpacity: 0.5, weight: 1 }}
            eventHandlers={{
              click: () => onAddressPick({
                id: l.id, logradouro: l.endereco, numero: "",
                lat: l.lat, lng: l.lng, cobertura: true,
                lead_score: l.score, cliente_k2: false, ultima_campanha: null,
              }),
            }}
          />
        ))}

        {extraLeads.map((l) => (
          <CircleMarker
            key={`x-${l.id}`}
            center={[l.lat, l.lng]}
            radius={5}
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

        {/* Área de influência — só para NAP destacada, ou quando houver apenas 1 filtrada.
            Sprint UX: não poluir o mapa com todos os raios. */}
        {filters.layer_cobertura && napsFiltrados
          .filter((n) => highlightedNap ? n.prefixo_nap === highlightedNap : napsFiltrados.length === 1)
          .map((n) => (
            <Circle
              key={`cov-${n.prefixo_nap}`}
              center={[n.lat, n.lng]}
              radius={filters.raio_m}
              pathOptions={{
                color: napColor(n), fillColor: napColor(n),
                fillOpacity: 0.1, weight: 2, opacity: 0.6, dashArray: "4 4",
              }}
            />
          ))}

        {/* NAPs */}
        {filters.layer_naps && napsFiltrados.map((n) => {
          const cap = analyzeCapacity(n);
          const isHighlighted = highlightedNap === n.prefixo_nap;
          const dimmed = highlightedNap != null && !isHighlighted;
          const baseRadius = Math.max(5, Math.min(3 + n.livres * 0.7, 12));
          return (
            <CircleMarker
              key={`n-${n.prefixo_nap}`}
              center={[n.lat, n.lng]}
              radius={isHighlighted ? baseRadius + 4 : baseRadius}
              pathOptions={{
                color: isHighlighted ? "#ffffff" : napColor(n),
                fillColor: napColor(n),
                fillOpacity: dimmed ? 0.25 : 0.9,
                weight: isHighlighted ? 3 : 1,
                opacity: dimmed ? 0.35 : 1,
              }}
              eventHandlers={{ click: () => onNapPick?.(n.prefixo_nap) }}
            >
              <Popup>
                <div className="text-xs space-y-0.5">
                  <div className="font-semibold">{n.nome_exibido}</div>
                  {n.bairro && <div className="text-slate-500">{n.bairro}</div>}
                  <div>Portas: {n.ocupados}/{n.capacidade} · <b>{n.livres} livres</b></div>
                  <div>Score: <b>{n.score}</b> · {cap.label}</div>
                  <div className="text-blue-600 underline cursor-pointer" onClick={() => onNapPick?.(n.prefixo_nap)}>
                    Ver oportunidades →
                  </div>
                </div>
              </Popup>
            </CircleMarker>
          );
        })}
      </BaseMap>

      <div className="absolute top-3 right-3 z-[400] bg-slate-900/80 border border-white/10 rounded-lg px-3 py-2 text-[11px] text-slate-300 backdrop-blur">
        <div className="font-semibold text-slate-100 mb-1">NAP First</div>
        <div>{napsFiltrados.length} NAPs no filtro</div>
        <div className="text-slate-400">Cor por Score Comercial</div>
      </div>
    </div>
  );
}
