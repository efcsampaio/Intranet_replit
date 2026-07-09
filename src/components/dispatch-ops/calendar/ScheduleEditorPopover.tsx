import { useState } from "react";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Trash2 } from "lucide-react";
import { CALENDAR_CAMPAIGNS, type CalendarCampaignKey } from "./campaigns";
import { useUpsertSchedule, useDeleteSchedule, type ScheduleRow } from "@/hooks/useDispatchCalendar";
import { toast } from "@/hooks/use-toast";

interface Props {
  date: string;
  existing?: ScheduleRow;
  trigger: React.ReactNode;
  canEdit: boolean;
}

export function ScheduleEditorPopover({ date, existing, trigger, canEdit }: Props) {
  const [open, setOpen] = useState(false);
  const [campaign, setCampaign] = useState<CalendarCampaignKey>((existing?.campaign_key as any) ?? "renov_ia");
  const [cap, setCap] = useState<number>(existing?.cap ?? 0);
  const [status, setStatus] = useState<ScheduleRow["status"]>(existing?.status ?? "planned");
  const [wStart, setWStart] = useState(existing?.window_start ?? "08:00");
  const [wEnd, setWEnd] = useState(existing?.window_end ?? "18:00");
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const upsert = useUpsertSchedule();
  const del = useDeleteSchedule();

  async function save() {
    try {
      await upsert.mutateAsync({
        id: existing?.id, campaign_key: campaign, scheduled_date: date,
        cap, status, window_start: wStart, window_end: wEnd, notes,
      } as any);
      toast({ title: "Agenda salva" });
      setOpen(false);
    } catch (e: any) {
      toast({ title: "Erro ao salvar", description: e.message, variant: "destructive" });
    }
  }
  async function remove() {
    if (!existing) return;
    if (!confirm("Remover este agendamento?")) return;
    try {
      await del.mutateAsync(existing.id);
      toast({ title: "Agenda removida" });
      setOpen(false);
    } catch (e: any) {
      toast({ title: "Erro ao remover", description: e.message, variant: "destructive" });
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent className="w-80 bg-slate-900 border-white/10 text-white" onClick={(e) => e.stopPropagation()}>
        <div className="space-y-2 text-xs">
          <div className="font-semibold text-white/90">
            {existing ? "Editar agendamento" : "Novo agendamento"} — {date}
          </div>

          <label className="block">
            <span className="text-white/60">Campanha</span>
            <select disabled={!!existing || !canEdit} value={campaign} onChange={(e) => setCampaign(e.target.value as any)}
              className="mt-1 w-full rounded-md bg-white/5 border border-white/10 px-2 py-1 disabled:opacity-60">
              {CALENDAR_CAMPAIGNS.filter((c) => !c.hidden).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
          </label>

          <label className="block">
            <span className="text-white/60">Teto de disparos (cap)</span>
            <input disabled={!canEdit} type="number" min={0} value={cap} onChange={(e) => setCap(Number(e.target.value))}
              className="mt-1 w-full rounded-md bg-white/5 border border-white/10 px-2 py-1" />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-white/60">Início</span>
              <input disabled={!canEdit} type="time" value={wStart} onChange={(e) => setWStart(e.target.value)}
                className="mt-1 w-full rounded-md bg-white/5 border border-white/10 px-2 py-1" />
            </label>
            <label className="block">
              <span className="text-white/60">Fim</span>
              <input disabled={!canEdit} type="time" value={wEnd} onChange={(e) => setWEnd(e.target.value)}
                className="mt-1 w-full rounded-md bg-white/5 border border-white/10 px-2 py-1" />
            </label>
          </div>

          <label className="block">
            <span className="text-white/60">Status</span>
            <select disabled={!canEdit} value={status} onChange={(e) => setStatus(e.target.value as any)}
              className="mt-1 w-full rounded-md bg-white/5 border border-white/10 px-2 py-1">
              <option value="planned">Planejado</option>
              <option value="running">Em execução</option>
              <option value="paused">Pausado</option>
              <option value="done">Concluído</option>
              <option value="skipped">Pulado</option>
            </select>
          </label>

          <label className="block">
            <span className="text-white/60">Notas</span>
            <textarea disabled={!canEdit} value={notes ?? ""} onChange={(e) => setNotes(e.target.value)}
              rows={2} className="mt-1 w-full rounded-md bg-white/5 border border-white/10 px-2 py-1" />
          </label>

          <div className="flex items-center justify-between pt-1">
            {existing && canEdit ? (
              <Button variant="ghost" size="sm" onClick={remove} className="text-rose-300 hover:text-rose-200">
                <Trash2 className="h-3 w-3 mr-1" /> Remover
              </Button>
            ) : <span />}
            <Button size="sm" onClick={save} disabled={!canEdit || upsert.isPending}>Salvar</Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
