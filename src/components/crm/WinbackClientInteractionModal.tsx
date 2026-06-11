import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { toast } from "@/hooks/use-toast";
import { Loader2, Send, Bot, User, Headset, AlertCircle, ShieldOff, Mic, Square } from "lucide-react";
import { cn } from "@/lib/utils";
import { WhatsAppAudioPlayer } from "./WhatsAppAudioPlayer";

interface Props {
  open: boolean;
  onClose: () => void;
  client: {
    phone: string;
    client_name: string;
  } | null;
}

interface Msg {
  id: string;
  role: "user" | "assistant" | "operator" | string;
  content: string;
  created_at: string;
  status?: string | null;
  metadata?: any;
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function formatDay(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  } catch {
    return "";
  }
}

function sanitizePhone(raw: string): string {
  const d = (raw || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("55")) return d;
  if (d.length === 10 || d.length === 11) return `55${d}`;
  return d;
}

export function WinbackClientInteractionModal({ open, onClose, client }: Props) {
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [blacklisting, setBlacklisting] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [sendingAudio, setSendingAudio] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);

  const phoneSan = useMemo(
    () => (client?.phone ? sanitizePhone(client.phone) : ""),
    [client?.phone],
  );

  const handleBlacklist = useCallback(async () => {
    if (!client) return;
    const reason = window.prompt(
      `Motivo para adicionar ${client.client_name || "este contato"} à blacklist (não receberá mais abordagens):`,
    );
    if (reason === null) return;
    if (!reason.trim()) {
      toast({ title: "Motivo obrigatório", variant: "destructive" });
      return;
    }
    setBlacklisting(true);
    const { data: userData } = await supabase.auth.getUser();
    const { error } = await supabase.from("crm_blacklist").insert({
      phone: phoneSan || null,
      client_name: client.client_name || null,
      reason: reason.trim(),
      reason_category: "outro",
      created_by: userData.user?.id ?? null,
    });
    setBlacklisting(false);
    if (error) {
      toast({ title: "Erro ao adicionar", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Adicionado à blacklist", description: "Este contato não receberá novas abordagens." });
  }, [client, phoneSan]);

  const loadHistory = useCallback(async () => {
    if (!phoneSan) return;
    setLoading(true);
    setError(null);
    try {
      const { data: convs, error: cErr } = await supabase
        .from("whatsapp_conversations")
        .select("id")
        .eq("phone", phoneSan);
      if (cErr) throw cErr;
      const ids = (convs ?? []).map((c: any) => c.id);
      if (ids.length === 0) {
        setMessages([]);
        return;
      }
      const { data: msgs, error: mErr } = await supabase
        .from("whatsapp_messages")
        .select("id, role, content, created_at, status, metadata")
        .in("conversation_id", ids)
        .order("created_at", { ascending: true })
        .limit(500);
      if (mErr) throw mErr;
      setMessages((msgs ?? []) as Msg[]);
    } catch (e: any) {
      setError(e?.message || "Falha ao carregar histórico");
    } finally {
      setLoading(false);
    }
  }, [phoneSan]);

  useEffect(() => {
    if (open) loadHistory();
  }, [open, loadHistory]);

  // Realtime: escuta novas mensagens nesse phone
  useEffect(() => {
    if (!open || !phoneSan) return;
    const channel = supabase
      .channel(`operator-chat-${phoneSan}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "whatsapp_messages",
        },
        () => {
          // simples: recarrega
          loadHistory();
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [open, phoneSan, loadHistory]);

  // auto-scroll
  useEffect(() => {
    if (!scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages.length, loading]);

  const handleSend = async () => {
    const text = input.trim();
    if (!text || !client?.phone) return;
    setSending(true);
    try {
      const { data, error: fnErr } = await supabase.functions.invoke(
        "whatsapp-operator-send",
        {
          body: {
            phone: client.phone,
            text,
            client_name: client.client_name,
          },
        },
      );
      if (fnErr) throw fnErr;
      if (data?.error) throw new Error(data.message || data.error);
      setInput("");
      toast({ title: "Mensagem enviada", description: "Enviada via Meta API." });
      // adiciona localmente sem esperar realtime
      if (data?.message) {
        setMessages((prev) => [...prev, data.message as Msg]);
      } else {
        loadHistory();
      }
    } catch (e: any) {
      toast({
        title: "Falha ao enviar",
        description: e?.message || String(e),
        variant: "destructive",
      });
    } finally {
      setSending(false);
    }
  };

  const uploadAndSendAudio = async (blob: Blob) => {
    if (!client?.phone) return;
    setSendingAudio(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Sessão expirada");
      const ext = blob.type.includes("ogg") ? "ogg" : blob.type.includes("webm") ? "webm" : "bin";
      const path = `${user.id}/${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("whatsapp-attachments")
        .upload(path, blob, { contentType: blob.type, upsert: false });
      if (upErr) throw upErr;
      const { data, error: fnErr } = await supabase.functions.invoke(
        "whatsapp-operator-send-audio",
        { body: { phone: client.phone, storage_path: path, mime_type: blob.type, client_name: client.client_name } },
      );
      if (fnErr) throw fnErr;
      if ((data as any)?.error) throw new Error((data as any)?.message || (data as any)?.error);
      toast({ title: "Áudio enviado" });
      if ((data as any)?.message) {
        setMessages((prev) => [...prev, (data as any).message as Msg]);
      } else {
        loadHistory();
      }
    } catch (e: any) {
      toast({ title: "Falha ao enviar áudio", description: e?.message ?? String(e), variant: "destructive" });
    } finally {
      setSendingAudio(false);
    }
  };

  const handleStartRecord = async () => {
    if (recording || sendingAudio) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const types = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/webm"];
      const supported = types.find(
        (t) => typeof MediaRecorder !== "undefined" && (MediaRecorder as any).isTypeSupported?.(t),
      );
      const mr = supported ? new MediaRecorder(stream, { mimeType: supported }) : new MediaRecorder(stream);
      mediaRecorderRef.current = mr;
      recChunksRef.current = [];
      mr.ondataavailable = (e) => { if (e.data?.size) recChunksRef.current.push(e.data); };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const type = supported || "audio/webm";
        const blob = new Blob(recChunksRef.current, { type });
        recChunksRef.current = [];
        if (blob.size > 0) await uploadAndSendAudio(blob);
      };
      mr.start();
      setRecording(true);
      setRecSeconds(0);
      recTimerRef.current = window.setInterval(() => setRecSeconds((s) => s + 1), 1000);
    } catch (e: any) {
      toast({ title: "Microfone bloqueado", description: e?.message ?? "Permita o acesso ao microfone.", variant: "destructive" });
    }
  };

  const handleStopRecord = () => {
    if (!recording) return;
    if (recTimerRef.current) { clearInterval(recTimerRef.current); recTimerRef.current = null; }
    setRecording(false);
    try { mediaRecorderRef.current?.stop(); } catch { /* ignore */ }
  };

  const renderSenderLabel = (m: Msg) => {
    if (m.role === "user") return client?.client_name || "Cliente";
    if (m.role === "assistant") return "IA";
    if (m.role === "operator") {
      const login = m.metadata?.operator_login || m.metadata?.operator_name || "OPERADOR";
      return `Meta App: ${login}`;
    }
    return m.role;
  };

  // Agrupa por dia
  const grouped = useMemo(() => {
    const out: Array<{ day: string; items: Msg[] }> = [];
    let lastDay = "";
    for (const m of messages) {
      const d = formatDay(m.created_at);
      if (d !== lastDay) {
        out.push({ day: d, items: [] });
        lastDay = d;
      }
      out[out.length - 1].items.push(m);
    }
    return out;
  }, [messages]);

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-xl flex flex-col p-0 bg-slate-950 border-l border-white/10"
      >
        <SheetHeader className="px-5 pt-5 pb-3 border-b border-white/10">
          <SheetTitle className="text-slate-100 text-base">
            Interação com Cliente:{" "}
            <span className="text-k2-cyan">
              {client?.client_name || "—"}
            </span>{" "}
            · IA Chatbot
          </SheetTitle>
          <SheetDescription className="text-xs text-slate-400">
            Histórico completo da conversa entre a IA, o cliente e operadores humanos.
            Mensagens enviadas aqui vão direto pela Meta API.
          </SheetDescription>
          <div className="pt-2">
            <Button
              size="sm"
              variant="outline"
              onClick={handleBlacklist}
              disabled={blacklisting}
              className="gap-2 border-rose-500/30 text-rose-300 hover:text-rose-200 hover:bg-rose-500/10"
            >
              {blacklisting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldOff className="h-4 w-4" />}
              Adicionar à blacklist
            </Button>
          </div>
        </SheetHeader>

        {/* Conversa */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto px-5 py-4 space-y-3 bg-slate-950"
        >
          {loading && (
            <div className="flex items-center justify-center py-10 text-slate-400">
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              Carregando histórico...
            </div>
          )}
          {!loading && error && (
            <div className="flex items-center gap-2 text-destructive text-sm bg-destructive/10 border border-destructive/40 rounded-lg p-3">
              <AlertCircle className="w-4 h-4" />
              {error}
            </div>
          )}
          {!loading && !error && messages.length === 0 && (
            <div className="text-center text-slate-500 text-sm py-10">
              Nenhuma mensagem registrada ainda para este cliente.
            </div>
          )}

          {grouped.map((g) => (
            <div key={g.day} className="space-y-2">
              <div className="flex justify-center">
                <Badge variant="outline" className="text-[10px] border-white/10 text-slate-400">
                  {g.day}
                </Badge>
              </div>
              {g.items.map((m) => {
                const isUser = m.role === "user";
                const isAssistant = m.role === "assistant";
                const isOperator = m.role === "operator";
                return (
                  <div
                    key={m.id}
                    className={cn(
                      "flex gap-2",
                      isUser ? "justify-start" : "justify-end",
                    )}
                  >
                    {isUser && (
                      <div className="w-7 h-7 rounded-full bg-slate-800 border border-white/10 flex items-center justify-center shrink-0">
                        <User className="w-3.5 h-3.5 text-slate-300" />
                      </div>
                    )}
                    <div
                      className={cn(
                        "max-w-[75%] rounded-2xl px-3 py-2 text-sm shadow-sm border",
                        isUser &&
                          "bg-slate-800/80 border-white/10 text-slate-100 rounded-bl-sm",
                        isAssistant &&
                          "bg-k2-cyan/15 border-k2-cyan/30 text-slate-100 rounded-br-sm",
                        isOperator &&
                          "bg-amber-500/15 border-amber-400/40 text-amber-50 rounded-br-sm",
                      )}
                    >
                      <div className="flex items-center gap-1.5 mb-0.5 text-[10px] uppercase tracking-wide opacity-80">
                        <span className="font-semibold">
                          [{renderSenderLabel(m)}]
                        </span>
                        <span>· {formatTime(m.created_at)}</span>
                        {m.status === "failed" && (
                          <span className="text-destructive">· falhou</span>
                        )}
                      </div>
                      <div className="whitespace-pre-wrap break-words space-y-1">
                        {(() => {
                          const mediaId = m.metadata?.raw?.audio?.id;
                          const isAudio = m.metadata?.message_type === "audio" || !!mediaId;
                          if (isAudio && mediaId) {
                            return <WhatsAppAudioPlayer mediaId={mediaId} />;
                          }
                          if (m.metadata?.media_type === "audio" && m.metadata?.media_url) {
                            return <audio controls src={m.metadata.media_url} className="max-w-full" style={{ height: 32 }} />;
                          }
                          if (isOperator) {
                            return <span><span className="opacity-70">(Acao:)</span> {m.content}</span>;
                          }
                          return m.content;
                        })()}
                      </div>
                    </div>
                    {isAssistant && (
                      <div className="w-7 h-7 rounded-full bg-k2-cyan/20 border border-k2-cyan/40 flex items-center justify-center shrink-0">
                        <Bot className="w-3.5 h-3.5 text-k2-cyan" />
                      </div>
                    )}
                    {isOperator && (
                      <div className="w-7 h-7 rounded-full bg-amber-500/20 border border-amber-400/40 flex items-center justify-center shrink-0">
                        <Headset className="w-3.5 h-3.5 text-amber-300" />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        {/* Input */}
        <div className="border-t border-white/10 p-3 bg-slate-900/60">
          <div className="flex items-end gap-2">
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
        {/* Input */}
        <div className="border-t border-white/10 p-3 bg-slate-900/60">
          <div className="flex items-end gap-2">
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="Digitar mensagem para enviar via Meta API..."
              className="min-h-[60px] max-h-[160px] bg-slate-950 border-white/10 text-slate-100 resize-none"
              disabled={sending || recording || sendingAudio}
            />
            <Button
              type="button"
              variant={recording ? "destructive" : "outline"}
              onClick={recording ? handleStopRecord : handleStartRecord}
              disabled={sending || sendingAudio}
              title={recording ? "Parar e enviar áudio" : "Gravar áudio"}
              className="h-[60px] w-12 shrink-0"
            >
              {sendingAudio ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : recording ? (
                <Square className="w-4 h-4" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </Button>
            <Button
              onClick={handleSend}
              disabled={sending || !input.trim() || recording || sendingAudio}
              className="h-[60px] bg-gradient-to-r from-k2-cyan to-cyan-600 hover:from-cyan-400 hover:to-cyan-500 text-slate-900 font-medium"
            >
              {sending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <Send className="w-4 h-4 mr-1" /> Enviar
                </>
              )}
            </Button>
          </div>
          <p className="text-[10px] text-slate-500 mt-1.5">
            {recording
              ? `Gravando áudio… ${String(Math.floor(recSeconds / 60)).padStart(2, "0")}:${String(recSeconds % 60).padStart(2, "0")} — toque no quadrado para enviar.`
              : "Mensagens livres só são entregues dentro da janela de 24h da última resposta do cliente (regra Meta)."}
          </p>
        </div>
      </SheetContent>
    </Sheet>
  );
}

export default WinbackClientInteractionModal;
