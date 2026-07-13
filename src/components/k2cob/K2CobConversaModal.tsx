import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Loader2, Bot, User, MessageCircle, Send, Paperclip, Mic, X } from "lucide-react";
import { WhatsAppStatusTicks } from "./WhatsAppStatusTicks";
import { toast } from "sonner";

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
  /** Id da conversa K2Cob — necessário para enviar mensagens/anexos. */
  conversationId?: string | null;
  /** Habilita composer (texto + anexo + áudio) — geralmente quando o usuário é o assigned_to. */
  canCompose?: boolean;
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

export default function K2CobConversaModal({
  open, onOpenChange, phone, clientName, headerActions, conversationId, canCompose,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [matchedPhone, setMatchedPhone] = useState<string | null>(null);
  const [resolvedConvId, setResolvedConvId] = useState<string | null>(conversationId ?? null);

  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recChunksRef = useRef<BlobPart[]>([]);
  const recTimerRef = useRef<number | null>(null);

  const reload = async () => {
    if (!open || (!phone && !clientName)) return;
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
      if (e1) { setError(e1.message); setLoading(false); return; }
      convs = (data ?? []) as { id: string; phone: string | null }[];
    }

    if (convs.length === 0 && clientName?.trim()) {
      const { data, error: e1 } = await supabase
        .from("k2cob_conversations")
        .select("id, phone")
        .ilike("client_name", clientName.trim())
        .order("last_message_at", { ascending: false });
      if (e1) { setError(e1.message); setLoading(false); return; }
      convs = (data ?? []) as { id: string; phone: string | null }[];
    }
    const ids = (convs ?? []).map((c) => c.id);
    if (ids.length === 0) {
      setMessages([]); setLoading(false); return;
    }
    setMatchedPhone(convs[0]?.phone ?? null);
    setResolvedConvId(conversationId ?? convs[0]?.id ?? null);
    const { data: msgs, error: e2 } = await supabase
      .from("k2cob_messages")
      .select("id, direction, body, created_at, wa_status, error_detail, imported_from")
      .in("conversation_id", ids)
      .order("created_at", { ascending: true })
      .limit(2000);
    if (e2) { setError(e2.message); setLoading(false); return; }
    setMessages((msgs ?? []) as Msg[]);
    setLoading(false);
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (cancelled) return;
      await reload();
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, phone, clientName]);

  useEffect(() => {
    if (conversationId) setResolvedConvId(conversationId);
  }, [conversationId]);

  const messagesScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (loading) return;
    const el = messagesScrollRef.current;
    if (!el) return;
    // Rola para a última mensagem assim que a lista carrega/atualiza
    requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
  }, [loading, messages.length, open]);


  const activeConvId = resolvedConvId || conversationId || null;

  const handleSend = async () => {
    const body = draft.trim();
    if (!body || !activeConvId) return;
    setSending(true);
    const { data, error } = await supabase.functions.invoke("k2cob-send-message", {
      body: { conversation_id: activeConvId, body },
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
    reload();
  };

  const handleAttach = () => {
    if (!canCompose || !activeConvId) return;
    fileInputRef.current?.click();
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !activeConvId) return;
    if (file.size > 16 * 1024 * 1024) {
      toast.error("Arquivo muito grande (máx 16 MB).");
      return;
    }
    setUploading(true);
    try {
      const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
      const safe = file.name.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 60) || "anexo";
      const path = `${activeConvId}/${Date.now()}_${safe}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("k2cob-attachments")
        .upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });
      if (upErr) { toast.error("Falha no upload."); return; }
      const { data, error } = await supabase.functions.invoke("k2cob-send-attachment", {
        body: {
          conversation_id: activeConvId,
          storage_path: path,
          mime_type: file.type || "application/octet-stream",
          file_name: file.name,
          caption: draft.trim(),
        },
      });
      if (error || (data as any)?.error) {
        const code = (data as any)?.error;
        toast.error(code === "outside_24h_window"
          ? "Fora da janela de 24h."
          : "Falha ao enviar anexo.");
        return;
      }
      setDraft("");
      toast.success("Anexo enviado.");
      reload();
    } finally { setUploading(false); }
  };

  const startRecord = async () => {
    if (!canCompose || recording || uploading) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const types = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/webm"];
      const supported = types.find((t) =>
        typeof MediaRecorder !== "undefined" && (MediaRecorder as any).isTypeSupported?.(t),
      );
      const mr = supported ? new MediaRecorder(stream, { mimeType: supported }) : new MediaRecorder(stream);
      mediaRecorderRef.current = mr;
      recChunksRef.current = [];
      mr.ondataavailable = (ev) => { if (ev.data?.size) recChunksRef.current.push(ev.data); };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const type = supported || "audio/webm";
        const blob = new Blob(recChunksRef.current, { type });
        recChunksRef.current = [];
        if (blob.size > 1500 && activeConvId) await uploadAudio(blob, type);
      };
      mr.start();
      setRecording(true);
      setRecSeconds(0);
      recTimerRef.current = window.setInterval(() => setRecSeconds((s) => s + 1), 1000);
    } catch {
      toast.error("Microfone bloqueado.");
    }
  };

  const stopRecord = () => {
    if (!recording) return;
    if (recTimerRef.current) { clearInterval(recTimerRef.current); recTimerRef.current = null; }
    setRecording(false);
    try { mediaRecorderRef.current?.stop(); } catch {}
  };

  const cancelRecord = () => {
    if (!recording) return;
    if (recTimerRef.current) { clearInterval(recTimerRef.current); recTimerRef.current = null; }
    setRecording(false);
    recChunksRef.current = [];
    try { mediaRecorderRef.current?.stop(); } catch {}
  };

  const uploadAudio = async (blob: Blob, mime: string) => {
    if (!activeConvId) return;
    setUploading(true);
    try {
      const ext = mime.includes("ogg") ? "ogg" : mime.includes("webm") ? "webm" : "bin";
      const path = `${activeConvId}/${Date.now()}_audio.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("k2cob-attachments")
        .upload(path, blob, { contentType: mime, upsert: false });
      if (upErr) { toast.error("Falha no upload do áudio."); return; }
      const { data, error } = await supabase.functions.invoke("k2cob-send-attachment", {
        body: {
          conversation_id: activeConvId,
          storage_path: path,
          mime_type: mime,
          file_name: `audio.${ext}`,
        },
      });
      if (error || (data as any)?.error) {
        toast.error("Falha ao enviar áudio.");
        return;
      }
      toast.success("Áudio enviado.");
      reload();
    } finally { setUploading(false); }
  };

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

        <div ref={messagesScrollRef} className="max-h-[55vh] overflow-y-auto space-y-3 pr-2">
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

              // Separador de dia — conversa de cobrança cruza vários dias
              // (cliente responde só no próximo disparo). Sem isso o card só
              // mostra HH:mm e o supervisor não distingue "agora" de "6 dias".
              const curDayKey = new Date(m.created_at).toLocaleDateString("pt-BR", {
                timeZone: "America/Sao_Paulo",
              });
              const prevDayKey = prev
                ? new Date(prev.created_at).toLocaleDateString("pt-BR", {
                    timeZone: "America/Sao_Paulo",
                  })
                : null;
              const showDayDivider = !prev || curDayKey !== prevDayKey;
              const today = new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
              const yesterday = new Date(Date.now() - 86400000).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
              const dayLabel =
                curDayKey === today
                  ? "Hoje"
                  : curDayKey === yesterday
                  ? "Ontem"
                  : new Date(m.created_at).toLocaleDateString("pt-BR", {
                      timeZone: "America/Sao_Paulo",
                      weekday: "short",
                      day: "2-digit",
                      month: "2-digit",
                      year: "numeric",
                    });

              return (
                <div key={m.id}>
                  {showDayDivider && (
                    <div className="my-3 flex items-center gap-2 text-[10px] uppercase tracking-wider text-slate-400">
                      <div className="flex-1 border-t border-white/10" />
                      <span className="px-2 py-0.5 rounded-full bg-slate-800/60 border border-slate-700/60 text-slate-200 font-medium">
                        {dayLabel}
                      </span>
                      <div className="flex-1 border-t border-white/10" />
                    </div>
                  )}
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

        {canCompose && activeConvId && (
          <div className="border-t border-white/10 pt-3 mt-2">
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              accept="application/pdf,image/*,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
              onChange={handleFile}
            />
            {recording && (
              <div className="mb-2 text-xs text-rose-300 flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
                Gravando… {String(Math.floor(recSeconds / 60)).padStart(2, "0")}:{String(recSeconds % 60).padStart(2, "0")}
              </div>
            )}
            <div className="flex items-end gap-2">
              <Button type="button" variant="outline" size="icon"
                onClick={handleAttach}
                disabled={uploading || sending || recording}
                title="Anexar arquivo"
                className="shrink-0">
                {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
              </Button>
              <Textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={recording ? "Gravando áudio…" : "Escreva uma mensagem… (Enter envia)"}
                disabled={recording}
                maxLength={4000}
                rows={2}
                className="resize-none bg-slate-900/60 border-white/10"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (!sending && draft.trim()) handleSend();
                  }
                }}
              />
              {recording && (
                <Button type="button" variant="ghost" size="icon" onClick={cancelRecord}
                  className="shrink-0 text-slate-400" title="Cancelar gravação">
                  <X className="h-4 w-4" />
                </Button>
              )}
              <Button type="button" variant={recording ? "default" : "outline"} size="icon"
                onClick={recording ? stopRecord : startRecord}
                disabled={uploading || sending}
                title={recording ? "Parar e enviar áudio" : "Gravar áudio"}
                className={`shrink-0 ${recording ? "bg-green-500 hover:bg-green-600 text-white" : ""}`}>
                {recording ? <Send className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </Button>
              <Button onClick={handleSend} disabled={sending || !draft.trim() || recording}
                className="bg-cyan-500 hover:bg-cyan-600 text-white">
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </Button>
            </div>
          </div>
        )}
        {!canCompose && headerActions && (
          <div className="text-[11px] text-slate-500 pt-2 border-t border-white/5">
            Atenda o cliente (botão verde acima) para liberar a caixa de mensagem.
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
