// Página principal do Radar Comercial (Projeto Atlas — NAP First).
import { useCallback, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Radar, Filter, Sparkles } from "lucide-react";
import { TenantProvider } from "@/modules/atlas/tenant/TenantContext";
import { RadarProvidersProvider, useRadarProviders } from "@/modules/atlas/providers/RadarProvidersContext";
import { RadarDashboard } from "./components/RadarDashboard";
import { RadarSearchBar } from "./components/RadarSearchBar";
import { RadarFilters, DEFAULT_FILTERS, type RadarFilterState } from "./components/RadarFilters";
import { RadarMap } from "./components/RadarMap";
import { AddressSidebar } from "./components/AddressSidebar";
import { AtlasTechPanel } from "./components/AtlasTechPanel";
import { NapDetailPanel } from "./components/NapDetailPanel";
import { BestOpportunitiesPanel } from "./components/BestOpportunitiesPanel";
import { DiscardedNapsPanel } from "./components/DiscardedNapsPanel";
import { useRadarKpis } from "./hooks/useRadarKpis";
import type { AddressDetail, Lead, NapCommercialMetrics } from "@/modules/atlas/providers/types";


function RadarComercialShell() {
  const { erp } = useRadarProviders();
  const { kpis, loading: kpisLoading } = useRadarKpis();
  const [filters, setFilters] = useState<RadarFilterState>(DEFAULT_FILTERS);
  const [selected, setSelected] = useState<AddressDetail | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [focus, setFocus] = useState<{ lat: number; lng: number } | null>(null);
  const [extraLeads, setExtraLeads] = useState<Lead[]>([]);
  const [napPrefixo, setNapPrefixo] = useState<string | null>(null);
  const [napOpen, setNapOpen] = useState(false);
  const [filteredNaps, setFilteredNaps] = useState<NapCommercialMetrics[]>([]);

  const handlePick = (addr: AddressDetail) => {
    setSelected(addr);
    setSheetOpen(true);
    setFocus({ lat: addr.lat, lng: addr.lng });
  };

  // Ranking automático (Atlas conduz a navegação — sem busca manual).
  const rankedNaps = useMemo(
    () => [...filteredNaps].sort((a, b) => b.score - a.score || b.livres - a.livres),
    [filteredNaps]
  );

  const goToNap = useCallback((prefixo: string) => {
    const nap = filteredNaps.find((n) => n.prefixo_nap === prefixo);
    if (!nap) return;
    setNapPrefixo(prefixo);
    setNapOpen(true);
    setFocus({ lat: nap.lat, lng: nap.lng });
  }, [filteredNaps]);

  const goToNext = useCallback(() => {
    if (rankedNaps.length === 0) return;
    const currentIdx = napPrefixo
      ? rankedNaps.findIndex((n) => n.prefixo_nap === napPrefixo)
      : -1;
    const nextIdx = (currentIdx + 1) % rankedNaps.length;
    goToNap(rankedNaps[nextIdx].prefixo_nap);
  }, [rankedNaps, napPrefixo, goToNap]);

  const handleNapPick = (prefixo: string) => goToNap(prefixo);

  return (
    <div className="h-[calc(100vh-56px)] w-full flex flex-col bg-[#040c20] text-slate-100 p-3 gap-3">
      <div className="flex items-center gap-3 flex-wrap">
        <div className="h-9 w-9 rounded-lg bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center">
          <Radar className="h-4 w-4 text-cyan-300" />
        </div>
        <div>
          <div className="text-xs uppercase tracking-widest text-slate-400">Projeto Atlas</div>
          <h1 className="text-lg font-semibold text-slate-100 leading-tight">Radar Comercial · NAP First</h1>
        </div>
        <Badge variant="outline" className="border-cyan-500/30 text-cyan-300">Beta</Badge>
        <Badge variant="outline" className="border-white/10 text-slate-400">ERP: {erp.name}</Badge>
        <div className="flex-1 min-w-[240px] max-w-lg ml-auto">
          <RadarSearchBar onSelect={handlePick} />
        </div>
      </div>

      <RadarDashboard kpis={kpis} loading={kpisLoading} />

      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[240px_1fr_420px] gap-3">
        <div className="hidden lg:block min-h-0">
          <RadarFilters value={filters} onChange={setFilters} />
        </div>
        <Card className="bg-slate-900/40 border-white/10 backdrop-blur p-0 overflow-hidden min-h-0">
          <RadarMap
            filters={filters}
            onAddressPick={handlePick}
            onNapPick={handleNapPick}
            focus={focus}
            extraLeads={extraLeads}
            highlightedNap={napPrefixo}
            onFilteredNapsChange={setFilteredNaps}
          />
        </Card>
        <div className="hidden lg:block min-h-0">
          <BestOpportunitiesPanel
            naps={filteredNaps}
            multiplicador={filters.multiplicador}
            selectedPrefixo={napPrefixo}
            onGoTo={goToNap}
            onNext={goToNext}
          />
        </div>
      </div>

      <DiscardedNapsPanel naps={filteredNaps} />

      <AtlasTechPanel onLeads={({ leads }) => setExtraLeads(leads)} />

      <AddressSidebar addr={selected} open={sheetOpen} onOpenChange={setSheetOpen} />
      <NapDetailPanel
        prefixo={napPrefixo}
        open={napOpen}
        onOpenChange={(o) => {
          setNapOpen(o);
          if (!o) setNapPrefixo(null);
        }}
        raio_m={filters.raio_m}
        multiplicador={filters.multiplicador}
        onCentralizar={(lat, lng) => setFocus({ lat, lng })}
      />
    </div>
  );
}

export default function RadarComercialPage() {
  return (
    <TenantProvider>
      <RadarProvidersProvider>
        <RadarComercialShell />
      </RadarProvidersProvider>
    </TenantProvider>
  );
}
