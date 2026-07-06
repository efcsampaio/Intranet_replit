import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, ShieldAlert } from "lucide-react";

export const PILOT_CONFIRM_PHRASE = "Confirmo que desejo iniciar envio real via API oficial da Meta.";

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onConfirm: (phrase: string) => Promise<void> | void;
  campaignName: string;
  leadsCount: number;
}

export function PilotConfirmDialog({ open, onOpenChange, onConfirm, campaignName, leadsCount }: Props) {
  const [phrase, setPhrase] = useState("");
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const valid = phrase.trim() === PILOT_CONFIRM_PHRASE && accept;

  const submit = async () => {
    if (!valid) return;
    setBusy(true);
    try { await onConfirm(phrase.trim()); onOpenChange(false); setPhrase(""); setAccept(false); }
    finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) { setPhrase(""); setAccept(false); } }}>
      <DialogContent className="max-w-lg bg-slate-950 border border-red-500/30 text-slate-100">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-red-300">
            <ShieldAlert className="h-4 w-4" /> Confirmar envio real
          </DialogTitle>
          <DialogDescription className="text-slate-400 text-xs">
            Esta ação inicia o envio real de WhatsApp via API oficial da Meta para <strong>{leadsCount}</strong> leads da campanha <strong>{campaignName}</strong>. Não pode ser desfeita.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-sm">
          <div>
            <label className="text-xs text-slate-400">Digite a frase abaixo exatamente:</label>
            <div className="mt-1 text-[11px] italic text-amber-300 bg-slate-900/70 border border-white/10 rounded px-2 py-1.5">
              {PILOT_CONFIRM_PHRASE}
            </div>
            <Input
              value={phrase}
              onChange={(e) => setPhrase(e.target.value)}
              placeholder="Confirmo que desejo..."
              className="bg-slate-900 border-white/10 mt-2"
            />
          </div>
          <label className="flex items-start gap-2 text-xs text-slate-300">
            <Checkbox checked={accept} onCheckedChange={(v) => setAccept(!!v)} />
            <span>Estou ciente de que este disparo consome saldo da conta WABA, está sujeito às políticas da Meta e será registrado como decisão minha na memória do Atlas.</span>
          </label>
        </div>

        <DialogFooter>
          <Button variant="outline" className="border-white/10 text-slate-300" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={submit} disabled={!valid || busy} className="bg-red-500 hover:bg-red-400 text-white">
            {busy && <Loader2 className="h-3 w-3 mr-2 animate-spin" />}
            Confirmar e iniciar envio real
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
