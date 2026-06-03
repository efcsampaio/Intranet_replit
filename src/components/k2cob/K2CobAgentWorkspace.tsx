import { useMemo, useState, useEffect, useRef } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Search,
  Send,
  UserPlus,
  Loader2,
  MessageSquareDashed,
  CheckCheck,
  XCircle,
  ArrowRightLeft,
  User,
  Clock,
  Phone,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useK2CobConversations, useK2CobOnlineAgents } from "@/hooks/useK2Cob";
import { useK2CobMessages } from "@/hooks/useK2CobMessages";
import { cn } from "@/lib/utils";

type Tab = "aguardando" | "meus";

export default function K2CobAgentWorkspace() {
  const { user } = useAuth();
  const { conversations, loading: loadingConv } = useK2CobConversations();
  const agents = useK2CobOnlineAgents();
  const [tab, setTab] = useState<Tab>("aguardando");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const aguardando = useMemo(
    () => conversations.filter((c) => c.status === "aguardando"),
    [conversations],
  );
  const meus = useMemo(
    () =>
      conversations.filter(
        (c) => c.status === "em_atendimento" && c.assigned_to === user?.id,
      ),
    [conversations, user?.id],
  );

  const visible = (tab === "aguardando" ? aguardando : meus).filter((c) => {
    if (!search.trim()) return true;
    const s = search.toLowerCase();
    return (
      (c.client_name || "").toLowerCase().includes(s) ||
      (c.phone || "").toLowerCase().includes(s)
    );
  });

  // Auto-select first
  useEffect(() => {
    if (openId && conversations.some((c) => c.id === openId)) return;
    setOpenId(visible[0]?.id ?? null);
  }, [visible, openId, conversations]);

  const openConv = conversations.find((c) => c.id === openId) ?? null;

  return (
    <div className="grid grid-cols-12 gap-3 h-[calc(100vh-220px)] min-h-[560px]">
      {/* ===== Fila ===== */}
      <Card className="col-span-12 md:col-span-3 flex flex-col overflow-hidden bg-[#0a0f1c] border-white/10 text-slate-100">


        <div className="p-3 border-b border-border/40 space-y-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                tab === "aguardando"
                  ? "Buscar atendimento na fila"
                  : "Buscar nos meus atendimentos"
              }
              className="pl-8 h-8 text-xs"
            />
          </div>
          <div className="flex gap-1">
            <button
              onClick={() => setTab("aguardando")}
              className={cn(
                "flex-1 text-[11px] uppercase tracking-wide font-medium py-1.5 rounded border",
                tab === "aguardando"
                  ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
                  : "bg-transparent text-muted-foreground border-border/40 hover:text-foreground",
              )}
            >
              Aguardando
              <span className="ml-1.5 text-[10px] opacity-80">({aguardando.length})</span>
            </button>
            <button
              onClick={() => setTab("meus")}
              className={cn(
                "flex-1 text-[11px] uppercase tracking-wide font-medium py-1.5 rounded border",
                tab === "meus"
                  ? "bg-cyan-500/15 text-cyan-300 border-cyan-500/40"
                  : "bg-transparent text-muted-foreground border-border/40 hover:text-foreground",
              )}
            >
              Meus
              <span className="ml-1.5 text-[10px] opacity-80">({meus.length})</span>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {loadingConv ? (
            <div className="p-3 space-y-2">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-14 rounded-md bg-muted/30 animate-pulse" />
              ))}
            </div>
          ) : visible.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground">
              {tab === "aguardando"
                ? "Nenhum cliente aguardando"
                : "Você não tem conversas ativas"}
            </div>
          ) : (
            <ul className="divide-y divide-border/30">
              {visible.map((c) => {
                const selected = c.id === openId;
                const ref = (c as any).last_inbound_at || c.last_message_at;
                const minutes = ref
                  ? Math.max(
                      0,
                      Math.floor((Date.now() - new Date(ref).getTime()) / 60000),
                    )
                  : null;
                return (
                  <li key={c.id}>
                    <button
                      onClick={() => setOpenId(c.id)}
                      className={cn(
                        "w-full text-left px-3 py-2.5 hover:bg-muted/30 transition-colors",
                        selected && "bg-cyan-500/10 border-l-2 border-cyan-400",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold uppercase truncate text-foreground">
                          {c.client_name || c.phone}
                        </span>
                        {c.unread_count > 0 && (
                          <span className="shrink-0 text-[10px] bg-emerald-500 text-white rounded-full px-1.5 py-0.5">
                            {c.unread_count}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[10px] text-muted-foreground truncate">
                        Suporte · K2 Network
                      </div>
                      <div className="mt-1 text-[10px] text-amber-300/80">
                        {minutes !== null
                          ? `Na fila há ${minutes} min`
                          : c.last_message_at
                            ? new Date(c.last_message_at).toLocaleString("pt-BR", {
                                day: "2-digit",
                                month: "2-digit",
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : "—"}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Card>

      {/* ===== Chat ===== */}
      <Card className="col-span-12 md:col-span-6 flex flex-col overflow-hidden bg-[#0a0f1c] border-white/10">
        {openConv ? (
          <ChatView conversation={openConv} />
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground p-8 text-center">
            <MessageSquareDashed className="h-12 w-12 mb-3" />
            <p className="text-sm">Selecione um atendimento para visualizar a conversa.</p>
          </div>
        )}
      </Card>

      {/* ===== Painel do cliente ===== */}
      <Card className="col-span-12 md:col-span-3 flex flex-col overflow-hidden bg-[#0a0f1c] border-white/10 text-slate-100">
        {openConv ? (
          <ClientPanel conversation={openConv} agents={agents} />
        ) : (
          <div className="flex-1 flex items-center justify-center text-xs text-muted-foreground p-6 text-center">
            Os dados do cliente aparecerão aqui.
          </div>
        )}
      </Card>
    </div>
  );
}

/* ===================== Chat ===================== */

function ChatView({ conversation }: { conversation: any }) {
  const { user } = useAuth();
  const { messages, loading } = useK2CobMessages(conversation.id);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const isMine = conversation.assigned_to === user?.id;

  useEffect(() => {
    setDraft("");
  }, [conversation.id]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, conversation.id]);

  const handleSend = async () => {
    const body = draft.trim();
    if (!body) return;
    setSending(true);
    const { data, error } = await supabase.functions.invoke("k2cob-send-message", {
      body: { conversation_id: conversation.id, body },
    });
    setSending(false);
    if (error || (data as any)?.error) {
      toast.error(
        (data as any)?.error === "evolution_failed"
          ? "WhatsApp recusou o envio."
          : "Falha ao enviar mensagem.",
      );
      return;
    }
    setDraft("");
  };

  return (
    <>
      <div className="px-4 py-2.5 border-b border-border/40 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="font-semibold text-sm truncate">
            {conversation.client_name || conversation.phone}
          </div>
          <div className="text-[11px] text-muted-foreground truncate">
            {conversation.phone}
          </div>
        </div>
        <Badge
          variant="secondary"
          className={cn(
            "text-[10px]",
            conversation.status === "aguardando"
              ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
              : "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
          )}
        >
          {conversation.status === "aguardando" ? "Aguardando" : "Em atendimento"}
        </Badge>
      </div>

      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto p-4 space-y-2 bg-[#02060f]"
      >
        {loading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 rounded-md bg-muted/30 animate-pulse" />
            ))}
          </div>
        ) : messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-muted-foreground">
            <MessageSquareDashed className="h-10 w-10 mb-2" />
            <p className="text-sm">Sem mensagens ainda.</p>
          </div>
        ) : (
          messages.map((m) => {
            const out = m.direction === "outbound";
            return (
              <div key={m.id} className={`flex ${out ? "justify-end" : "justify-start"}`}>
                <div
                  className={cn(
                    "max-w-[78%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap break-words",
                    out
                      ? "bg-cyan-600/90 text-white"
                      : "bg-slate-800/80 text-slate-100 border border-slate-700/60",
                  )}
                >
                  {m.body || <em className="opacity-70">[mídia]</em>}
                  <div
                    className={cn(
                      "mt-1 flex items-center gap-1 text-[10px]",
                      out ? "text-cyan-100/80" : "text-slate-400",
                    )}
                  >
                    <span>
                      {new Date(m.created_at).toLocaleTimeString("pt-BR", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    {out && m.wa_status && <CheckCheck className="h-3 w-3" />}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="border-t border-border/40 p-3">
        <div className="flex items-end gap-2">
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={
              isMine
                ? "Escreva uma mensagem…"
                : "Clique em Atender para responder este cliente"
            }
            disabled={!isMine || sending}
            maxLength={4000}
            rows={2}
            className="resize-none bg-background/40"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (isMine && draft.trim()) handleSend();
              }
            }}
          />
          <Button
            onClick={handleSend}
            disabled={!isMine || sending || !draft.trim()}
            className="bg-cyan-500 hover:bg-cyan-600 text-white"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
        <p className="text-[10px] text-muted-foreground mt-1.5">
          Enter envia, Shift+Enter quebra linha.
        </p>
      </div>
    </>
  );
}

/* ===================== Painel do cliente ===================== */

function ClientPanel({
  conversation,
  agents,
}: {
  conversation: any;
  agents: { user_id: string; name?: string }[];
}) {
  const { user } = useAuth();
  const isMine = conversation.assigned_to === user?.id;
  const isWaiting =
    conversation.status === "aguardando" || !conversation.assigned_to;
  const [busy, setBusy] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);

  const elapsed = conversation.assigned_at
    ? Math.floor(
        (Date.now() - new Date(conversation.assigned_at).getTime()) / 60000,
      )
    : null;

  const handleClaim = async () => {
    setBusy(true);
    const { data, error } = await supabase.rpc("k2cob_claim" as any, {
      _conversation_id: conversation.id,
    });
    setBusy(false);
    if (error) return toast.error("Falha ao atender.");
    if (!data) return toast.error("Conversa já atribuída a outro agente.");
    toast.success("Atendimento atribuído a você.");
  };

  return (
    <>
      <div className="p-4 border-b border-border/40">
        <div className="flex items-center gap-3">
          <div className="h-14 w-14 rounded-full bg-muted/50 flex items-center justify-center">
            <User className="h-7 w-7 text-muted-foreground" />
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-sm truncate uppercase">
              {conversation.client_name || "Sem nome"}
            </div>
            <div className="text-[11px] text-muted-foreground flex items-center gap-1">
              <Phone className="h-3 w-3" />
              {conversation.phone}
            </div>
          </div>
        </div>
      </div>

      {isWaiting ? (
        <div className="p-4">
          <Button
            onClick={handleClaim}
            disabled={busy}
            className="w-full bg-cyan-500 hover:bg-cyan-600 text-white"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <UserPlus className="h-4 w-4 mr-2" />
            )}
            Atender
          </Button>
        </div>
      ) : (
        <div className="p-4 space-y-2">
          <Button
            onClick={() => setTransferOpen(true)}
            variant="outline"
            disabled={!isMine || busy}
            className="w-full"
          >
            <ArrowRightLeft className="h-4 w-4 mr-2" />
            Transferir
          </Button>
          <Button
            onClick={() => setCloseOpen(true)}
            disabled={!isMine || busy}
            className="w-full bg-rose-500 hover:bg-rose-600 text-white"
          >
            <XCircle className="h-4 w-4 mr-2" />
            Encerrar
          </Button>
        </div>
      )}

      <div className="px-4 pb-4 text-xs text-muted-foreground space-y-1.5 border-t border-border/40 pt-3 mt-1">
        <div className="flex items-center gap-2">
          <Clock className="h-3.5 w-3.5" />
          <span>
            {conversation.assigned_at
              ? `Em atendimento há ${elapsed} min`
              : "Aguardando atendimento"}
          </span>
        </div>
        {conversation.ixc_contract_id && (
          <div>Contrato IXC: {conversation.ixc_contract_id}</div>
        )}
        {conversation.ixc_client_id && (
          <div>Cliente IXC: {conversation.ixc_client_id}</div>
        )}
      </div>

      <StepK2Cob conversation={conversation} />

      <CloseDialog

        open={closeOpen}
        onOpenChange={setCloseOpen}
        conversationId={conversation.id}
      />
      <TransferDialog
        open={transferOpen}
        onOpenChange={setTransferOpen}
        conversationId={conversation.id}
        agents={agents.filter((a) => a.user_id !== user?.id)}
      />
    </>
  );
}

/* ===================== Modais ===================== */

function CloseDialog({
  open,
  onOpenChange,
  conversationId,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  conversationId: string;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    const { error } = await supabase.rpc("k2cob_close" as any, {
      _conversation_id: conversationId,
      _note: note.trim() || null,
    });
    setBusy(false);
    if (error) return toast.error("Falha ao encerrar atendimento.");
    toast.success("Atendimento encerrado.");
    setNote("");
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-slate-950 border-white/10 text-slate-100">
        <DialogHeader>
          <DialogTitle>Encerrar atendimento</DialogTitle>
          <DialogDescription>
            Adicione uma observação opcional sobre como o atendimento terminou.
          </DialogDescription>
        </DialogHeader>
        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Ex.: cliente confirmou pagamento via PIX."
          rows={4}
          maxLength={500}
        />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancelar
          </Button>
          <Button
            onClick={submit}
            disabled={busy}
            className="bg-rose-500 hover:bg-rose-600 text-white"
          >
            {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Encerrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TransferDialog({
  open,
  onOpenChange,
  conversationId,
  agents,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  conversationId: string;
  agents: { user_id: string; name?: string }[];
}) {
  const [mode, setMode] = useState<"fila" | "agente">("fila");
  const [agentId, setAgentId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      setMode("fila");
      setAgentId(null);
    }
  }, [open]);

  const submit = async () => {
    if (mode === "agente" && !agentId) {
      toast.error("Selecione um agente.");
      return;
    }
    setBusy(true);
    const { error } = await supabase.rpc("k2cob_transfer" as any, {
      _conversation_id: conversationId,
      _to_user_id: mode === "agente" ? agentId : null,
    });
    setBusy(false);
    if (error) return toast.error("Falha ao transferir.");
    toast.success(
      mode === "agente" ? "Transferido para o agente." : "Devolvido à fila.",
    );
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-slate-950 border-white/10 text-slate-100">
        <DialogHeader>
          <DialogTitle>Transferir atendimento</DialogTitle>
          <DialogDescription>
            Devolva a conversa à fila ou escolha um agente online para receber.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex gap-2">
            <button
              onClick={() => setMode("fila")}
              className={cn(
                "flex-1 text-sm py-2 rounded border",
                mode === "fila"
                  ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
                  : "border-border/40 text-muted-foreground hover:text-foreground",
              )}
            >
              Devolver à fila
            </button>
            <button
              onClick={() => setMode("agente")}
              className={cn(
                "flex-1 text-sm py-2 rounded border",
                mode === "agente"
                  ? "bg-cyan-500/15 text-cyan-300 border-cyan-500/40"
                  : "border-border/40 text-muted-foreground hover:text-foreground",
              )}
            >
              Transferir para agente
            </button>
          </div>

          {mode === "agente" && (
            <div className="space-y-1.5">
              <label className="text-xs text-muted-foreground">
                Agente online ({agents.length} disponíveis)
              </label>
              <Select value={agentId ?? ""} onValueChange={setAgentId}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione um agente…" />
                </SelectTrigger>
                <SelectContent>
                  {agents.length === 0 ? (
                    <div className="px-3 py-2 text-xs text-muted-foreground">
                      Nenhum outro agente online.
                    </div>
                  ) : (
                    agents.map((a) => (
                      <SelectItem key={a.user_id} value={a.user_id}>
                        {a.name || a.user_id.slice(0, 8)}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Confirmar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
