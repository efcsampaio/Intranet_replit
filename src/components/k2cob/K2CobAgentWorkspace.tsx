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
  History,
  CheckCircle2,
  Undo2,
  LifeBuoy,
  Paperclip,
  ArrowLeft,
  Info,
  Mic,
  X,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useK2CobConversations, useK2CobOnlineAgents } from "@/hooks/useK2Cob";
import { useK2CobMessages } from "@/hooks/useK2CobMessages";
import { cn } from "@/lib/utils";
import { WhatsAppStatusTicks } from "./WhatsAppStatusTicks";
import { K2CobMessageMedia } from "./K2CobMessageMedia";
import RecordingWaveform from "./RecordingWaveform";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { BrowserMp3Recorder } from "@/lib/audio/mp3Recorder";
import { ChatDayDivider } from "@/components/chat/ChatDayDivider";


type Tab = "aguardando" | "meus";

export default function K2CobAgentWorkspace() {
  const { user } = useAuth();
  const { conversations, loading: loadingConv } = useK2CobConversations();
  const agents = useK2CobOnlineAgents();
  const [tab, setTab] = useState<Tab>("aguardando");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [mobilePane, setMobilePane] = useState<"list" | "chat">("list");
  const [clientSheetOpen, setClientSheetOpen] = useState(false);

  const aguardando = useMemo(
    () => conversations.filter((c) => c.status === "aguardando"),
    [conversations],
  );
  const meus = useMemo(
    () =>
      conversations.filter(
        (c) =>
          (c.status === "em_atendimento" ||
            c.status === "aguardando_pagamento") &&
          c.assigned_to === user?.id,
      ),
    [conversations, user?.id],
  );

  // Polling de verificação de pagamento PIX (a cada 60s) para conversas do
  // operador que estão em aguardando_pagamento e ainda não foram confirmadas.
  useEffect(() => {
    const pending = meus.filter(
      (c) => c.status === "aguardando_pagamento" && !c.payment_confirmed_at,
    );
    if (pending.length === 0) return;
    let cancelled = false;
    const check = async () => {
      for (const c of pending) {
        if (cancelled) return;
        await supabase.functions
          .invoke("k2cob-check-pix-paid", {
            body: { conversation_id: c.id },
          })
          .catch(() => {});
      }
    };
    check();
    const t = setInterval(check, 60_000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [meus]);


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
    <div className="grid grid-cols-12 gap-3 h-[calc(100dvh-200px)] min-h-[520px] md:h-[calc(100vh-220px)] md:min-h-[560px]">
      {/* ===== Fila ===== */}
      <Card
        className={cn(
          "col-span-12 md:col-span-3 flex-col overflow-hidden bg-[#0a0f1c] border-white/10 text-slate-100 md:flex",
          mobilePane === "list" ? "flex" : "hidden",
        )}
      >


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
                const paid = !!c.payment_confirmed_at;
                const awaitingPayment = c.status === "aguardando_pagamento";
                const hasUnread = (c.unread_count ?? 0) > 0;
                const blinkUnread = hasUnread && !selected && !paid;
                const alerta = (c as any).prioridade === "alta";
                return (
                  <li key={c.id}>
                    <button
                      onClick={() => {
                        setOpenId(c.id);
                        setMobilePane("chat");
                      }}
                      className={cn(
                        "w-full text-left px-3 py-2.5 hover:bg-muted/30 transition-colors",
                        selected && "bg-cyan-500/10 border-l-2 border-cyan-400",
                        paid && "animate-pulse bg-emerald-500/20 border-l-2 border-emerald-400",
                        blinkUnread && "k2-blink-unread border-l-2 border-amber-400",
                        alerta && !paid && "bg-red-500/10 border-l-2 border-red-500",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold uppercase truncate text-foreground">
                          {c.client_name || c.phone}
                        </span>
                        {paid ? (
                          <span className="shrink-0 text-[10px] bg-emerald-500 text-white rounded-full px-1.5 py-0.5 font-bold">
                            ✓ PAGO
                          </span>
                        ) : alerta ? (
                          <span className="shrink-0 text-[10px] bg-red-600 text-white rounded-full px-1.5 py-0.5 font-bold animate-pulse">
                            ⚠ ALERTA
                          </span>
                        ) : hasUnread ? (
                          <span className={cn(
                            "shrink-0 text-[10px] text-white rounded-full px-1.5 py-0.5",
                            selected ? "bg-slate-500" : "bg-amber-500",
                          )}>
                            {c.unread_count}
                          </span>
                        ) : null}
                      </div>
                      {alerta && (
                        <div className="mt-1 inline-flex items-center gap-1 text-[9px] font-semibold uppercase tracking-wide bg-red-500/15 text-red-300 border border-red-400/40 rounded px-1.5 py-0.5">
                          🚨 Risco de churn · atender já
                        </div>
                      )}
                      {(c as any).origem === "retencao_final" && (
                        <div className="mt-1 inline-flex items-center gap-1 text-[9px] font-semibold uppercase tracking-wide bg-fuchsia-500/15 text-fuchsia-300 border border-fuchsia-400/30 rounded px-1.5 py-0.5">
                          🛟 Retenção Final
                        </div>
                      )}
                      <div className="mt-0.5 text-[10px] text-muted-foreground truncate">
                        {awaitingPayment
                          ? paid
                            ? "Pagamento confirmado · encerre o atendimento"
                            : "Aguardando pagamento PIX"
                          : (c as any).origem === "retencao_final"
                            ? "Cliente vindo da campanha Retenção Final"
                            : "Suporte · K2 Network"}
                      </div>
                      <div
                        className={cn(
                          "mt-1 text-[10px]",
                          paid
                            ? "text-emerald-300"
                            : awaitingPayment
                              ? "text-cyan-300/80"
                              : "text-amber-300/80",
                        )}
                      >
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
      <Card
        className={cn(
          "col-span-12 md:col-span-6 flex-col overflow-hidden bg-[#0a0f1c] border-white/10 md:flex",
          mobilePane === "chat" ? "flex" : "hidden",
        )}
      >
        {openConv ? (
          <ChatView
            conversation={openConv}
            onBackMobile={() => setMobilePane("list")}
            onOpenClientPanel={() => setClientSheetOpen(true)}
          />
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground p-8 text-center">
            <MessageSquareDashed className="h-12 w-12 mb-3" />
            <p className="text-sm">Selecione um atendimento para visualizar a conversa.</p>
          </div>
        )}
      </Card>

      {/* ===== Painel do cliente (desktop) ===== */}
      <Card className="hidden md:flex md:col-span-3 flex-col overflow-hidden bg-[#0a0f1c] border-white/10 text-slate-100">
        {openConv ? (
          <ClientPanel conversation={openConv} agents={agents} />
        ) : (
          <div className="flex-1 flex items-center justify-center text-xs text-muted-foreground p-6 text-center">
            Os dados do cliente aparecerão aqui.
          </div>
        )}
      </Card>

      {/* ===== Painel do cliente (mobile sheet) ===== */}
      <Sheet open={clientSheetOpen} onOpenChange={setClientSheetOpen}>
        <SheetContent
          side="right"
          className="w-full sm:max-w-md p-0 bg-[#0a0f1c] border-white/10 text-slate-100 overflow-y-auto md:hidden"
        >
          <SheetHeader className="px-4 py-3 border-b border-border/40">
            <SheetTitle className="text-slate-100 text-sm">Dados do cliente</SheetTitle>
          </SheetHeader>
          {openConv && <ClientPanel conversation={openConv} agents={agents} />}
        </SheetContent>
      </Sheet>
    </div>
  );
}

/* ===================== Chat ===================== */

function ChatView({
  conversation,
  onBackMobile,
  onOpenClientPanel,
}: {
  conversation: any;
  onBackMobile?: () => void;
  onOpenClientPanel?: () => void;
}) {
  const { user } = useAuth();
  const { messages, loading } = useK2CobMessages(conversation.id);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [recStream, setRecStream] = useState<MediaStream | null>(null);
  const micRecorderRef = useRef<BrowserMp3Recorder | null>(null);
  const recStreamRef = useRef<MediaStream | null>(null);
  const recTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const isMine = conversation.assigned_to === user?.id;

  useEffect(() => {
    setDraft("");
  }, [conversation.id]);

  // Zera o badge de não lidas assim que o agente abre a conversa atribuída a ele.
  // Usa RPC SECURITY DEFINER para funcionar mesmo para agentes com role
  // comercial/noc (a RLS de UPDATE direto restringe a admin/cobranca/supervisor).
  useEffect(() => {
    if (!conversation?.id || !user?.id) return;
    if (conversation.assigned_to !== user.id) return;
    if (!conversation.unread_count || conversation.unread_count <= 0) return;
    supabase
      .rpc("k2cob_mark_read" as any, { _conversation_id: conversation.id })
      .then(() => {});
  }, [conversation?.id, conversation?.unread_count, conversation?.assigned_to, user?.id]);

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
    const errCode = (data as any)?.error;
    const errMsg = (data as any)?.message;
    if (error || errCode) {
      const friendly =
        errCode === "not_assigned_to_you"
          ? "Esta conversa está atribuída a outro agente. Peça a transferência ou assuma a conversa."
          : errCode === "evolution_failed"
            ? "WhatsApp recusou o envio."
            : errCode === "k2cob_whatsapp_muted"
              ? (errMsg || "Envios K2Cob pausados temporariamente.")
              : errCode === "outside_24h_window"
                ? "Fora da janela de 24h — é necessário disparar um template aprovado."
                : errCode === "blocked_retencao_final"
                  ? (errMsg || "Cliente na esteira de Retenção Final — bloqueado.")
                  : typeof errCode === "string" && errCode.startsWith("blocked_")
                    ? (errMsg || "Envio bloqueado pelas regras de compliance.")
                    : (errMsg || "Falha ao enviar mensagem.");
      toast.error(friendly);
      return;
    }
    setDraft("");
  };


  const handleAttachClick = () => {
    if (!isMine || uploading || sending) return;
    fileInputRef.current?.click();
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 16 * 1024 * 1024) {
      toast.error("Arquivo muito grande (máx 16 MB).");
      return;
    }
    setUploading(true);
    try {
      const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
      const safeBase = file.name
        .replace(/\.[^.]+$/, "")
        .replace(/[^a-zA-Z0-9._-]+/g, "_")
        .slice(0, 60) || "anexo";
      const path = `${conversation.id}/${Date.now()}_${safeBase}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("k2cob-attachments")
        .upload(path, file, {
          contentType: file.type || "application/octet-stream",
          upsert: false,
        });
      if (upErr) {
        toast.error("Falha no upload do arquivo.");
        return;
      }
      const caption = draft.trim();
      const { data, error } = await supabase.functions.invoke(
        "k2cob-send-attachment",
        {
          body: {
            conversation_id: conversation.id,
            storage_path: path,
            mime_type: file.type || "application/octet-stream",
            file_name: file.name,
            caption,
          },
        },
      );
      if (error || (data as any)?.error) {
        const code = (data as any)?.error;
        toast.error(
          code === "outside_24h_window"
            ? "Fora da janela de 24h — o cliente precisa enviar uma mensagem primeiro."
            : "Falha ao enviar anexo.",
        );
        return;
      }
      setDraft("");
      toast.success("Anexo enviado.");
    } finally {
      setUploading(false);
    }
  };

  const uploadAudioBlob = async (blob: Blob, mime: string) => {
    setUploading(true);
    try {
      const ext = mime.includes("mp4") ? "mp4"
        : mime.includes("mpeg") ? "mp3"
        : mime.includes("wav") ? "wav"
        : mime.includes("webm") ? "webm"
        : "ogg";
      const path = `${conversation.id}/${Date.now()}_audio.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("k2cob-attachments")
        .upload(path, blob, { contentType: mime, upsert: false });
      if (upErr) {
        toast.error("Falha no upload do áudio.");
        return;
      }
      const { data, error } = await supabase.functions.invoke(
        "k2cob-send-attachment",
        {
          body: {
            conversation_id: conversation.id,
            storage_path: path,
            mime_type: mime,
            file_name: `audio.${ext}`,
          },
        },
      );
      if (error || (data as any)?.error) {
        const code = (data as any)?.error;
        toast.error(
          code === "outside_24h_window"
            ? "Fora da janela de 24h — peça ao cliente para enviar algo primeiro."
            : "Falha ao enviar áudio.",
        );
        return;
      }
      toast.success("Áudio enviado.");
    } finally {
      setUploading(false);
    }
  };

  const cleanupRecording = () => {
    if (recTimerRef.current) { clearInterval(recTimerRef.current); recTimerRef.current = null; }
    if (recStreamRef.current) {
      recStreamRef.current.getTracks().forEach((t) => t.stop());
      recStreamRef.current = null;
    }
    setRecStream(null);
    setRecSeconds(0);
    setRecording(false);
  };

  const handleStartRecord = async () => {
    if (!isMine || uploading || sending || recording) return;
    try {
      const visStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recStreamRef.current = visStream;
      setRecStream(visStream);
      setRecording(true);
      setRecSeconds(0);
      recTimerRef.current = window.setInterval(() => setRecSeconds((s) => s + 1), 1000);

      const rec = new BrowserMp3Recorder({ bitRate: 96 });
      await rec.start(visStream);
      micRecorderRef.current = rec;
    } catch (err) {
      console.error(err);
      cleanupRecording();
      toast.error("Não foi possível acessar o microfone.");
    }
  };

  const handleStopRecord = async () => {
    const rec = micRecorderRef.current;
    if (!rec) return;
    try {
      const audioBlob = await rec.stop();
      micRecorderRef.current = null;
      cleanupRecording();
      if (audioBlob.size < 1500) {
        toast.error("Áudio muito curto.");
        return;
      }
      await uploadAudioBlob(audioBlob, "audio/mpeg");
    } catch (err) {
      console.error(err);
      cleanupRecording();
      toast.error("Falha ao finalizar gravação.");
    }
  };

  const handleCancelRecord = async () => {
    const rec = micRecorderRef.current;
    if (rec) { try { rec.cancel(); } catch {} }
    micRecorderRef.current = null;
    cleanupRecording();
  };

  return (
    <>
      <div className="px-3 md:px-4 py-2.5 border-b border-border/40 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {onBackMobile && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onBackMobile}
              className="md:hidden shrink-0 h-8 w-8 text-slate-300"
              aria-label="Voltar para a lista"
            >
              <ArrowLeft className="h-5 w-5" />
            </Button>
          )}
          <div className="min-w-0">
            <div className="font-semibold text-sm truncate">
              {conversation.client_name || conversation.phone}
            </div>
            <div className="text-[11px] text-muted-foreground truncate">
              {conversation.phone}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Badge
            variant="secondary"
            className={cn(
              "text-[10px]",
            conversation.payment_confirmed_at
              ? "bg-emerald-500/20 text-emerald-200 border-emerald-500/40 animate-pulse"
              : conversation.status === "aguardando"
                ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                : conversation.status === "aguardando_pagamento"
                  ? "bg-cyan-500/15 text-cyan-200 border-cyan-500/30"
                  : "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
          )}
        >
          {conversation.payment_confirmed_at
            ? "✓ Pagamento confirmado"
            : conversation.status === "aguardando"
              ? "Aguardando"
              : conversation.status === "aguardando_pagamento"
                ? "Aguardando pagamento"
                : "Em atendimento"}
          </Badge>
          {onOpenClientPanel && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onOpenClientPanel}
              className="md:hidden shrink-0 h-8 w-8 text-slate-300"
              aria-label="Ver dados do cliente"
            >
              <Info className="h-5 w-5" />
            </Button>
          )}
        </div>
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
          messages.map((m, idx) => {
            const out = m.direction === "outbound";
            const isImported = !!(m as any).imported_from;
            const prev = idx > 0 ? messages[idx - 1] : null;
            const showHistDivider = isImported && !(prev as any)?.imported_from;
            const showEndDivider = !isImported && (prev as any)?.imported_from;
            return (
              <div key={m.id}>
                <ChatDayDivider currentIso={m.created_at} previousIso={prev?.created_at} />
                {showHistDivider && (
                  <div className="my-3 flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
                    <div className="flex-1 border-t border-border/40" />
                    <span>Histórico anterior ({(m as any).imported_from === "retencao_final" ? "Cecília — Retenção Final" : "bot K2Cob"})</span>
                    <div className="flex-1 border-t border-border/40" />
                  </div>
                )}
                {showEndDivider && (
                  <div className="my-3 flex items-center gap-2 text-[10px] uppercase tracking-wider text-cyan-400/80">
                    <div className="flex-1 border-t border-cyan-500/30" />
                    <span>Início do atendimento K2Cob</span>
                    <div className="flex-1 border-t border-cyan-500/30" />
                  </div>
                )}
                <div className={`flex ${out ? "justify-end" : "justify-start"}`}>
                  <div
                    className={cn(
                      "max-w-[78%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap break-words",
                      out
                        ? "bg-cyan-600/90 text-white"
                        : "bg-slate-800/80 text-slate-100 border border-slate-700/60",
                      isImported && "opacity-70",
                    )}
                  >
                    <K2CobMessageMedia
                      mediaUrl={(m as any).media_url ?? null}
                      mediaType={(m as any).media_type ?? null}
                      body={m.body}
                    />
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
                      {out && !isImported && (
                        <WhatsAppStatusTicks status={m.wa_status} sentAt={m.created_at} failedReason={(m as any).error_detail} />
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}

      </div>

      {!isMine && conversation.assigned_to && conversation.status !== "encerrada" && (
        <div className="mx-3 mt-2 mb-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200 flex items-center gap-2">
          <Info className="h-3.5 w-3.5 shrink-0" />
          <span>Conversa atribuída a outro agente. Você não pode responder — peça transferência ou (se admin/supervisor) assuma pelo painel ao lado.</span>
        </div>
      )}

      <div className="border-t border-border/40 p-3">

        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          accept="application/pdf,image/*,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
          onChange={handleFileSelected}
        />
        {recording && (
          <div className="mb-2">
            <RecordingWaveform stream={recStream} seconds={recSeconds} />
          </div>
        )}
        <div className="flex items-end gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={handleAttachClick}
            disabled={!isMine || uploading || sending || recording}
            title="Anexar arquivo (boleto PDF, imagem...)"
            className="shrink-0 text-primary hover:bg-primary hover:text-primary-foreground"
          >
            {uploading ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Paperclip className="h-5 w-5" />
            )}
          </Button>
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={
              recording
                ? "Gravando áudio…"
                : isMine
                  ? "Escreva uma mensagem… (ou anexe um arquivo 📎)"
                : "Clique em Atender para responder este cliente"
            }
            disabled={!isMine || sending || recording}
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
          {recording && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={handleCancelRecord}
              title="Cancelar gravação"
              className="shrink-0 text-muted-foreground"
            >
              <X className="h-5 w-5" />
            </Button>
          )}
          <Button
            type="button"
            variant={recording ? "default" : "ghost"}
            size="icon"
            onClick={recording ? handleStopRecord : handleStartRecord}
            disabled={!isMine || uploading || sending}
            title={recording ? "Parar e enviar áudio" : "Gravar áudio"}
            className={cn(
              "shrink-0 text-primary hover:bg-primary hover:text-primary-foreground",
              recording && "bg-green-500 text-white hover:bg-green-600 hover:text-white",
            )}
          >
            {recording ? <Send className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
          </Button>
          <Button
            onClick={handleSend}
            disabled={!isMine || sending || recording || !draft.trim()}
            className="bg-cyan-500 hover:bg-cyan-600 text-white"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
        <p className="text-[10px] text-muted-foreground mt-1.5">
          {recording
            ? "Gravando em MP3 — toque no botão verde para enviar, ou ✕ para cancelar."
            : "Enter envia. 📎 anexo · 🎤 áudio (vai direto, sem texto)."}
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
  const canManage = !!user?.roles?.some((r) => r === "admin" || r === "supervisor" || r === "cobranca");
  const isWaiting =
    conversation.status === "aguardando" || !conversation.assigned_to;
  const canAssumeFromOther =
    !isMine && !!conversation.assigned_to && conversation.status !== "encerrada" && canManage;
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

  const handleAssume = async () => {
    if (!user?.id) return;
    setBusy(true);
    const { error } = await supabase.rpc("k2cob_transfer" as any, {
      _conversation_id: conversation.id,
      _to_user_id: user.id,
      _note: "Assumido por admin/supervisor",
    });
    setBusy(false);
    if (error) return toast.error(error.message || "Falha ao assumir conversa.");
    toast.success("Conversa assumida.");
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
          {canAssumeFromOther && (
            <Button
              onClick={handleAssume}
              disabled={busy}
              className="w-full bg-amber-500 hover:bg-amber-600 text-white"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <UserPlus className="h-4 w-4 mr-2" />
              )}
              Assumir conversa
            </Button>
          )}
          <Button
            onClick={() => setTransferOpen(true)}
            variant="outline"
            disabled={(!isMine && !canManage) || busy}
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

      <ConversationHistory
        conversationId={conversation.id}
        agents={agents}
      />

      <CloseDialog
        open={closeOpen}
        onOpenChange={setCloseOpen}
        conversationId={conversation.id}
        pixPending={!!conversation.pix_sent_at && !conversation.payment_confirmed_at}
        currentStatus={conversation.status}
      />

      <TransferDialog
        open={transferOpen}
        onOpenChange={setTransferOpen}
        conversationId={conversation.id}
        agents={agents.filter((a) => a.user_id !== user?.id)}
        origem={conversation.origem ?? null}
      />

    </>
  );
}

