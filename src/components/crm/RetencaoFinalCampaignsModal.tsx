import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { Archive, History, Eye } from "lucide-react";
import { closeRetencaoCampaign, listRetencaoCampaigns, RetencaoCampaign } from "@/hooks/useRetencaoFinal";

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onSelectCampaign?: (campaignId: string | "active") => void;
  onClosed?: () => void;
  activeCampaign: RetencaoCampaign | null;
  mode: "close" | "history";
}

export function RetencaoFinalCampaignsModal({ open, onOpenChange, onSelectCampaign, onClosed, activeCampaign, mode }: Props) {
  const [campaigns, setCampaigns] = useState<RetencaoCampaign[]>([]);
  const [loading, setLoading] = useState(false);

  // close form
  const [newName, setNewName] = useState("");
  const [closeNotes, setCloseNotes] = useState("");
  const [newNotes, setNewNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (mode === "history") {
      setLoading(true);
      listRetencaoCampaigns()
        .then(setCampaigns)
        .catch((e) => toast.error(e?.message ?? "Falha ao carregar campanhas"))
        .finally(() => setLoading(false));
    } else {
      setNewName(`Campanha ${new Date().toLocaleDateString("pt-BR")}`);
      setCloseNotes("");
      setNewNotes("");
    }
  }, [open, mode]);

  async function handleClose() {
    if (!newName.trim()) {
      toast.error("Informe o nome da nova campanha");
      return;
    }
    setSubmitting(true);
    try {
      await closeRetencaoCampaign({ newName: newName.trim(), newNotes: newNotes.trim() || undefined, closeNotes: closeNotes.trim() || undefined });
      toast.success("Campanha encerrada. Nova campanha aberta — pronto para importar mailing.");
      onClosed?.();
      onOpenChange(false);
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao encerrar campanha");
    } finally {
      setSubmitting(false);
    }
  }

  if (mode === "close") {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="bg-slate-950 border-white/10">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-100">
              <Archive className="h-5 w-5 text-amber-400" />
              Encerrar campanha ativa
            </DialogTitle>
            <DialogDescription className="text-slate-400">
              Os clientes e conversas atuais serão arquivados (mantidos para consulta) e uma nova
              campanha será aberta para receber o próximo mailing.
              {activeCampaign && (
                <span className="block mt-2 text-slate-300">
                  Campanha atual: <strong>{activeCampaign.nome}</strong>
                </span>
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-slate-300">Observações do encerramento (opcional)</Label>
              <Textarea value={closeNotes} onChange={(e) => setCloseNotes(e.target.value)}
                placeholder="Ex.: rodada de inadimplentes de novembro, 38 recuperados…"
                className="bg-slate-900 border-white/10 text-slate-100 placeholder:text-slate-500" />
            </div>
            <div className="space-y-1">
              <Label className="text-slate-300">Nome da nova campanha *</Label>
              <Input value={newName} onChange={(e) => setNewName(e.target.value)}
                className="bg-slate-900 border-white/10 text-slate-100 placeholder:text-slate-500" />
            </div>
            <div className="space-y-1">
              <Label className="text-slate-300">Notas da nova campanha (opcional)</Label>
              <Textarea value={newNotes} onChange={(e) => setNewNotes(e.target.value)}
                className="bg-slate-900 border-white/10 text-slate-100 placeholder:text-slate-500" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>Cancelar</Button>
            <Button onClick={handleClose} disabled={submitting}
              className="bg-amber-500/20 border border-amber-500/40 text-amber-200 hover:bg-amber-500/30">
              {submitting ? "Encerrando…" : "Encerrar e abrir nova"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-slate-950 border-white/10 max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-slate-100">
            <History className="h-5 w-5 text-k2-cyan" />
            Histórico de campanhas
          </DialogTitle>
          <DialogDescription className="text-slate-400">
            Cada campanha é uma rodada de mailing. Clique em "Ver" para filtrar a tabela pelos clientes daquela campanha.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto space-y-2">
          {loading ? (
            <div className="text-center text-slate-500 py-8">Carregando…</div>
          ) : campaigns.length === 0 ? (
            <div className="text-center text-slate-500 py-8">Nenhuma campanha registrada.</div>
          ) : campaigns.map((c) => {
            const isActive = !c.encerrada_em;
            const s = c.stats ?? {};
            return (
              <div key={c.id} className="rounded-lg border border-white/10 bg-slate-900/60 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-medium text-slate-100 flex items-center gap-2">
                      {c.nome}
                      {isActive && <Badge className="bg-emerald-500/20 text-emerald-300 border-emerald-500/40">Ativa</Badge>}
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      Aberta {new Date(c.aberta_em).toLocaleString("pt-BR")}
                      {c.encerrada_em && <> · Encerrada {new Date(c.encerrada_em).toLocaleString("pt-BR")}</>}
                    </div>
                    {c.observacoes && (
                      <p className="text-xs text-slate-400 mt-1 whitespace-pre-wrap">{c.observacoes}</p>
                    )}
                  </div>
                  <Button size="sm" variant="ghost"
                    onClick={() => { onSelectCampaign?.(isActive ? "active" : c.id); onOpenChange(false); }}
                    className="text-k2-cyan hover:bg-k2-cyan/10">
                    <Eye className="h-4 w-4 mr-1" /> Ver
                  </Button>
                </div>
                {!isActive && (
                  <div className="flex flex-wrap gap-2 mt-3 text-xs">
                    <Badge variant="outline" className="border-white/10 text-slate-300">Total {Number(s.total ?? 0)}</Badge>
                    <Badge variant="outline" className="border-emerald-500/30 text-emerald-300">Recuperados {Number(s.recuperado ?? 0)}</Badge>
                    <Badge variant="outline" className="border-red-500/30 text-red-300">Perdidos {Number(s.perdido ?? 0)}</Badge>
                    <Badge variant="outline" className="border-indigo-500/30 text-indigo-300">Encaminhados {Number(s.encaminhado ?? 0)}</Badge>
                    <Badge variant="outline" className="border-amber-500/30 text-amber-300">Responderam {Number(s.responded ?? 0)}</Badge>
                    <Badge variant="outline" className="border-cyan-500/30 text-cyan-300">Enviados {Number(s.sent ?? 0)}</Badge>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
