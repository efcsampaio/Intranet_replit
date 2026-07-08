import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Settings2 } from "lucide-react";
import { useRescheduleRules, useUpdateRule } from "@/hooks/useDispatchCalendar";
import { CAMPAIGN_BY_KEY, type CalendarCampaignKey } from "./campaigns";
import { toast } from "@/hooks/use-toast";
import { useState } from "react";

const TRIGGER_LABEL: Record<string, string> = {
  sem_interacao: "Cliente não interagiu",
  interagiu_sem_conversao: "Interagiu mas não converteu",
  falha_temp: "Falha temporária no envio",
};

export function RescheduleRulesDrawer({ canEdit }: { canEdit: boolean }) {
  const { data: rules } = useRescheduleRules();
  const update = useUpdateRule();
  const [dirty, setDirty] = useState<Record<string, any>>({});

  async function save(id: string) {
    const patch = dirty[id];
    if (!patch) return;
    try {
      await update.mutateAsync({ id, ...patch });
      setDirty((d) => { const n = { ...d }; delete n[id]; return n; });
      toast({ title: "Regra atualizada" });
    } catch (e: any) {
      toast({ title: "Erro", description: e.message, variant: "destructive" });
    }
  }

  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button size="sm" variant="outline" className="border-white/10 bg-white/5 text-white/80">
          <Settings2 className="h-3 w-3 mr-1" /> Regras de reagendamento
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="bg-slate-900 border-white/10 text-white w-full sm:max-w-lg overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="text-white">Regras de reagendamento</SheetTitle>
        </SheetHeader>
        <div className="mt-4 space-y-3 text-xs">
          <p className="text-white/50 text-[11px]">
            Quando um lead termina o dia sem sucesso, o motor aplica estas regras para colocá-lo no calendário do dia seguinte.
            (Motor rodará na Etapa 2.)
          </p>
          {(rules ?? []).map((r) => {
            const def = CAMPAIGN_BY_KEY[r.campaign_key as CalendarCampaignKey];
            const local = { ...r, ...(dirty[r.id] ?? {}) };
            const patch = (p: any) => setDirty((d) => ({ ...d, [r.id]: { ...(d[r.id] ?? {}), ...p } }));
            return (
              <div key={r.id} className="rounded-xl border border-white/10 bg-white/5 p-3">
                <div className="flex items-center gap-2 mb-2">
                  <span className="h-2 w-2 rounded-full" style={{ background: def?.color ?? "#888" }} />
                  <div className="font-semibold">{def?.label ?? r.campaign_key}</div>
                  <span className="text-[10px] text-white/40">· {TRIGGER_LABEL[r.trigger]}</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <label>
                    <span className="text-white/60">Offset (dias)</span>
                    <input type="number" min={0} value={local.offset_days} disabled={!canEdit}
                      onChange={(e) => patch({ offset_days: Number(e.target.value) })}
                      className="mt-1 w-full rounded-md bg-white/5 border border-white/10 px-2 py-1" />
                  </label>
                  <label>
                    <span className="text-white/60">Max retries</span>
                    <input type="number" min={0} value={local.max_retries} disabled={!canEdit}
                      onChange={(e) => patch({ max_retries: Number(e.target.value) })}
                      className="mt-1 w-full rounded-md bg-white/5 border border-white/10 px-2 py-1" />
                  </label>
                  <label>
                    <span className="text-white/60">Ativa?</span>
                    <select value={local.active ? "1" : "0"} disabled={!canEdit}
                      onChange={(e) => patch({ active: e.target.value === "1" })}
                      className="mt-1 w-full rounded-md bg-white/5 border border-white/10 px-2 py-1">
                      <option value="1">Sim</option>
                      <option value="0">Não</option>
                    </select>
                  </label>
                </div>
                <label className="block mt-2">
                  <span className="text-white/60">Mailling alvo</span>
                  <input value={local.target_mailling ?? ""} disabled={!canEdit}
                    onChange={(e) => patch({ target_mailling: e.target.value })}
                    className="mt-1 w-full rounded-md bg-white/5 border border-white/10 px-2 py-1" />
                </label>
                {dirty[r.id] && canEdit && (
                  <div className="mt-2 flex justify-end">
                    <Button size="sm" onClick={() => save(r.id)} disabled={update.isPending}>Salvar</Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </SheetContent>
    </Sheet>
  );
}
