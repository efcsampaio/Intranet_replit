import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Loader2, Bot, User, MessageCircle, UserCheck, ArrowRightLeft } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";

interface Msg {
  id: string;
  role: string;
  content: string;
  created_at: string;
  status: string | null;
}

interface Attendant {
  user_id: string;
  name: string | null;
  role: string;
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  phone: string | null;
  clientName?: string;
  /** Quando fornecido, habilita controles de assumir/transferir (Retenção Final). */
  retencaoId?: string | null;
  /** Callback após handoff bem-sucedido (ex.: recarregar lista). */
  onHandoff?: () => void;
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

export default function ConversaModal({ open, onOpenChange, phone, clientName }: Props) {
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !phone) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      setMessages([]);
      const normalized = normalize(phone);
      const rawDigits = (phone ?? "").replace(/\D+/g, "");

      // 1) Mensagem enviada pelo módulo de instalações (não vai para whatsapp_messages)
      const { data: installs } = await supabase
        .from("installation_contacts")
        .select("whatsapp_message, whatsapp_sent_at")
        .or(`phone.eq.${rawDigits},phone.eq.${normalized}`)
        .not("whatsapp_message", "is", null)
        .order("whatsapp_sent_at", { ascending: true });

      const installMsgs: Msg[] = (installs ?? [])
        .filter((r) => r.whatsapp_message && r.whatsapp_sent_at)
        .map((r, idx) => ({
          id: `inst-${idx}`,
          role: "assistant",
          content: r.whatsapp_message as string,
          created_at: r.whatsapp_sent_at as string,
          status: "enviado",
        }));

      // 2) Conversas do bot/CRM (inclui respostas do cliente)
      const { data: convs, error: e1 } = await supabase
        .from("whatsapp_conversations")
        .select("id")
        .eq("phone", normalized)
        .order("last_message_at", { ascending: false });
      if (cancelled) return;
      if (e1) {
        setError(e1.message);
        setLoading(false);
        return;
      }
      const ids = (convs ?? []).map((c) => c.id);
      let convMsgs: Msg[] = [];
      if (ids.length > 0) {
        const { data: msgs, error: e2 } = await supabase
          .from("whatsapp_messages")
          .select("id, role, content, created_at, status")
          .in("conversation_id", ids)
          .order("created_at", { ascending: true })
          .limit(2000);
        if (cancelled) return;
        if (e2) {
          setError(e2.message);
          setLoading(false);
          return;
        }
        convMsgs = (msgs ?? []) as Msg[];
      }

      const all = [...installMsgs, ...convMsgs].sort(
        (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
      );
      setMessages(all);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, phone]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl bg-slate-950 border-white/10 text-slate-100">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MessageCircle className="h-4 w-4 text-k2-cyan" />
            Conversa {clientName ? `· ${clientName}` : ""}
            {phone && <span className="text-xs font-mono text-slate-400 ml-2">{phone}</span>}
          </DialogTitle>
        </DialogHeader>

        <div className="max-h-[60vh] overflow-y-auto space-y-3 pr-2">
          {loading && (
            <div className="flex items-center justify-center py-12 text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin mr-2" /> Carregando conversa…
            </div>
          )}
          {!loading && error && (
            <div className="text-sm text-red-400 py-4">{error}</div>
          )}
          {!loading && !error && messages.length === 0 && (
            <div className="text-sm text-slate-400 py-8 text-center">
              Nenhuma mensagem encontrada para este telefone.
            </div>
          )}
          {!loading &&
            messages.map((m) => {
              const isUser = m.role === "user" || m.role === "client";
              return (
                <div
                  key={m.id}
                  className={`flex gap-2 ${isUser ? "justify-start" : "justify-end"}`}
                >
                  {isUser && (
                    <div className="h-7 w-7 shrink-0 rounded-full bg-slate-800 border border-white/10 flex items-center justify-center">
                      <User className="h-3.5 w-3.5 text-slate-300" />
                    </div>
                  )}
                  <div
                    className={`max-w-[75%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap break-words ${
                      isUser
                        ? "bg-slate-800/80 border border-white/10 text-slate-100"
                        : "bg-k2-cyan/15 border border-k2-cyan/30 text-slate-50"
                    }`}
                  >
                    <div>{m.content}</div>
                    <div className="text-[10px] text-slate-400 mt-1 flex gap-2">
                      <span>{fmt(m.created_at)}</span>
                      {m.status && <span>· {m.status}</span>}
                    </div>
                  </div>
                  {!isUser && (
                    <div className="h-7 w-7 shrink-0 rounded-full bg-k2-cyan/20 border border-k2-cyan/30 flex items-center justify-center">
                      <Bot className="h-3.5 w-3.5 text-k2-cyan" />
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
