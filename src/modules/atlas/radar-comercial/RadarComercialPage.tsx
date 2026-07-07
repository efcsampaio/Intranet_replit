// Página principal do Radar Comercial (Projeto Atlas — NAP First).
// Layout NAP-first: mapa (protagonista) + sidebar contextual.
// Painel Técnico, KPIs globais e NAPs descartadas ficam em menu "Debug".
import { useCallback, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Radar, SlidersHorizontal, Bug } from "lucide-react";
import { TenantProvider } from "@/modules/atlas/tenant/TenantContext";
import { RadarProvidersProvider, useRadarProviders } from "@/modules/atlas/providers/RadarProvidersContext";
import { RadarDashboard } from "./components/RadarDashboard";
import { RadarSearchBar } from "./components/RadarSearchBar";
import { RadarFilters, DEFAULT_FILTERS, type RadarFilterState } from "./components/RadarFilters";
import { RadarMap } from "./components/RadarMap";
import { AddressSidebar } from "./components/AddressSidebar";
import { AtlasTechPanel } from "./components/AtlasTechPanel";
import { NapDetailPanel } from "./components/NapDetailPanel";
import { NapQuickCard } from "./components/NapQuickCard";
import { BestOpportunitiesPanel } from "./components/BestOpportunitiesPanel";
import { AcademyButton, AcademyTour } from "@/modules/atlas/academy";
import { DiscardedNapsPanel } from "./components/DiscardedNapsPanel";
import { useRadarKpis } from "./hooks/useRadarKpis";
import type { AddressDetail, Lead, NapCommercialMetrics } from "@/modules/atlas/providers/types";

type DebugView = "tech" | "kpis" | "discarded" | null;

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
  const [debugView, setDebugView] = useState<DebugView>(null);

  const handlePick = (addr: AddressDetail) => {
    setSelected(addr);
    setSheetOpen(true);
    setFocus({ lat: addr.lat, lng: addr.lng });
  };

  const rankedNaps = useMemo(
    () => [...filteredNaps].sort((a, b) => b.score - a.score || b.livres - a.livres),
    [filteredNaps]
  );

  const goToNap = useCallback((prefixo: string) => {
    const nap = filteredNaps.find((n) => n.prefixo_nap === prefixo);
    if (!nap) return;
    setNapPrefixo(prefixo);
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

  const selectedNap = useMemo(
    () => (napPrefixo ? filteredNaps.find((n) => n.prefixo_nap === napPrefixo) ?? null : null),
    [napPrefixo, filteredNaps]
  );

  const openNapDetail = () => setNapOpen(true);

  return (
    <div className="h-[calc(100vh-56px)] w-full flex flex-col bg-[#040c20] text-slate-100 p-3 gap-3">
      {/* Header */}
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
        <AcademyButton moduleId="radar" />
        <AcademyTour />

        <div className="flex-1 min-w-[240px] max-w-lg ml-auto">
          <RadarSearchBar onSelect={handlePick} />
        </div>

        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-800">
              <SlidersHorizontal className="h-4 w-4 mr-1.5" /> Filtros
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-[320px] p-0 bg-slate-950 border-white/10">
            <ScrollArea className="max-h-[70vh]">
              <div className="p-3">
                <RadarFilters value={filters} onChange={setFilters} />
              </div>
            </ScrollArea>
          </PopoverContent>
        </Popover>

        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="border-white/10 bg-slate-900/60 text-slate-400 hover:bg-slate-800">
              <Bug className="h-4 w-4 mr-1.5" /> Debug
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-56 p-1 bg-slate-950 border-white/10">
            <button
              onClick={() => setDebugView("kpis")}
              className="w-full text-left text-sm px-2 py-1.5 rounded hover:bg-white/5 text-slate-200"
            >
              KPIs globais
            </button>
            <button
              onClick={() => setDebugView("tech")}
              className="w-full text-left text-sm px-2 py-1.5 rounded hover:bg-white/5 text-slate-200"
            >
              Painel técnico (Data Stone)
            </button>
            <button
              onClick={() => setDebugView("discarded")}
              className="w-full text-left text-sm px-2 py-1.5 rounded hover:bg-white/5 text-slate-200"
            >
              NAPs descartadas
            </button>
          </PopoverContent>
        </Popover>
      </div>

      {/* Main: map + right sidebar */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1fr_400px] gap-3">
        <Card className="bg-slate-900/40 border-white/10 backdrop-blur p-0 overflow-hidden min-h-0">
          <RadarMap
            filters={filters}
            onAddressPick={handlePick}
            onNapPick={goToNap}
            focus={focus}
            extraLeads={extraLeads}
            highlightedNap={napPrefixo}
            onFilteredNapsChange={setFilteredNaps}
          />
        </Card>

        <div className="hidden lg:flex min-h-0 flex-col gap-3 overflow-y-auto">
          {selectedNap && (
            <NapQuickCard nap={selectedNap} onOpenDetail={openNapDetail} />
          )}
          <BestOpportunitiesPanel
            naps={filteredNaps}
            multiplicador={filters.multiplicador}
            selectedPrefixo={napPrefixo}
            onGoTo={goToNap}
            onNext={goToNext}
          />
        </div>
      </div>

      {/* Debug modals */}
      <Dialog open={debugView === "kpis"} onOpenChange={(o) => !o && setDebugView(null)}>
        <DialogContent className="max-w-5xl bg-slate-950 border-white/10 text-slate-100">
          <DialogHeader>
            <DialogTitle>KPIs globais</DialogTitle>
          </DialogHeader>
          <RadarDashboard kpis={kpis} loading={kpisLoading} />
        </DialogContent>
      </Dialog>

      <Dialog open={debugView === "tech"} onOpenChange={(o) => !o && setDebugView(null)}>
        <DialogContent className="max-w-5xl bg-slate-950 border-white/10 text-slate-100 max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Painel técnico · Data Stone</DialogTitle>
          </DialogHeader>
          <AtlasTechPanel onLeads={({ leads }) => setExtraLeads(leads)} />
        </DialogContent>
      </Dialog>

      <Dialog open={debugView === "discarded"} onOpenChange={(o) => !o && setDebugView(null)}>
        <DialogContent className="max-w-6xl bg-slate-950 border-white/10 text-slate-100 max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>NAPs descartadas</DialogTitle>
          </DialogHeader>
          <DiscardedNapsPanel naps={filteredNaps} />
        </DialogContent>
      </Dialog>

      <AddressSidebar addr={selected} open={sheetOpen} onOpenChange={setSheetOpen} />
      <NapDetailPanel
        prefixo={napPrefixo}
        open={napOpen}
        onOpenChange={(o) => {
          setNapOpen(o);
          if (!o) {
            /* keep napPrefixo so QuickCard remains visible */
          }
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
