import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2 } from "lucide-react";
import type { InstallationContact } from "@/hooks/useAgendaInstalacoes";
import { renderTemplatePreview } from "@/lib/whatsappTemplatePreview";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  row: InstallationContact | null;
}

interface LogItem {
  id: string;
  direction: "sent" | "received";
  content: string;
  created_at: string;
}

function fmt(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function normalize(p: string) {
  const d = (p ?? "").replace(/\D+/g, "");
  return d.startsWith("55") ? d : "55" + d;
}

export default function InstalacaoDetalheModal({ open, onOpenChange, row }: Props) {
  const [loading, setLoading] = useState(false);
  const [logs, setLogs] = useState<LogItem[]>([]);

  useEffect(() => {
    if (!open || !row) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLogs([]);

      const items: LogItem[] = [];

      // 1) Mensagens enviadas pelo módulo de instalações para esta OS
      const { data: insts } = await supabase
        .from("installation_contacts")
        .select("id, whatsapp_message, whatsapp_sent_at")
        .eq("os_id", row.os_id)
        .not("whatsapp_message", "is", null);

      // Marco temporal: primeiro envio (boas-vindas) desta OS
      const sentDates = (insts ?? [])
        .map((r) => r.whatsapp_sent_at)
        .filter(Boolean) as string[];
      const sinceIso =
        sentDates.length > 0
          ? sentDates.sort()[0]
          : null;

      (insts ?? []).forEach((r, idx) => {
        if (r.whatsapp_message && r.whatsapp_sent_at) {
          items.push({
            id: `inst-${r.id}-${idx}`,
            direction: "sent",
            content: renderTemplatePreview(r.whatsapp_message as string),
            created_at: r.whatsapp_sent_at as string,
          });
        }
      });

      // 2) Conversas (recebidas/enviadas) pelo telefone — somente depois do envio das boas-vindas
      if (sinceIso) {
        const normalized = normalize(row.phone);
        const { data: convs } = await supabase
          .from("whatsapp_conversations")
          .select("id")
          .eq("phone", normalized)
          .order("last_message_at", { ascending: false })
          .limit(5);
        const ids = (convs ?? []).map((c) => c.id);
        if (ids.length > 0) {
          const { data: msgs } = await supabase
            .from("whatsapp_messages")
            .select("id, role, content, created_at")
            .in("conversation_id", ids)
            .gte("created_at", sinceIso)
            .order("created_at", { ascending: true })
            .limit(200);
          (msgs ?? []).forEach((m: any) => {
            const isUser = m.role === "user" || m.role === "client";
            items.push({
              id: `conv-${m.id}`,
              direction: isUser ? "received" : "sent",
              content: m.content,
              created_at: m.created_at,
            });
          });
        }
      }

      items.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
      if (!cancelled) {
        setLogs(items);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, row]);

  if (!row) return null;

  const dataFmt =
    row.scheduled_at && row.scheduled_at.length >= 10
      ? row.scheduled_at.slice(0, 10).split("-").reverse().join("/")
      : "—";
  const periodo = (row as any).periodo as string | null;

  const Field = ({ label, value }: { label: string; value: React.ReactNode }) => (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-slate-500">{label}</div>
      <div className="text-sm text-slate-100 mt-0.5">{value || "—"}</div>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[600px] bg-slate-950 border-white/10 text-slate-100 backdrop-blur">
        <DialogHeader>
          <DialogTitle>Detalhes da instalação</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
          <section className="grid grid-cols-2 gap-3 rounded-lg border border-white/10 bg-white/[0.03] p-3">
            <Field label="OS" value={row.os_id} />
            <Field label="Cliente" value={row.client_name} />
            <Field label="Telefone" value={row.phone} />
            <Field label="Cidade" value={row.city} />
            <Field label="Técnico" value={row.tecnico_name} />
            <Field label="Data" value={dataFmt} />
            <Field label="Período" value={periodo} />
            <Field label="Status" value={row.status_contato} />
          </section>

          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
              Conversa no WhatsApp
            </h3>
            {loading ? (
              <div className="flex items-center justify-center py-6 text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin mr-2" /> Carregando…
              </div>
            ) : logs.length === 0 ? (
              <div className="text-sm text-slate-500 py-6 text-center border border-dashed border-white/10 rounded-lg">
                Nenhuma conversa registrada para este telefone.
              </div>
            ) : (
              <div className="rounded-lg border border-white/10 bg-[#0b141a] p-3 space-y-2 max-h-[420px] overflow-y-auto">
                {logs.map((l) => {
                  const sent = l.direction === "sent";
                  return (
                    <div
                      key={l.id}
                      className={`flex ${sent ? "justify-end" : "justify-start"}`}
                    >
                      <div
                        className={`max-w-[78%] rounded-2xl px-3 py-2 text-sm shadow-sm ${
                          sent
                            ? "bg-[#005c4b] text-white rounded-br-sm"
                            : "bg-[#202c33] text-slate-100 rounded-bl-sm"
                        }`}
                      >
                        <div className="whitespace-pre-wrap break-words">{l.content}</div>
                        <div className="text-[10px] mt-1 opacity-60 text-right">
                          {fmt(l.created_at)}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
