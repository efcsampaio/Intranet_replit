import { useEffect, useRef, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { X, Send, UserPlus, Loader2, MessageSquareDashed, Paperclip, Mic, Square } from "lucide-react";
import { WhatsAppStatusTicks } from "./WhatsAppStatusTicks";
import { K2CobMessageMedia } from "./K2CobMessageMedia";

import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useK2CobMessages } from "@/hooks/useK2CobMessages";
import type { K2CobConversation } from "@/hooks/useK2Cob";
import { useAuth } from "@/contexts/AuthContext";

interface Props {
  conversation: K2CobConversation | null;
  onClose: () => void;
}

export default function K2CobChatPanel({ conversation, onClose }: Props) {
  const { user } = useAuth();
  const { messages, loading } = useK2CobMessages(conversation?.id ?? null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDraft("");
  }, [conversation?.id]);

  // Zera o badge de não lidas assim que o agente abre a conversa atribuída a ele.
  // Sem isso o contador "fantasma" fica preso e o operador acha que recebeu
  // mensagens que não aparecem na tela.
  useEffect(() => {
    if (!conversation?.id || !user?.id) return;
    if (conversation.assigned_to !== user.id) return;
    if (!conversation.unread_count || conversation.unread_count <= 0) return;
    supabase
      .from("k2cob_conversations" as any)
      .update({ unread_count: 0 })
      .eq("id", conversation.id)
      .then(() => {});
  }, [conversation?.id, conversation?.unread_count, conversation?.assigned_to, user?.id]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, conversation?.id]);

  if (!conversation) return null;

  const isMine = conversation.assigned_to === user?.id;
  const isWaiting = conversation.status === "aguardando" || !conversation.assigned_to;
  const canSend = isMine && !sending;

  const handleClaim = async () => {
    setClaiming(true);
    const { data, error } = await supabase.rpc("k2cob_claim" as any, {
      _conversation_id: conversation.id,
    });
    setClaiming(false);
    if (error) {
      toast.error("Falha ao pegar conversa.");
      return;
    }
    if (!data) {
      toast.error("Conversa já foi atribuída a outro agente.");
      return;
    }
    toast.success("Conversa atribuída a você.");
  };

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

  const handleStartRecord = async () => {
    if (!isMine || uploading || sending || recording) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // WhatsApp Cloud aceita ogg/opus, mp4, mpeg, amr. Preferir ogg/opus quando disponível.
      const preferred = [
        "audio/ogg;codecs=opus",
        "audio/webm;codecs=opus",
        "audio/mp4",
      ];
      const supported = preferred.find((t) =>
        typeof MediaRecorder !== "undefined" && (MediaRecorder as any).isTypeSupported?.(t),
      ) ?? "";
      const mr = supported ? new MediaRecorder(stream, { mimeType: supported }) : new MediaRecorder(stream);
      recChunksRef.current = [];
      mr.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) recChunksRef.current.push(e.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recTimerRef.current) { clearInterval(recTimerRef.current); recTimerRef.current = null; }
        setRecSeconds(0);
        setRecording(false);
        const rawMime = mr.mimeType || "audio/ogg";
        const blob = new Blob(recChunksRef.current, { type: rawMime });
        // Meta Cloud não aceita audio/webm; quando o browser só grava webm,
        // enviamos como ogg (mesmo container opus em muitos casos é compatível).
        const sendMime = rawMime.startsWith("audio/webm") ? "audio/ogg" : rawMime;
        if (blob.size < 1000) {
          toast.error("Áudio muito curto.");
          return;
        }
        await uploadAudioBlob(blob, sendMime);
      };
      mediaRecorderRef.current = mr;
      mr.start();
      setRecording(true);
      setRecSeconds(0);
      recTimerRef.current = window.setInterval(() => setRecSeconds((s) => s + 1), 1000);
    } catch (err) {
      console.error(err);
      toast.error("Não foi possível acessar o microfone.");
    }
  };

  const handleStopRecord = () => {
    const mr = mediaRecorderRef.current;
    if (mr && mr.state !== "inactive") mr.stop();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-end bg-black/40 backdrop-blur-sm">
      <Card className="w-full max-w-xl h-full rounded-none border-l border-border/50 flex flex-col bg-[#0a0f1c]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 p-4 border-b border-border/40">
          <div className="min-w-0">
            <div className="font-semibold truncate">
              {conversation.client_name || conversation.phone}
            </div>
            <div className="text-xs text-muted-foreground truncate flex items-center gap-2">
              <span>{conversation.phone}</span>
              <Badge variant="secondary" className="text-[10px]">
                {conversation.status}
              </Badge>
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* Claim banner */}
        {isWaiting && (
          <div className="p-3 border-b border-amber-500/30 bg-amber-500/5 flex items-center justify-between gap-3">
            <span className="text-xs text-amber-200">
              Esta conversa está aguardando atendimento.
            </span>
            <Button size="sm" onClick={handleClaim} disabled={claiming}>
              {claiming ? (
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              ) : (
                <UserPlus className="h-3.5 w-3.5 mr-1.5" />
              )}
              Pegar conversa
            </Button>
          </div>
        )}
        {!isWaiting && !isMine && (
          <div className="p-3 border-b border-slate-500/30 bg-slate-500/5">
            <span className="text-xs text-slate-300">
              Conversa de outro agente — modo somente leitura.
            </span>
          </div>
        )}

        {/* Messages */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-2">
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
              const isImported = !!m.imported_from;
              const prev = idx > 0 ? messages[idx - 1] : null;
              const showHistDivider = isImported && !prev?.imported_from;
              const showEndDivider = !isImported && prev?.imported_from;
              return (
                <div key={m.id}>
                  {showHistDivider && (
                    <div className="my-3 flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
                      <div className="flex-1 border-t border-border/40" />
                      <span>Histórico anterior ({m.imported_from === "retencao_final" ? "Cecília — Retenção Final" : "bot K2Cob"})</span>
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
                      className={`max-w-[78%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap break-words ${
                        out
                          ? "bg-cyan-600/90 text-white"
                          : "bg-slate-800/80 text-slate-100 border border-slate-700/60"
                      } ${isImported ? "opacity-70" : ""}`}
                    >
                      <K2CobMessageMedia
                        mediaUrl={(m as any).media_url ?? null}
                        mediaType={(m as any).media_type ?? null}
                        body={m.body}
                      />
                      <div
                        className={`mt-1 flex items-center gap-1 text-[10px] ${
                          out ? "text-cyan-100/80" : "text-slate-400"
                        }`}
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

        {/* Composer */}
        <div className="border-t border-border/40 p-3">
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            accept="application/pdf,image/*,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
            onChange={handleFileSelected}
          />
          <div className="flex items-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={handleAttachClick}
              disabled={!isMine || uploading || sending}
              title="Anexar arquivo (boleto PDF, imagem...)"
              className="shrink-0"
            >
              {uploading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Paperclip className="h-4 w-4" />
              )}
            </Button>
            <Textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={
                isMine
                  ? "Escreva uma mensagem… (ou anexe um arquivo)"
                  : isWaiting
                    ? "Pegue a conversa para responder"
                    : "Somente leitura"
              }
              disabled={!isMine}
              maxLength={4000}
              rows={2}
              className="resize-none bg-background/40"
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (canSend && draft.trim()) handleSend();
                }
              }}
            />
            <Button
              type="button"
              variant={recording ? "destructive" : "outline"}
              size="icon"
              onClick={recording ? handleStopRecord : handleStartRecord}
              disabled={!isMine || uploading || sending}
              title={recording ? "Parar gravação" : "Gravar áudio"}
              className="shrink-0"
            >
              {recording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </Button>
            <Button
              onClick={handleSend}
              disabled={!canSend || !draft.trim()}
              className="bg-cyan-500 hover:bg-cyan-600 text-white"
            >
              {sending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
            </Button>
          </div>
          <p className="text-[10px] text-muted-foreground mt-1.5">
            {recording
              ? `Gravando áudio… ${String(Math.floor(recSeconds / 60)).padStart(2, "0")}:${String(recSeconds % 60).padStart(2, "0")} — toque no quadrado para enviar.`
              : "Enter envia. 📎 anexo · 🎤 áudio (vai direto, sem texto)."}
          </p>
        </div>
      </Card>
    </div>
  );
}
