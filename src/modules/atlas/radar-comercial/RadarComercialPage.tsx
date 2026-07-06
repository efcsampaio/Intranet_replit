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
    <div className="min-h-[calc(100vh-56px)] lg:h-[calc(100vh-56px)] w-full flex flex-col bg-[#040c20] text-slate-100 p-2 sm:p-3 gap-2 sm:gap-3">
      <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
        <div className="h-9 w-9 rounded-lg bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center shrink-0">
          <Radar className="h-4 w-4 text-cyan-300" />
        </div>
        <div className="min-w-0">
          <div className="text-[10px] sm:text-xs uppercase tracking-widest text-slate-400">Projeto Atlas</div>
          <h1 className="text-base sm:text-lg font-semibold text-slate-100 leading-tight truncate">Radar Comercial · NAP First</h1>
        </div>
        <Badge variant="outline" className="border-cyan-500/30 text-cyan-300 hidden sm:inline-flex">Beta</Badge>
        <Badge variant="outline" className="border-white/10 text-slate-400 hidden md:inline-flex">ERP: {erp.name}</Badge>
        <div className="w-full order-last lg:order-none lg:flex-1 lg:min-w-[240px] lg:max-w-lg lg:ml-auto">
          <RadarSearchBar onSelect={handlePick} />
        </div>
      </div>

      <RadarDashboard kpis={kpis} loading={kpisLoading} />

      {/* Ações mobile — abrem filtros e ranking em Sheets */}
      <div className="flex gap-2 lg:hidden">
        <Sheet>
          <SheetTrigger asChild>
            <Button variant="outline" size="sm" className="flex-1 h-9 border-white/10 bg-slate-900/60 text-slate-200">
              <Filter className="h-3.5 w-3.5 mr-1.5" /> Filtros
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-[85vw] max-w-sm bg-[#040c20] border-white/10 p-0">
            <div className="h-full p-3 overflow-auto">
              <RadarFilters value={filters} onChange={setFilters} />
            </div>
          </SheetContent>
        </Sheet>
        <Sheet>
          <SheetTrigger asChild>
            <Button size="sm" className="flex-1 h-9 bg-fuchsia-500/90 hover:bg-fuchsia-400 text-white">
              <Sparkles className="h-3.5 w-3.5 mr-1.5" /> Oportunidades ({filteredNaps.filter(n => n.has_official_coverage).length})
            </Button>
          </SheetTrigger>
          <SheetContent side="right" className="w-[92vw] max-w-md bg-[#040c20] border-white/10 p-0">
            <div className="h-full">
              <BestOpportunitiesPanel
                naps={filteredNaps}
                multiplicador={filters.multiplicador}
                selectedPrefixo={napPrefixo}
                onGoTo={goToNap}
                onNext={goToNext}
              />
            </div>
          </SheetContent>
        </Sheet>
      </div>

      <div className="lg:flex-1 lg:min-h-0 grid grid-cols-1 lg:grid-cols-[240px_1fr_420px] gap-3">
        <div className="hidden lg:block min-h-0">
          <RadarFilters value={filters} onChange={setFilters} />
        </div>
        <Card className="bg-slate-900/40 border-white/10 backdrop-blur p-0 overflow-hidden min-h-[60vh] lg:min-h-0">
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

      {/* Atlas Conduz inline no mobile (garante visibilidade sem depender do Sheet) */}
      <div className="lg:hidden">
        <div className="h-[70vh]">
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
