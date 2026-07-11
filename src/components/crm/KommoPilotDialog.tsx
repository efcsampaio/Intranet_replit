// KommoPilotDialog — botão "Iniciar piloto Kommo" com preview + arm.
// Chama a edge function atlas-kommo-pilot-enqueue em dois modos:
//   preview → contagens + amostra
//   arm     → cria campanha Atlas em pilot_mode + dry_run
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Rocket, Loader2, AlertTriangle, CheckCircle2 } from "lucide-react";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}

interface PreviewCounts {
  candidates: number; no_phone: number; invalid_phone: number; is_client: number; blacklist: number; cooldown: number; kept: number;
}
interface PreviewResp {
  counts: PreviewCounts;
  variant_split: { A: number; B: number };
  sample: Array<{ name: string; phone: string; first_seen_at: string; variant: "A" | "B"; first_name: string | null }>;
}
interface TplRow { id: string; meta_name: string; language: string; status: string }

export function KommoPilotDialog({ open, onOpenChange }: Props) {
  const [previewing, setPreviewing] = useState(false);
  const [arming, setArming] = useState(false);
  const [preview, setPreview] = useState<PreviewResp | null>(null);
  const [maxLeads, setMaxLeads] = useState(50);
  const [templates, setTemplates] = useState<TplRow[]>([]);
  const [tplA, setTplA] = useState<string>("");
  const [tplB, setTplB] = useState<string>("");

  // Carrega templates aprovados
  useEffect(() => {
    if (!open) return;
    (async () => {
      const { data } = await (supabase as any)
        .from("atlas_wa_templates")
        .select("id, meta_name, language, status")
        .eq("status", "approved")
        .order("meta_name");
      setTemplates(data ?? []);
    })();
  }, [open]);

  // Reseta ao fechar
  useEffect(() => {
    if (!open) { setPreview(null); setTplA(""); setTplB(""); }
  }, [open]);

  const runPreview = async () => {
    setPreviewing(true);
    try {
      const { data, error } = await supabase.functions.invoke("atlas-kommo-pilot-enqueue", {
        body: { mode: "preview", max_leads: maxLeads },
      });
      if (error) throw error;
      setPreview(data as PreviewResp);
    } catch (e) {
      toast({ title: "Falha no preview", description: (e as Error).message, variant: "destructive" });
    } finally { setPreviewing(false); }
  };

  const armPilot = async () => {
    if (!preview || preview.counts.kept === 0) return;
    const needA = preview.variant_split.A > 0;
    const needB = preview.variant_split.B > 0;
    if (needA && !tplA) { toast({ title: "Selecione o template A", description: "Há leads com nome real.", variant: "destructive" }); return; }
    if (needB && !tplB) { toast({ title: "Selecione o template B", description: "Há leads sem nome válido.", variant: "destructive" }); return; }
    setArming(true);
    try {
      const { data, error } = await supabase.functions.invoke("atlas-kommo-pilot-enqueue", {
        body: {
          mode: "arm",
          max_leads: maxLeads,
          template_a_id: tplA || null,
          template_b_id: tplB || null,
        },
      });
      if (error) throw error;
      const resp = data as any;
      toast({
        title: "Piloto armado ✓",
        description: `Campanha "${resp.campaign_name}" criada com ${resp.enqueued} leads em modo dry-run. Confirme em Atlas → Piloto.`,
      });
      onOpenChange(false);
    } catch (e) {
      toast({ title: "Falha ao armar piloto", description: (e as Error).message, variant: "destructive" });
    } finally { setArming(false); }
  };

  const c = preview?.counts;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl bg-slate-950 border-white/10 text-slate-100">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Rocket className="h-5 w-5 text-emerald-300" /> Piloto Kommo — Reengaje
          </DialogTitle>
          <DialogDescription className="text-slate-400">
            Seleciona leads Kommo frios (WhatsApp, &gt;15d, não-cliente IXC) e enfileira como campanha Atlas em modo piloto.
            Você ainda confirma o disparo real depois em <b className="text-slate-200">Atlas → Piloto</b>.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex items-end gap-3">
            <div>
              <label className="text-xs text-slate-400">Máximo de leads no piloto</label>
              <Input
                type="number" min={1} max={500} value={maxLeads}
                onChange={(e) => setMaxLeads(Math.max(1, Math.min(500, Number(e.target.value) || 50)))}
                className="w-28 h-9 mt-1 bg-slate-900 border-slate-700 text-slate-100 placeholder:text-slate-500"
              />
            </div>
            <Button onClick={runPreview} disabled={previewing} className="gap-2 h-9">
              {previewing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              Calcular preview
            </Button>
          </div>

          {c && (
            <div className="space-y-3">
              <div className="grid grid-cols-3 md:grid-cols-6 gap-2 text-center">
                {[
                  ["Candidatos", c.candidates, "text-slate-200"],
                  ["Sem telefone", c.no_phone, "text-slate-500"],
                  ["Inválido", c.invalid_phone, "text-slate-500"],
                  ["Já cliente", c.is_client, "text-amber-300"],
                  ["Blacklist", c.blacklist, "text-red-300"],
                  ["Cooldown 60d", c.cooldown, "text-slate-500"],
                ].map(([label, val, cls]) => (
                  <Card key={label as string} className="p-2 bg-slate-900/60 border-white/10">
                    <div className="text-[10px] text-slate-500 uppercase">{label}</div>
                    <div className={`text-lg font-semibold ${cls}`}>{val as number}</div>
                  </Card>
                ))}
              </div>

              <Card className="p-3 bg-emerald-500/10 border-emerald-500/30">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs text-emerald-300 uppercase">Serão enfileirados</div>
                    <div className="text-3xl font-bold text-emerald-200">{c.kept}</div>
                  </div>
                  <div className="text-right text-xs text-slate-300">
                    Variante A (com nome): <b className="text-slate-100">{preview!.variant_split.A}</b><br />
                    Variante B (só "Oi!"): <b className="text-slate-100">{preview!.variant_split.B}</b>
                  </div>
                </div>
              </Card>

              {/* Amostra */}
              {preview!.sample.length > 0 && (
                <div>
                  <div className="text-xs text-slate-400 mb-1">Amostra (10 primeiros)</div>
                  <div className="rounded border border-white/10 divide-y divide-white/5 max-h-40 overflow-auto">
                    {preview!.sample.map((s, i) => (
                      <div key={i} className="flex items-center justify-between px-3 py-1.5 text-xs">
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className={s.variant === "A" ? "border-cyan-500/40 text-cyan-300" : "border-slate-500/40 text-slate-300"}>
                            {s.variant}
                          </Badge>
                          <span className="text-slate-200">{s.name}</span>
                        </div>
                        <span className="text-slate-500 font-mono">{s.phone}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Template A/B */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-400 flex items-center gap-1">
                    Template A <span className="text-slate-500">(com &#123;&#123;1&#125;&#125; = nome)</span>
                    {preview!.variant_split.A > 0 && <span className="text-red-400">*</span>}
                  </label>
                  <Select value={tplA} onValueChange={setTplA}>
                    <SelectTrigger className="h-9 mt-1 bg-slate-900 border-slate-700 text-slate-100 data-[placeholder]:text-slate-500">
                      <SelectValue placeholder="Selecionar…" />
                    </SelectTrigger>
                    <SelectContent className="bg-slate-900 border-slate-700 text-slate-100">
                      {templates.map((t) => (
                        <SelectItem key={t.id} value={t.id} className="focus:bg-slate-800 focus:text-slate-100">{t.meta_name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="text-xs text-slate-400 flex items-center gap-1">
                    Template B <span className="text-slate-500">(sem variável / "Oi!")</span>
                    {preview!.variant_split.B > 0 && <span className="text-red-400">*</span>}
                  </label>
                  <Select value={tplB} onValueChange={setTplB}>
                    <SelectTrigger className="h-9 mt-1 bg-slate-900 border-slate-700 text-slate-100 data-[placeholder]:text-slate-500">
                      <SelectValue placeholder="Selecionar…" />
                    </SelectTrigger>
                    <SelectContent className="bg-slate-900 border-slate-700 text-slate-100">
                      {templates.map((t) => (
                        <SelectItem key={t.id} value={t.id} className="focus:bg-slate-800 focus:text-slate-100">{t.meta_name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex items-start gap-2 text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded p-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div>
                  O piloto é criado em <b>dry-run</b>. Nenhuma mensagem sai daqui — abra <b>Atlas → Piloto</b> e confirme para iniciar disparos reais (cap 50/dia, respeita calendário e guardrails).
                </div>
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button
            onClick={armPilot}
            disabled={!preview || preview.counts.kept === 0 || arming}
            className="gap-2 bg-emerald-600 hover:bg-emerald-500"
          >
            {arming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4" />}
            Armar piloto ({preview?.counts.kept ?? 0} leads)
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
