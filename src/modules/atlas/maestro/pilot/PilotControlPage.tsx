// Sprint 6 · Piloto Operacional — tela de controle do piloto de uma campanha.
import { useEffect, useMemo, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TenantProvider } from "@/modules/atlas/tenant/TenantContext";
import { MaestroProvidersProvider, useMaestro } from "../providers/MaestroProvidersContext";
import type { Campaign, CampaignLead, PilotStats } from "../providers/types";
import { PilotConfirmDialog } from "./PilotConfirmDialog";
import { PilotChecklist, isChecklistComplete, loadChecklistState } from "./PilotChecklist";
import { ArrowLeft, Loader2, Lock, Pause, Play, Rocket, Square, Send, CheckCircle2, XCircle } from "lucide-react";
import { toast } from "@/hooks/use-toast";

function Kpi({ label, value, hint, tone }: { label: string; value: string | number; hint?: string; tone?: string }) {
  return (
    <Card className="p-3 bg-slate-900/60 border-white/10">
      <div className="text-[10px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`text-xl font-semibold mt-1 ${tone ?? "text-slate-100"}`}>{value}</div>
      {hint && <div className="text-[10px] text-slate-500 mt-0.5">{hint}</div>}
    </Card>
  );
}

function Inner() {
  const { campaignId } = useParams();
  const { campaign: prov } = useMaestro();
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [leads, setLeads] = useState<CampaignLead[]>([]);
  const [stats, setStats] = useState<PilotStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [checklistComplete, setChecklistComplete] = useState(false);

  const load = async () => {
    if (!campaignId) return;
    const [c, l, s] = await Promise.all([
      prov.get(campaignId),
      prov.listLeads(campaignId),
      prov.getPilotStats?.(campaignId) ?? Promise.resolve(null),
    ]);
    setCampaign(c); setLeads(l); setStats(s);
    setLoading(false);
  };

  useEffect(() => { load(); }, [campaignId]);
  useEffect(() => {
    if (!campaignId) return;
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [campaignId]);
  useEffect(() => {
    if (campaign) setChecklistComplete(isChecklistComplete(campaign, loadChecklistState(campaign.id)));
  }, [campaign]);

  const isReal = !!campaign?.pilot_confirmed_at && campaign.dry_run === false;
  const progressPct = useMemo(() => {
    if (!stats || stats.total === 0) return 0;
    return Math.round(((stats.total - stats.pending) / stats.total) * 100);
  }, [stats]);

  const dispatch = async () => {
    if (!campaignId) return;
    setBusy("dispatch");
    try {
      const r = await prov.dispatchNextBatch?.(campaignId);
      toast({ title: "Lote disparado", description: `${r?.sent ?? 0} enviados · ${r?.failed ?? 0} falhas (${r?.mode ?? "-"})` });
      load();
    } catch (e: any) { toast({ title: "Falha", description: String(e?.message ?? e), variant: "destructive" }); }
    finally { setBusy(null); }
  };
  const pause = async () => {
    if (!campaignId) return;
    setBusy("pause"); try { await prov.pausePilot?.(campaignId); load(); } finally { setBusy(null); }
  };
  const resume = async () => {
    if (!campaignId) return;
    setBusy("resume"); try { await prov.resumePilot?.(campaignId); load(); } finally { setBusy(null); }
  };
  const finish = async () => {
    if (!campaignId) return;
    if (!confirm("Encerrar piloto agora? O resultado será gravado na memória do Atlas.")) return;
    setBusy("finish");
    try { await prov.finishPilot?.(campaignId); toast({ title: "Piloto encerrado" }); load(); }
    catch (e: any) { toast({ title: "Falha", description: String(e?.message ?? e), variant: "destructive" }); }
    finally { setBusy(null); }
  };
  const confirmReal = async (phrase: string) => {
    if (!campaignId) return;
    try {
      await prov.confirmRealSend?.(campaignId, phrase);
      toast({ title: "Envio real habilitado", description: "Próximo lote irá disparar de verdade." });
      load();
    } catch (e: any) { toast({ title: "Falha ao confirmar", description: String(e?.message ?? e), variant: "destructive" }); }
  };

  if (loading) return <div className="min-h-screen bg-[#040c20] text-slate-300 flex items-center justify-center"><Loader2 className="animate-spin" /></div>;
  if (!campaign) return <div className="min-h-screen bg-[#040c20] text-slate-300 p-8">Campanha não encontrada.</div>;
  if (!campaign.pilot_mode) {
    return (
      <div className="min-h-screen bg-[#040c20] text-slate-100 p-8 space-y-3">
        <div className="text-amber-300">Esta campanha não é um Piloto Controlado.</div>
        <Link className="text-cyan-300 text-sm" to={`/atlas/maestro?campaign=${campaign.id}`}>Abrir no Maestro →</Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#040c20] text-slate-100">
      <header className="border-b border-white/10 px-6 py-4">
        <div className="mx-auto max-w-7xl flex items-center gap-3">
          <Link to="/atlas/maestro" className="text-slate-400 hover:text-slate-100"><ArrowLeft className="h-4 w-4" /></Link>
          <Rocket className="h-5 w-5 text-emerald-300" />
          <h2 className="text-lg font-semibold">Piloto Controlado</h2>
          <Badge variant="outline" className="border-emerald-500/40 text-emerald-300 text-[10px]">{campaign.status}</Badge>
          {isReal ? (
            <Badge className="bg-red-500/20 text-red-300 border border-red-500/40 text-[10px]">ENVIO REAL</Badge>
          ) : (
            <Badge className="bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px]">DRY-RUN</Badge>
          )}
          {campaign.auto_pause_reason && (
            <Badge className="bg-red-500/20 text-red-300 border border-red-500/40 text-[10px]">Auto-pausa: {campaign.auto_pause_reason}</Badge>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-6 space-y-5">
        <Card className="p-4 bg-slate-900/60 border-white/10">
          <div className="grid gap-3 md:grid-cols-4 text-sm">
            <div>
              <div className="text-[10px] uppercase text-slate-500">Campanha</div>
              <div className="text-slate-100">{campaign.name}</div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                {campaign.source === "radar_nap" && campaign.source_nap_id ? `NAP ${campaign.source_nap_id}` : campaign.source}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">Leads</div>
              <div className="text-slate-100">{stats?.total ?? leads.length}</div>
              <div className="text-[10px] text-slate-500">limite: {campaign.max_leads ?? 200}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">Template</div>
              <div className="text-slate-100">{campaign.template_id ? campaign.template_id.slice(0, 8) : "—"}</div>
              <div className="text-[10px] text-slate-500">lote {campaign.batch_size} · {campaign.batch_interval_minutes}min</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">Vendedor</div>
              <div className="text-slate-100">{campaign.assigned_to ?? "não atribuído"}</div>
              <div className="text-[10px] text-slate-500">
                {campaign.pilot_confirmed_at ? `Confirmado em ${new Date(campaign.pilot_confirmed_at).toLocaleString("pt-BR")}` : "Aguardando confirmação"}
              </div>
            </div>
          </div>

          <div className="mt-4 h-2 rounded-full bg-slate-800 overflow-hidden">
            <div className="h-full bg-emerald-500 transition-all" style={{ width: `${progressPct}%` }} />
          </div>
          <div className="text-[10px] text-slate-500 mt-1">{progressPct}% concluído · {stats?.pending ?? 0} leads pendentes</div>
        </Card>

        <div className="grid gap-3 md:grid-cols-4">
          <Kpi label="Enviados" value={stats?.sent ?? 0} tone="text-cyan-300" />
          <Kpi label="Entregues" value={stats?.delivered ?? 0} tone="text-emerald-300" />
          <Kpi label="Falhas" value={stats?.failed ?? 0} hint={stats ? `${(stats.fail_rate * 100).toFixed(1)}% · pausa >15%` : ""} tone="text-red-300" />
          <Kpi label="Respostas" value={stats?.replied ?? 0} tone="text-fuchsia-300" />
          <Kpi label="Opt-outs" value={stats?.opt_out ?? 0} hint={stats ? `${(stats.opt_out_rate * 100).toFixed(1)}% · pausa >3%` : ""} tone="text-amber-300" />
          <Kpi label="Vendas" value={stats?.won ?? 0} tone="text-emerald-200" />
          <Kpi label="Receita estimada" value={`R$ ${(stats?.receita_estimada ?? 0).toLocaleString("pt-BR")}`} tone="text-emerald-300" />
          <Kpi label="Pendentes" value={stats?.pending ?? 0} />
        </div>

        {!campaign.pilot_confirmed_at && campaign.status !== "finished" && (
          <PilotChecklist campaign={campaign} leads={leads} stats={stats} onCompleteChange={setChecklistComplete} />
        )}

        <Card className="p-4 bg-slate-900/60 border-white/10 flex flex-wrap items-center gap-2">
          {!campaign.pilot_confirmed_at && campaign.status !== "finished" && (
            <Button
              onClick={() => setConfirmOpen(true)}
              disabled={!checklistComplete}
              title={checklistComplete ? "" : "Complete o checklist pré-piloto para liberar"}
              className="bg-red-500 hover:bg-red-400 text-white disabled:bg-slate-700 disabled:text-slate-400"
            >
              {checklistComplete ? <Send className="h-3.5 w-3.5 mr-1" /> : <Lock className="h-3.5 w-3.5 mr-1" />}
              Iniciar envio real
            </Button>
          )}
          {campaign.status !== "finished" && (
            <Button onClick={dispatch} disabled={!!busy} variant="outline" className="border-emerald-500/40 text-emerald-300">
              {busy === "dispatch" ? <Loader2 className="h-3 w-3 mr-2 animate-spin" /> : <Play className="h-3 w-3 mr-2" />}
              Disparar próximo lote
            </Button>
          )}
          {campaign.status === "running" && (
            <Button onClick={pause} disabled={!!busy} variant="outline" className="border-amber-500/40 text-amber-300">
              <Pause className="h-3 w-3 mr-2" /> Pausar
            </Button>
          )}
          {campaign.status === "paused" && (
            <Button onClick={resume} disabled={!!busy} variant="outline" className="border-emerald-500/40 text-emerald-300">
              <Play className="h-3 w-3 mr-2" /> Retomar
            </Button>
          )}
          {campaign.status !== "finished" && (
            <Button onClick={finish} disabled={!!busy} variant="outline" className="border-white/10 text-slate-300 ml-auto">
              <Square className="h-3 w-3 mr-2" /> Encerrar piloto
            </Button>
          )}
        </Card>

        <Card className="p-4 bg-slate-900/60 border-white/10">
          <div className="text-xs text-slate-400 mb-2">Leads do piloto ({leads.length})</div>
          <div className="max-h-96 overflow-y-auto divide-y divide-white/5">
            {leads.map((l) => {
              const ref = (l.lead_ref ?? {}) as any;
              const label = [ref.logradouro, ref.numero, ref.bairro].filter(Boolean).join(" · ") || l.address_key || "sem endereço";
              const ok = ["entregue", "interagiu", "venceu"].includes(l.current_stage);
              const fail = l.current_stage === "falha" || l.status === "opt_out";
              return (
                <div key={l.id} className="flex items-center gap-2 py-1.5 text-xs">
                  <div className="w-4">
                    {ok ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> :
                     fail ? <XCircle className="h-3.5 w-3.5 text-red-400" /> :
                     <span className="inline-block w-2 h-2 rounded-full bg-slate-500" />}
                  </div>
                  <div className="flex-1 min-w-0 truncate text-slate-200">{label}</div>
                  <div className="text-[10px] text-slate-500 truncate w-32">{l.whatsapp || l.phone || "sem telefone"}</div>
                  <Badge variant="outline" className="text-[9px] border-white/10 text-slate-300">{l.current_stage}</Badge>
                </div>
              );
            })}
            {leads.length === 0 && <div className="text-xs text-slate-500 italic py-3">Nenhum lead.</div>}
          </div>
        </Card>
      </main>

      <PilotConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        onConfirm={confirmReal}
        campaignName={campaign.name}
        leadsCount={stats?.total ?? leads.length}
      />
    </div>
  );
}

export default function PilotControlPage() {
  return (
    <TenantProvider>
      <MaestroProvidersProvider>
        <Inner />
      </MaestroProvidersProvider>
    </TenantProvider>
  );
}