/* ===================== Step K2Cob ===================== */

function StepK2Cob({ conversation }: { conversation: any }) {
  const [alvo, setAlvo] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    const contractId = conversation.ixc_contract_id;
    if (!contractId) {
      setAlvo(null);
      return;
    }
    setLoading(true);
    (async () => {
      const { data } = await supabase
        .from("k2cob_contratos_alvo" as any)
        .select(
          "status_label,dias_atraso,valor_em_aberto,titulos_em_aberto,plano,data_ativacao",
        )
        .eq("ixc_contract_id", contractId)
        .maybeSingle();
      if (!active) return;
      setAlvo(data ?? null);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [conversation.ixc_contract_id]);

  const step = useMemo(() => {
    if (!alvo) return null;
    const d = Number(alvo.dias_atraso ?? 0);
    const ativ = alvo.data_ativacao ? new Date(alvo.data_ativacao) : null;
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - 12);
    const isFiel = ativ && !Number.isNaN(ativ.getTime()) && ativ < cutoff;

    if (alvo.status_label === "em_atraso") {
      if (d >= 7) return { label: "Negociação rápida", range: "7 a 10 dias", tone: "amber" };
      return { label: "Lembrete amigável", range: "0 a 6 dias", tone: "emerald" };
    }
    if (alvo.status_label === "bloqueio_auto") {
      if (d <= 10) return { label: "Bloqueio recente", range: "0 a 10 dias", tone: "amber" };
      if (d <= 20) return { label: "Cobrança ativa", range: "11 a 20 dias", tone: "orange" };
      if (d <= 30) return { label: "Última chance pré-30d", range: "21 a 30 dias", tone: "orange" };
      if (d <= 60)
        return {
          label: isFiel ? "Negociação 31-60d (fiel)" : "Negociação 31-60d (novo)",
          range: "31 a 60 dias",
          tone: "rose",
        };
      return {
        label: isFiel
          ? "Perdão da dívida (60d+, fiel)"
          : "Parcelamento até 12x (60d+, novo)",
        range: "Mais de 60 dias",
        tone: "rose",
      };
    }
    return { label: alvo.status_label || "—", range: "", tone: "slate" };
  }, [alvo]);

  if (!conversation.ixc_contract_id) return null;

  const toneClass: Record<string, string> = {
    emerald: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
    amber: "bg-amber-500/15 text-amber-300 border-amber-500/40",
    orange: "bg-orange-500/15 text-orange-300 border-orange-500/40",
    rose: "bg-rose-500/15 text-rose-300 border-rose-500/40",
    slate: "bg-slate-500/15 text-slate-300 border-slate-500/40",
  };

  return (
    <div className="px-4 pb-4 border-t border-border/40 pt-3">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground mb-2">
        Etapa K2Cob
      </div>
      {loading ? (
        <div className="h-12 rounded-md bg-muted/30 animate-pulse" />
      ) : !alvo || !step ? (
        <div className="text-xs text-muted-foreground">
          Contrato não está na carteira de cobrança.
        </div>
      ) : (
        <div className="space-y-2">
          <div
            className={cn(
              "rounded-md border px-2.5 py-2",
              toneClass[step.tone] ?? toneClass.slate,
            )}
          >
            <div className="text-xs font-semibold">{step.label}</div>
            {step.range && (
              <div className="text-[10px] opacity-80 mt-0.5">{step.range}</div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-300">
            <div>
              <div className="text-[10px] text-muted-foreground">Dias em atraso</div>
              <div className="font-semibold">{alvo.dias_atraso ?? 0}</div>
            </div>
            <div>
              <div className="text-[10px] text-muted-foreground">Em aberto</div>
              <div className="font-semibold">
                {Number(alvo.valor_em_aberto ?? 0).toLocaleString("pt-BR", {
                  style: "currency",
                  currency: "BRL",
                })}
              </div>
            </div>
            {alvo.titulos_em_aberto != null && (
              <div>
                <div className="text-[10px] text-muted-foreground">Títulos</div>
                <div className="font-semibold">{alvo.titulos_em_aberto}</div>
              </div>
            )}
            {alvo.plano && (
              <div className="col-span-2">
                <div className="text-[10px] text-muted-foreground">Plano</div>
                <div className="font-semibold truncate">{alvo.plano}</div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ===================== Modais ===================== */

function CloseDialog({
  open,
  onOpenChange,
  conversationId,
  pixPending,
  currentStatus,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  conversationId: string;
  pixPending?: boolean;
  currentStatus?: string;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<"aguardando_pagamento" | "sucesso" | "sem_sucesso">(
    pixPending ? "aguardando_pagamento" : "sucesso",
  );

  useEffect(() => {
    if (open) {
      setOutcome(pixPending ? "aguardando_pagamento" : "sucesso");
    }
  }, [open, pixPending]);

  const submit = async () => {
    setBusy(true);
    const { error } = await supabase.rpc("k2cob_close" as any, {
      _conversation_id: conversationId,
      _note: note.trim() || null,
      _outcome: outcome,
    });
    setBusy(false);
    if (error) return toast.error("Falha ao encerrar atendimento.");
    toast.success(
      outcome === "aguardando_pagamento"
        ? "Atendimento marcado como aguardando pagamento."
        : "Atendimento encerrado.",
    );
    setNote("");
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-slate-950 border-white/10 text-slate-100">
        <DialogHeader>
          <DialogTitle>Encerrar atendimento</DialogTitle>
          <DialogDescription>
            Selecione o resultado e adicione uma observação opcional.
          </DialogDescription>
        </DialogHeader>

        {pixPending && (
          <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
            PIX enviado e pagamento ainda não confirmado — recomendamos manter como
            <strong> aguardando pagamento</strong>.
          </div>
        )}

        <div className="space-y-1.5">
          <label className="text-xs text-slate-300">Resultado do atendimento</label>
          <Select value={outcome} onValueChange={(v) => setOutcome(v as any)}>
            <SelectTrigger className="bg-slate-900 border-white/10 text-slate-100">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-slate-900 border-white/10 text-slate-100">
              <SelectItem value="aguardando_pagamento">Aguardando pagamento</SelectItem>
              <SelectItem value="sucesso">Finalizado com sucesso</SelectItem>
              <SelectItem value="sem_sucesso">Finalizado sem sucesso</SelectItem>
            </SelectContent>
          </Select>
          {outcome === "aguardando_pagamento" && (
            <p className="text-[11px] text-slate-400">
              A conversa continua aberta na sua lista com o status "aguardando pagamento" para
              que você acompanhe a confirmação e encerre em definitivo depois.
            </p>
          )}
        </div>

        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Observação (opcional)"
          rows={4}
          maxLength={500}
          className="bg-slate-900 border-white/10 text-slate-100 placeholder:text-slate-500"
        />
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={busy}
            className="bg-slate-900 border-white/10 text-slate-100 hover:bg-slate-800 hover:text-white"
          >
            Cancelar
          </Button>

          <Button
            onClick={submit}
            disabled={busy}
            className={cn(
              "text-white",
              outcome === "aguardando_pagamento"
                ? "bg-amber-500 hover:bg-amber-600"
                : outcome === "sucesso"
                ? "bg-emerald-500 hover:bg-emerald-600"
                : "bg-rose-500 hover:bg-rose-600",
            )}
          >
            {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {outcome === "aguardando_pagamento" ? "Marcar aguardando pagamento" : "Encerrar"}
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
  origem,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  conversationId: string;
  agents: { user_id: string; name?: string }[];
  origem?: string | null;
}) {
  const isFromRetencao = origem === "retencao_final";
  type Mode = "fila" | "agente" | "cecilia";
  const [mode, setMode] = useState<Mode>("fila");
  const [agentId, setAgentId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      setMode("fila");
      setAgentId(null);
      setNote("");
    }
  }, [open]);

  const submit = async () => {
    if (mode === "agente" && !agentId) {
      toast.error("Selecione um agente.");
      return;
    }
    setBusy(true);
    if (mode === "cecilia") {
      const { error } = await supabase.functions.invoke("k2cob-handback-cecilia", {
        body: { conversation_id: conversationId, note: note.trim() || undefined },
      });
      setBusy(false);
      if (error) return toast.error("Falha ao devolver para Cecília.");
      toast.success("Conversa devolvida para Cecília. Bot reativado.");
      onOpenChange(false);
      return;
    }
    const { error } = await supabase.rpc("k2cob_transfer" as any, {
      _conversation_id: conversationId,
      _to_user_id: mode === "agente" ? agentId : null,
      _note: note.trim() || null,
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
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setMode("fila")}
              className={cn(
                "flex-1 min-w-[120px] text-sm py-2 rounded border",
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
                "flex-1 min-w-[120px] text-sm py-2 rounded border",
                mode === "agente"
                  ? "bg-cyan-500/15 text-cyan-300 border-cyan-500/40"
                  : "border-border/40 text-muted-foreground hover:text-foreground",
              )}
            >
              Transferir para agente
            </button>
            {isFromRetencao && (
              <button
                onClick={() => setMode("cecilia")}
                className={cn(
                  "flex-1 min-w-[120px] text-sm py-2 rounded border",
                  mode === "cecilia"
                    ? "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/40"
                    : "border-border/40 text-muted-foreground hover:text-foreground",
                )}
              >
                Devolver para Cecília
              </button>
            )}
          </div>

          {mode === "cecilia" && (
            <div className="text-[11px] text-fuchsia-200/80 bg-fuchsia-500/5 border border-fuchsia-500/20 rounded px-3 py-2">
              A conversa será encerrada no K2Cob e a Cecília (bot do CRM) volta a
              responder o cliente automaticamente.
            </div>
          )}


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

          <div className="space-y-1.5">
            <label className="text-xs text-muted-foreground">
              Observação (opcional)
            </label>
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Motivo da transferência, contexto para o próximo agente…"
              rows={3}
              className="bg-slate-900 border-white/10 text-slate-100 placeholder:text-slate-500"
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={busy}
            className="bg-slate-900 border-white/10 text-slate-100 hover:bg-slate-800 hover:text-white"
          >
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

/* ===================== Histórico da Conversa ===================== */

type ConvEvent = {
  id: string;
  event_type: string;
  from_user_id: string | null;
  to_user_id: string | null;
  note: string | null;
  created_by: string | null;
  created_at: string;
};

function ConversationHistory({
  conversationId,
  agents,
}: {
  conversationId: string;
  agents: { user_id: string; name?: string }[];
}) {
  const [events, setEvents] = useState<ConvEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [names, setNames] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      const { data } = await supabase
        .from("k2cob_conversation_events" as any)
        .select("*")
        .eq("conversation_id", conversationId)
        .order("created_at", { ascending: false })
        .limit(50);
      if (cancelled) return;
      const evts = (data as any as ConvEvent[]) ?? [];
      setEvents(evts);
      setLoading(false);

      // resolve missing user names via profiles
      const ids = new Set<string>();
      evts.forEach((e) => {
        [e.from_user_id, e.to_user_id, e.created_by].forEach((u) => {
          if (u) ids.add(u);
        });
      });
      const missing = [...ids].filter(
        (u) => !agents.find((a) => a.user_id === u),
      );
      if (missing.length) {
        const { data: profs } = await supabase
          .from("profiles" as any)
          .select("id, full_name")
          .in("id", missing);
        if (cancelled) return;
        const map: Record<string, string> = {};
        (profs as any[] | null)?.forEach((p: any) => {
          if (p?.id && p?.full_name) map[p.id] = p.full_name;
        });
        setNames(map);
      }
    };
    load();

    const ch = supabase
      .channel(`k2cob_events_${conversationId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "k2cob_conversation_events",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          setEvents((prev) => [payload.new as ConvEvent, ...prev]);
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(ch);
    };
  }, [conversationId, agents]);

  const nameOf = (uid: string | null) => {
    if (!uid) return "—";
    return (
      agents.find((a) => a.user_id === uid)?.name ||
      names[uid] ||
      uid.slice(0, 8)
    );
  };

  const fmtDate = (iso: string) => {
    const d = new Date(iso);
    return d.toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const renderEvent = (e: ConvEvent) => {
    switch (e.event_type) {
      case "atendido":
        return {
          icon: <UserPlus className="h-3.5 w-3.5 text-cyan-400" />,
          label: (
            <>
              <span className="text-cyan-300 font-medium">{nameOf(e.to_user_id)}</span>{" "}
              assumiu o atendimento
            </>
          ),
        };
      case "transferido_agente":
        return {
          icon: <ArrowRightLeft className="h-3.5 w-3.5 text-amber-400" />,
          label: (
            <>
              <span className="text-slate-200 font-medium">{nameOf(e.from_user_id ?? e.created_by)}</span>{" "}
              transferiu para{" "}
              <span className="text-amber-300 font-medium">{nameOf(e.to_user_id)}</span>
            </>
          ),
        };
      case "devolvido_fila":
        return {
          icon: <Undo2 className="h-3.5 w-3.5 text-amber-400" />,
          label: (
            <>
              <span className="text-slate-200 font-medium">{nameOf(e.from_user_id ?? e.created_by)}</span>{" "}
              devolveu à fila
            </>
          ),
        };
      case "encerrado":
        return {
          icon: <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />,
          label: (
            <>
              <span className="text-emerald-300 font-medium">{nameOf(e.from_user_id ?? e.created_by)}</span>{" "}
              encerrou o atendimento
            </>
          ),
        };
      case "origem_retencao_final":
        return {
          icon: <LifeBuoy className="h-3.5 w-3.5 text-fuchsia-400" />,
          label: (
            <span className="text-fuchsia-200">
              Cliente vindo da campanha <span className="font-semibold">Retenção Final</span> — proposta aceita com a Elis
            </span>
          ),
        };
      case "devolvido_cecilia":
        return {
          icon: <Undo2 className="h-3.5 w-3.5 text-fuchsia-400" />,
          label: (
            <>
              <span className="text-slate-200 font-medium">{nameOf(e.created_by)}</span>{" "}
              devolveu para a <span className="text-fuchsia-300 font-medium">Cecília</span> (bot reativado)
            </>
          ),
        };

      default:
        return {
          icon: <Clock className="h-3.5 w-3.5 text-slate-400" />,
          label: <span>{e.event_type}</span>,
        };
    }
  };

  return (
    <div className="px-4 pb-4 border-t border-border/40 pt-3 mt-1">
      <div className="flex items-center gap-1.5 mb-2 text-xs font-semibold text-slate-300 uppercase tracking-wide">
        <History className="h-3.5 w-3.5" />
        Histórico
      </div>
      {loading ? (
        <div className="text-[11px] text-muted-foreground">Carregando…</div>
      ) : events.length === 0 ? (
        <div className="text-[11px] text-muted-foreground">
          Sem eventos registrados.
        </div>
      ) : (
        <ol className="space-y-2.5">
          {events.map((e) => {
            const r = renderEvent(e);
            return (
              <li key={e.id} className="flex gap-2 text-[11px]">
                <div className="mt-0.5">{r.icon}</div>
                <div className="flex-1 min-w-0">
                  <div className="text-slate-200 leading-snug">{r.label}</div>
                  <div className="text-[10px] text-muted-foreground">
                    {fmtDate(e.created_at)}
                  </div>
                  {e.note && (
                    <div className="mt-1 text-[11px] text-slate-300 bg-slate-900/60 border border-white/5 rounded px-2 py-1">
                      "{e.note}"
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
