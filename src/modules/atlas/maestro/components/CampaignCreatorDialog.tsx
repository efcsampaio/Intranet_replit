import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Loader2 } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { useMaestro } from "../providers/MaestroProvidersContext";
import type { WaTemplate, Flow } from "../providers/types";

export interface CreatorSeedOpportunity {
  address_key: string;
  logradouro?: string; numero?: string; bairro?: string; cidade?: string; uf?: string; cep?: string;
  latitude?: number | null; longitude?: number | null; score?: number;
  phone?: string | null; whatsapp?: string | null;
}

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  sourceNapId: string | null;
  opportunities: CreatorSeedOpportunity[];
  onCreated?: (campaignId: string) => void;
}

export function CampaignCreatorDialog({ open, onOpenChange, sourceNapId, opportunities, onCreated }: Props) {
  const { campaign, templates, flows } = useMaestro();
  const [step, setStep] = useState(1);
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [tpl, setTpl] = useState<string | null>(null);
  const [flow, setFlow] = useState<string | null>(null);
  const [tplList, setTplList] = useState<WaTemplate[]>([]);
  const [flowList, setFlowList] = useState<Flow[]>([]);
  const [saving, setSaving] = useState(false);
  const [mode, setMode] = useState<"simulacao" | "piloto">("simulacao");
  const [batchSize, setBatchSize] = useState(25);
  const [intervalMin, setIntervalMin] = useState(10);
  const MAX_PILOT = 200;

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setName(sourceNapId ? `Campanha NAP ${sourceNapId} · ${new Date().toLocaleDateString("pt-BR")}` : "Nova campanha");
    setSelected(new Set(opportunities.map((o) => o.address_key)));
    setTpl(null); setFlow(null);
    setMode("simulacao"); setBatchSize(25); setIntervalMin(10);
    templates.list().then(setTplList).catch(() => setTplList([]));
    flows.list().then(setFlowList).catch(() => setFlowList([]));
  }, [open, sourceNapId, opportunities, templates, flows]);

  const toggle = (k: string) => {
    const n = new Set(selected);
    n.has(k) ? n.delete(k) : n.add(k);
    setSelected(n);
  };
  const allChecked = selected.size === opportunities.length && opportunities.length > 0;
  const toggleAll = () => setSelected(new Set(allChecked ? [] : opportunities.map((o) => o.address_key)));

  const pilotOverLimit = mode === "piloto" && selected.size > MAX_PILOT;
  const handleCreate = async () => {
    setSaving(true);
    try {
      const payload = {
        name,
        source: sourceNapId ? "radar_nap" : "manual",
        source_nap_id: sourceNapId,
        template_id: tpl,
        flow_id: flow,
        opportunities: opportunities.filter((o) => selected.has(o.address_key)),
        pilot_mode: mode === "piloto",
        batch_size: mode === "piloto" ? batchSize : undefined,
        batch_interval_minutes: mode === "piloto" ? intervalMin : undefined,
        max_leads: mode === "piloto" ? MAX_PILOT : undefined,
      };
      const res = await campaign.create(payload);
      toast({
        title: mode === "piloto" ? "Piloto criado (aguardando confirmação real)" : "Campanha criada (simulação)",
        description: `${res.leads_count} leads · ${name}`,
      });
      onCreated?.(res.campaign.id);
      onOpenChange(false);
    } catch (e: any) {
      toast({ title: "Falha ao criar", description: String(e?.message ?? e), variant: "destructive" });
    } finally { setSaving(false); }
  };

  const TOTAL_STEPS = 5;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl bg-slate-950 border border-white/10 text-slate-100">
        <DialogHeader>
          <DialogTitle>Criar campanha · {mode === "piloto" ? "Piloto Controlado" : "Modo simulação"}</DialogTitle>
          <DialogDescription className="text-slate-400 text-xs">
            Passo {step} de {TOTAL_STEPS} · {mode === "piloto" ? "envio real exige confirmação explícita depois." : "nenhum disparo real será feito."}
          </DialogDescription>
        </DialogHeader>

        {step === 1 && (
          <div className="space-y-3">
            <label className="text-xs text-slate-400">Nome da campanha</label>
            <Input value={name} onChange={(e) => setName(e.target.value)} className="bg-slate-900 border-white/10" />
            <div className="text-xs text-slate-500">
              Origem: {sourceNapId ? <Badge variant="outline" className="border-cyan-500/30 text-cyan-300">NAP {sourceNapId}</Badge> : "manual"}
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-2 max-h-80 overflow-y-auto">
            <div className="flex items-center gap-2 text-xs sticky top-0 bg-slate-950 py-1">
              <Checkbox checked={allChecked} onCheckedChange={toggleAll} /> Selecionar todos ({selected.size}/{opportunities.length})
            </div>
            {opportunities.map((o) => (
              <label key={o.address_key} className="flex items-center gap-2 text-xs p-1.5 rounded hover:bg-white/5">
                <Checkbox checked={selected.has(o.address_key)} onCheckedChange={() => toggle(o.address_key)} />
                <div className="flex-1 min-w-0">
                  <div className="text-slate-100 truncate">{o.logradouro} {o.numero && o.numero !== "SN" ? `, ${o.numero}` : ""}</div>
                  <div className="text-[10px] text-slate-500 truncate">{[o.bairro, o.cidade].filter(Boolean).join(" · ")}</div>
                </div>
                <div className="text-emerald-300 font-mono">{o.score ?? "—"}</div>
              </label>
            ))}
          </div>
        )}

        {step === 3 && (
          <div className="space-y-3">
            <div>
              <label className="text-xs text-slate-400">Template WhatsApp (opcional)</label>
              <select value={tpl ?? ""} onChange={(e) => setTpl(e.target.value || null)}
                className="w-full mt-1 bg-slate-900 border border-white/10 rounded px-2 py-1.5 text-sm">
                <option value="">— sem template —</option>
                {tplList.map((t) => <option key={t.id} value={t.id}>{t.meta_name} ({t.language})</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs text-slate-400">Fluxo (opcional)</label>
              <select value={flow ?? ""} onChange={(e) => setFlow(e.target.value || null)}
                className="w-full mt-1 bg-slate-900 border border-white/10 rounded px-2 py-1.5 text-sm">
                <option value="">— sem fluxo —</option>
                {flowList.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </div>
            <div className="text-[10px] text-slate-500">
              Piloto exige template aprovado da Meta para envio real. Sem template você fica limitado ao dry-run.
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-3">
            <label className="text-xs text-slate-400">Modo de execução</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode("simulacao")}
                className={`text-left rounded-md border p-3 text-xs ${mode === "simulacao" ? "border-cyan-500/60 bg-cyan-500/10" : "border-white/10 bg-slate-900/60"}`}
              >
                <div className="font-semibold text-slate-100 mb-1">Simulação (dry-run)</div>
                <div className="text-slate-400">Nenhum WhatsApp real é enviado. Ideal para validar segmentação.</div>
              </button>
              <button
                type="button"
                onClick={() => setMode("piloto")}
                className={`text-left rounded-md border p-3 text-xs ${mode === "piloto" ? "border-emerald-500/60 bg-emerald-500/10" : "border-white/10 bg-slate-900/60"}`}
              >
                <div className="font-semibold text-slate-100 mb-1">Piloto Controlado</div>
                <div className="text-slate-400">Envio real via API oficial da Meta, com confirmação explícita, lotes e auto-pausa.</div>
              </button>
            </div>
            {mode === "piloto" && (
              <div className="grid grid-cols-2 gap-3 pt-2">
                <div>
                  <label className="text-[11px] text-slate-400">Tamanho do lote</label>
                  <Input type="number" min={5} max={50} value={batchSize}
                    onChange={(e) => setBatchSize(Math.max(5, Math.min(50, Number(e.target.value) || 25)))}
                    className="bg-slate-900 border-white/10 mt-1" />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400">Intervalo entre lotes (min)</label>
                  <Input type="number" min={2} max={120} value={intervalMin}
                    onChange={(e) => setIntervalMin(Math.max(2, Math.min(120, Number(e.target.value) || 10)))}
                    className="bg-slate-900 border-white/10 mt-1" />
                </div>
                {pilotOverLimit && (
                  <div className="col-span-2 text-[11px] text-red-300">
                    Piloto aceita no máximo {MAX_PILOT} leads. Reduza a seleção no passo 2.
                  </div>
                )}
                <div className="col-span-2 text-[10px] text-slate-500">
                  Auto-pausa se falha &gt; 15% ou opt-out &gt; 3%. Envio real só começa após confirmação explícita.
                </div>
              </div>
            )}
          </div>
        )}

        {step === 5 && (
          <div className="space-y-2 text-sm">
            <div className="rounded-md border border-white/10 bg-slate-900/60 p-3 space-y-1">
              <div><span className="text-slate-400 text-xs">Nome:</span> {name}</div>
              <div><span className="text-slate-400 text-xs">Origem:</span> {sourceNapId ? `NAP ${sourceNapId}` : "manual"}</div>
              <div><span className="text-slate-400 text-xs">Leads:</span> {selected.size}</div>
              <div><span className="text-slate-400 text-xs">Template:</span> {tplList.find((t) => t.id === tpl)?.meta_name ?? "—"}</div>
              <div><span className="text-slate-400 text-xs">Fluxo:</span> {flowList.find((f) => f.id === flow)?.name ?? "—"}</div>
              <div className="pt-1">
                {mode === "piloto" ? (
                  <Badge variant="outline" className="border-emerald-500/40 text-emerald-300 text-[10px]">
                    Piloto Controlado · lote {batchSize} · a cada {intervalMin}min
                  </Badge>
                ) : (
                  <Badge variant="outline" className="border-amber-500/30 text-amber-300 text-[10px]">Modo simulação (dry-run)</Badge>
                )}
              </div>
              {mode === "piloto" && (
                <div className="text-[10px] text-slate-500 pt-1">
                  Após criar, abra a tela do Piloto e confirme a frase de segurança para iniciar o envio real.
                </div>
              )}
            </div>
          </div>
        )}

        <DialogFooter className="flex justify-between">
          <Button variant="outline" className="border-white/10 text-slate-300"
            onClick={() => step === 1 ? onOpenChange(false) : setStep(step - 1)}>
            {step === 1 ? "Cancelar" : "Voltar"}
          </Button>
          {step < TOTAL_STEPS ? (
            <Button onClick={() => setStep(step + 1)}
              disabled={(step === 2 && selected.size === 0) || (step === 4 && pilotOverLimit)}
              className="bg-cyan-500 hover:bg-cyan-400 text-white">Próximo</Button>
          ) : (
            <Button onClick={handleCreate} disabled={saving || selected.size === 0 || pilotOverLimit}
              className={mode === "piloto" ? "bg-emerald-500 hover:bg-emerald-400 text-white" : "bg-cyan-500 hover:bg-cyan-400 text-white"}>
              {saving && <Loader2 className="h-3 w-3 mr-2 animate-spin" />}
              {mode === "piloto" ? "Criar piloto" : "Criar em modo simulação"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
