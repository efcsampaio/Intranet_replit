// Atlas · Maestro — página principal.
import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Music, Play, Loader2 } from "lucide-react";
import { TenantProvider } from "@/modules/atlas/tenant/TenantContext";
import { MaestroProvidersProvider, useMaestro } from "./providers/MaestroProvidersContext";
import { MaestroDashboard } from "./components/MaestroDashboard";
import { CampaignList } from "./components/CampaignList";
import { CampaignFunnel } from "./components/CampaignFunnel";
import { LeadTimeline } from "./components/LeadTimeline";
import { MaestroTechPanel } from "./components/MaestroTechPanel";
import { AcademyButton, AcademyTour } from "@/modules/atlas/academy";
import { TemplatePicker } from "./components/TemplatePicker";
import { FlowBuilder } from "./components/FlowBuilder";
import { calculateMetrics } from "./services/CampaignMetricsCalculator";
import type { Campaign, CampaignLead } from "./providers/types";
import { toast } from "@/hooks/use-toast";
import { useSearchParams } from "react-router-dom";

function Shell() {
  const { campaign: campaignProv } = useMaestro();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [selected, setSelected] = useState<Campaign | null>(null);
  const [leads, setLeads] = useState<CampaignLead[]>([]);
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [params] = useSearchParams();

  const load = async () => {
    setLoading(true);
    try { setCampaigns(await campaignProv.list()); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  useEffect(() => {
    const target = params.get("campaign");
    if (!target || !campaigns.length) return;
    const c = campaigns.find((x) => x.id === target);
    if (c) setSelected(c);
  }, [params, campaigns]);

  useEffect(() => {
    if (!selected) return;
    campaignProv.listLeads(selected.id).then(setLeads).catch(() => setLeads([]));
  }, [selected, campaignProv]);

  const metrics = useMemo(() => selected ? calculateMetrics(leads) : null, [selected, leads]);

  const totals = useMemo(() => {
    const ativas = campaigns.filter((c) => c.status === "running").length;
    return {
      campanhas_ativas: ativas,
      leads_em_curso: leads.filter((l) => l.status === "active").length,
      taxa_entrega: metrics?.taxa_entrega ?? 0,
      taxa_interacao: metrics?.taxa_interacao ?? 0,
      taxa_conversao: metrics?.taxa_conversao ?? 0,
    };
  }, [campaigns, leads, metrics]);

  const simulate = async () => {
    if (!selected) return;
    setRunning(true);
    try {
      const r = await campaignProv.simulate(selected.id);
      toast({ title: "Simulação concluída", description: `${r.disparados} disparos · ${r.entregues} entregues · ${r.falhas} falhas` });
      setLeads(await campaignProv.listLeads(selected.id));
      setCampaigns(await campaignProv.list());
    } catch (e: any) {
      toast({ title: "Falha na simulação", description: String(e?.message ?? e), variant: "destructive" });
    } finally { setRunning(false); }
  };

  return (
    <div className="h-[calc(100vh-56px)] w-full flex flex-col bg-[#040c20] text-slate-100 p-3 gap-3 overflow-y-auto">
      <div className="flex items-center gap-3 flex-wrap">
        <div className="h-9 w-9 rounded-lg bg-fuchsia-500/10 border border-fuchsia-500/30 flex items-center justify-center">
          <Music className="h-4 w-4 text-fuchsia-300" />
        </div>
        <div>
          <div className="text-xs uppercase tracking-widest text-slate-400">Projeto Atlas</div>
          <h1 className="text-lg font-semibold leading-tight">Maestro · Orquestrador de Campanhas</h1>
        </div>
        <Badge variant="outline" className="border-fuchsia-500/30 text-fuchsia-300">Beta</Badge>
        <Badge variant="outline" className="border-amber-500/30 text-amber-300">Modo simulação</Badge>
        <AcademyButton moduleId="maestro" className="ml-auto" />
      </div>
      <AcademyTour />

      <MaestroDashboard totals={totals} />

      <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-3 flex-1 min-h-0">
        <Card className="bg-slate-900/40 border-white/10 p-3 overflow-y-auto min-h-0">
          <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-2">
            Campanhas {loading && <Loader2 className="inline h-3 w-3 animate-spin ml-1" />}
          </div>
          <CampaignList campaigns={campaigns} selectedId={selected?.id ?? null}
            onSelect={setSelected} />
        </Card>

        <div className="space-y-3 min-h-0 overflow-y-auto">
          {selected ? (
            <>
              <Card className="bg-slate-900/40 border-white/10 p-3">
                <div className="flex items-center gap-2 mb-3">
                  <div className="text-sm text-slate-100">{selected.name}</div>
                  <Badge variant="outline" className="text-[10px] border-white/10 text-slate-300">{leads.length} leads</Badge>
                  <Button size="sm" onClick={simulate} disabled={running || leads.length === 0}
                    className="ml-auto h-7 bg-emerald-500 hover:bg-emerald-400 text-white text-xs">
                    {running ? <Loader2 className="h-3 w-3 mr-2 animate-spin" /> : <Play className="h-3 w-3 mr-2" />}
                    Simular disparo
                  </Button>
                </div>
                <CampaignFunnel leads={leads} />
              </Card>

              <MaestroTechPanel campaign={selected} metrics={metrics} />

              <Card className="bg-slate-900/40 border-white/10 p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-2">Linha do tempo</div>
                <LeadTimeline campaignId={selected.id} />
              </Card>
            </>
          ) : (
            <Card className="bg-slate-900/40 border-white/10 p-8 text-center text-sm text-slate-400">
              Selecione uma campanha para ver funil, métricas e eventos.
            </Card>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Card className="bg-slate-900/40 border-white/10 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-2">Templates WhatsApp</div>
              <TemplatePicker />
            </Card>
            <Card className="bg-slate-900/40 border-white/10 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-2">Fluxos</div>
              <FlowBuilder />
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function MaestroPage() {
  return (
    <TenantProvider>
      <MaestroProvidersProvider>
        <Shell />
      </MaestroProvidersProvider>
    </TenantProvider>
  );
}
