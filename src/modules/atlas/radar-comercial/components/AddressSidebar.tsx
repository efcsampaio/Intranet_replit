// Painel lateral com detalhes do endereço selecionado.
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import type { AddressDetail } from "@/modules/atlas/providers/types";
import { Eye, MessageCircle, Megaphone, Users } from "lucide-react";

interface Props {
  addr: AddressDetail | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}

export function AddressSidebar({ addr, open, onOpenChange }: Props) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-[380px] sm:max-w-[380px] bg-slate-950/95 border-l border-white/10 text-slate-100 overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="text-slate-100">
            {addr?.logradouro || "Endereço"}{addr?.numero ? `, ${addr.numero}` : ""}
          </SheetTitle>
        </SheetHeader>

        {!addr && <div className="text-sm text-slate-400 pt-6">Clique em um ponto do mapa para ver os detalhes.</div>}

        {addr && (
          <div className="space-y-4 pt-4">
            <div className="flex flex-wrap gap-2">
              <Badge className={addr.cobertura ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30" : "bg-slate-500/15 text-slate-300 border border-slate-500/30"}>
                Cobertura: {addr.cobertura ? "SIM" : "NÃO"}
              </Badge>
              {addr.cliente_k2 && <Badge className="bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">Cliente K2</Badge>}
              {addr.cliente_antigo && <Badge className="bg-amber-500/15 text-amber-300 border border-amber-500/30">Ex-cliente</Badge>}
            </div>

            <div className="grid grid-cols-2 gap-3 text-sm">
              <Info label="NAP" value={addr.nap_prefixo ?? "—"} />
              <Info label="Distância NAP" value={addr.nap_distancia_m ? `${addr.nap_distancia_m} m` : "—"} />
              <Info label="Portas livres" value={addr.portas_livres != null ? String(addr.portas_livres) : "—"} />
              <Info label="Lead score" value={addr.lead_score != null ? String(addr.lead_score) : "—"} highlight={addr.lead_score != null && addr.lead_score >= 70} />
              <Info label="Cidade" value={addr.cidade ?? "—"} />
              <Info label="Bairro" value={addr.bairro ?? "—"} />
              <Info label="Última campanha" value={addr.ultima_campanha ?? "Nunca"} />
            </div>

            {addr.moradores && addr.moradores.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-white/5">
                <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-slate-400">
                  <Users className="h-3 w-3" /> Moradores conhecidos
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {addr.moradores.map((m) => (
                    <Badge key={m} variant="outline" className="border-white/10 text-slate-300">{m}</Badge>
                  ))}
                </div>
              </div>
            )}

            {addr.cliente_k2 && (
              <div className="rounded-lg bg-amber-500/5 border border-amber-500/20 p-3 text-xs text-amber-200/90">
                Este endereço já é <b>Cliente K2</b>. Prospectar apenas se estratégico
                — evitar disparos para familiares de clientes ativos.
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 pt-2">
              <ActionBtn icon={Eye} label="Visualizar" onClick={() => toast({ title: "Em breve" })} />
              <ActionBtn icon={MessageCircle} label="WhatsApp" onClick={() => toast({ title: "Envio via WhatsApp em desenvolvimento" })} />
              <ActionBtn icon={Megaphone} label="Campanha" onClick={() => toast({ title: "Adicionar à campanha em desenvolvimento" })} />
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Info({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-slate-400">{label}</div>
      <div className={`text-sm ${highlight ? "text-emerald-300 font-semibold" : "text-slate-100"}`}>{value}</div>
    </div>
  );
}

function ActionBtn({ icon: Icon, label, onClick }: { icon: any; label: string; onClick: () => void }) {
  return (
    <Button variant="outline" onClick={onClick}
      className="flex flex-col h-auto py-2 gap-1 border-white/10 hover:bg-cyan-500/10 hover:border-cyan-500/40 hover:text-cyan-300">
      <Icon className="h-4 w-4" />
      <span className="text-[10px]">{label}</span>
    </Button>
  );
}
