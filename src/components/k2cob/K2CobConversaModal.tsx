import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, Bot, User, MessageCircle } from "lucide-react";
import { WhatsAppStatusTicks } from "./WhatsAppStatusTicks";

interface Msg {
  id: string;
  direction: string;
  body: string | null;
  created_at: string;
  wa_status: string | null;
  error_detail: string | null;
  imported_from: string | null;
}


interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  phone: string | null;
  clientName?: string | null;
  headerActions?: React.ReactNode;
}

function normalize(p: string) {
  const d = (p ?? "").replace(/\D+/g, "");
  return d.startsWith("55") ? d : "55" + d;
}

function fmt(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function K2CobConversaModal({ open, onOpenChange, phone, clientName, headerActions }: Props) {
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [matchedPhone, setMatchedPhone] = useState<string | null>(null);

  useEffect(() => {
    if (!open || (!phone && !clientName)) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      setMessages([]);
      setMatchedPhone(null);
      const normalized = phone ? normalize(phone) : "";
      let convs: { id: string; phone: string | null }[] = [];

      if (normalized) {
        const { data, error: e1 } = await supabase
          .from("k2cob_conversations")
          .select("id, phone")
          .eq("phone", normalized)
          .order("last_message_at", { ascending: false });
        if (cancelled) return;
        if (e1) {
          setError(e1.message);
          setLoading(false);
          return;
        }
        convs = (data ?? []) as { id: string; phone: string | null }[];
      }

      if (convs.length === 0 && clientName?.trim()) {
        const { data, error: e1 } = await supabase
          .from("k2cob_conversations")
          .select("id, phone")
          .ilike("client_name", clientName.trim())
          .order("last_message_at", { ascending: false });
        if (cancelled) return;
        if (e1) {
          setError(e1.message);
          setLoading(false);
          return;
        }
        convs = (data ?? []) as { id: string; phone: string | null }[];
      }
      if (cancelled) return;
      const ids = (convs ?? []).map((c) => c.id);
      if (ids.length === 0) {
        setMessages([]);
        setLoading(false);
        return;
      }
      setMatchedPhone(convs[0]?.phone ?? null);
      const { data: msgs, error: e2 } = await supabase
        .from("k2cob_messages")
        .select("id, direction, body, created_at, wa_status, error_detail, imported_from")
        .in("conversation_id", ids)
        .order("created_at", { ascending: true })
        .limit(2000);
      if (cancelled) return;
      if (e2) {
        setError(e2.message);
        setLoading(false);
        return;
      }
      setMessages((msgs ?? []) as Msg[]);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, phone, clientName]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl bg-slate-950 border-white/10 text-slate-100">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MessageCircle className="h-4 w-4 text-cyan-400" />
            Conversa K2Cob {clientName ? `· ${clientName}` : ""}
            {(matchedPhone || phone) && (
              <span className="text-xs font-mono text-slate-400 ml-2">{matchedPhone || phone}</span>
            )}
          </DialogTitle>
        </DialogHeader>

        {headerActions && (
          <div className="flex flex-wrap gap-2 -mt-1 pb-1 border-b border-white/5 mb-1">{headerActions}</div>
        )}


        <div className="max-h-[60vh] overflow-y-auto space-y-3 pr-2">
          {loading && (
            <div className="flex items-center justify-center py-12 text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin mr-2" /> Carregando conversa…
            </div>
          )}
          {!loading && error && <div className="text-sm text-red-400 py-4">{error}</div>}
          {!loading && !error && messages.length === 0 && (
            <div className="text-sm text-slate-400 py-8 text-center">
              Nenhuma mensagem encontrada para este telefone.
            </div>
          )}
          {!loading &&
            messages.map((m, idx) => {
              const isUser = m.direction === "in" || m.direction === "inbound" || m.direction === "client";
              const isImported = !!m.imported_from;
              const prev = idx > 0 ? messages[idx - 1] : null;
              const showHistDivider = isImported && !prev?.imported_from;
              const showEndDivider = !isImported && prev?.imported_from;
              return (
                <div key={m.id}>
                  {showHistDivider && (
                    <div className="my-3 flex items-center gap-2 text-[10px] uppercase tracking-wider text-slate-500">
                      <div className="flex-1 border-t border-white/10" />
                      <span>Histórico anterior ({m.imported_from === "retencao_final" ? "Cecília — Retenção Final" : "bot K2Cob"})</span>
                      <div className="flex-1 border-t border-white/10" />
                    </div>
                  )}
                  {showEndDivider && (
                    <div className="my-3 flex items-center gap-2 text-[10px] uppercase tracking-wider text-cyan-400/80">
                      <div className="flex-1 border-t border-cyan-500/30" />
                      <span>Início do atendimento K2Cob</span>
                      <div className="flex-1 border-t border-cyan-500/30" />
                    </div>
                  )}
                  <div className={`flex gap-2 ${isUser ? "justify-start" : "justify-end"}`}>
                    {isUser && (
                      <div className="h-7 w-7 shrink-0 rounded-full bg-slate-800 border border-white/10 flex items-center justify-center">
                        <User className="h-3.5 w-3.5 text-slate-300" />
                      </div>
                    )}
                    <div
                      className={`max-w-[75%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap break-words ${
                        isUser
                          ? "bg-slate-800/80 border border-white/10 text-slate-100"
                          : "bg-cyan-500/15 border border-cyan-500/30 text-slate-50"
                      } ${isImported ? "opacity-70" : ""}`}
                    >
                      <div>{m.body ?? ""}</div>
                      <div className="text-[10px] text-slate-400 mt-1 flex items-center gap-2">
                        <span>{fmt(m.created_at)}</span>
                        {!isUser && !isImported && (
                          <WhatsAppStatusTicks status={m.wa_status} sentAt={m.created_at} failedReason={m.error_detail} />
                        )}
                      </div>
                    </div>
                    {!isUser && (
                      <div className="h-7 w-7 shrink-0 rounded-full bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center">
                        <Bot className="h-3.5 w-3.5 text-cyan-400" />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

        </div>
      </DialogContent>
    </Dialog>
  );
}
