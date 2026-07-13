import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Loader2, Bot, User, MessageCircle, UserCheck, ArrowRightLeft, Send, Paperclip, Mic, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { renderTemplatePreview } from "@/lib/whatsappTemplatePreview";
import { ChatDayDivider } from "@/components/chat/ChatDayDivider";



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
  /** Ações de supervisor renderizadas abaixo do header (ex.: Atender/Transferir vindo do K2Talks). */
  headerActions?: React.ReactNode;
  /** Habilita composer (texto + anexo + áudio) quando o usuário é o responsável. */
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

export default function ConversaModal({ open, onOpenChange, phone, clientName, retencaoId, onHandoff, headerActions, canCompose }: Props) {
  const { user } = useAuth();
  const canHandoff = !!retencaoId && !!user && (user.roles?.includes("supervisor") || user.roles?.includes("admin"));
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [attendants, setAttendants] = useState<Attendant[]>([]);
  const [transferTo, setTransferTo] = useState<string>("");
  const [actionBusy, setActionBusy] = useState<"assume" | "transfer" | null>(null);

  // Composer (texto + anexo + áudio) — usado pela fila do K2Talks quando o atendente assumiu o chat.
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recChunksRef = useRef<BlobPart[]>([]);
  const recTimerRef = useRef<number | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const handleSendText = async () => {
    const text = draft.trim();
    if (!text || !phone) return;
    setSending(true);
    try {
      const { data, error } = await supabase.functions.invoke("whatsapp-operator-send", {
        body: { phone, text, client_name: clientName },
      });
      if (error || (data as any)?.error) {
        toast.error((data as any)?.message || (data as any)?.error || "Falha ao enviar.");
        return;
      }
      setDraft("");
      setReloadKey((k) => k + 1);
    } finally {
      setSending(false);
    }
  };

  const handleAttach = () => fileInputRef.current?.click();

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !phone) return;
    if (file.size > 16 * 1024 * 1024) { toast.error("Arquivo muito grande (máx 16 MB)."); return; }
    setUploading(true);
    try {
      const { data: { user: u } } = await supabase.auth.getUser();
      if (!u) { toast.error("Sessão expirada."); return; }
      const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
      const safe = file.name.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 60) || "anexo";
      const path = `${u.id}/${Date.now()}_${safe}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("whatsapp-attachments")
        .upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });
      if (upErr) { toast.error("Falha no upload."); return; }
      // Reaproveita o envio de áudio para qualquer mídia (a função aceita storage_path + mime).
      const { data, error } = await supabase.functions.invoke("whatsapp-operator-send-audio", {
        body: { phone, storage_path: path, mime_type: file.type || "application/octet-stream", client_name: clientName },
      });
      if (error || (data as any)?.error) {
        toast.error((data as any)?.message || (data as any)?.error || "Falha ao enviar anexo.");
        return;
      }
      toast.success("Anexo enviado.");
      setReloadKey((k) => k + 1);
    } finally { setUploading(false); }
  };

  const startRecord = async () => {
    if (recording || uploading) return;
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
        if (blob.size < 1500 || !phone) return;
        setUploading(true);
        try {
          const { data: { user: u } } = await supabase.auth.getUser();
          if (!u) return;
          const ext = type.includes("ogg") ? "ogg" : "webm";
          const path = `${u.id}/${Date.now()}_audio.${ext}`;
          const { error: upErr } = await supabase.storage
            .from("whatsapp-attachments")
            .upload(path, blob, { contentType: type, upsert: false });
          if (upErr) { toast.error("Falha no upload do áudio."); return; }
          const { data, error } = await supabase.functions.invoke("whatsapp-operator-send-audio", {
            body: { phone, storage_path: path, mime_type: type, client_name: clientName },
          });
          if (error || (data as any)?.error) {
            toast.error((data as any)?.message || (data as any)?.error || "Falha ao enviar áudio.");
            return;
          }
          toast.success("Áudio enviado.");
          setReloadKey((k) => k + 1);
        } finally { setUploading(false); }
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



  useEffect(() => {
    if (!open || !canHandoff) return;
    let cancelled = false;
    (async () => {
      // Carrega atendentes elegíveis: cobranca + supervisor (via user_roles e profiles.role).
      const [{ data: rolesRows }, { data: profileRows }] = await Promise.all([
        supabase.from("user_roles").select("user_id, role").in("role", ["cobranca", "supervisor"]),
        (supabase as any).from("profiles_public").select("user_id, name, role").in("role", ["cobranca", "supervisor"]),
      ]);
      if (cancelled) return;
      const byId = new Map<string, Attendant>();
      (profileRows ?? []).forEach((p: any) => {
        if (p.user_id) byId.set(p.user_id, { user_id: p.user_id, name: p.name, role: p.role });
      });
      (rolesRows ?? []).forEach((r: any) => {
        if (r.user_id && !byId.has(r.user_id)) {
          byId.set(r.user_id, { user_id: r.user_id, name: null, role: r.role });
        }
      });
      // Busca nomes faltantes
      const missing = Array.from(byId.values()).filter((a) => !a.name).map((a) => a.user_id);
      if (missing.length) {
        const { data: extra } = await (supabase as any)
          .from("profiles_public").select("user_id, name").in("user_id", missing);
        (extra ?? []).forEach((p: any) => {
          const cur = byId.get(p.user_id);
          if (cur) cur.name = p.name;
        });
      }
      setAttendants(Array.from(byId.values()).sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "")));
    })();
    return () => { cancelled = true; };
  }, [open, canHandoff]);

  async function runHandoff(assigneeId: string, mode: "assume" | "transfer") {
    if (!retencaoId || !assigneeId) return;
    setActionBusy(mode);
    try {
      const { data, error } = await supabase.functions.invoke("retencao-final-handoff", {
        body: { retencao_id: retencaoId, assignee_user_id: assigneeId },
      });
      if (error) throw error;
      if ((data as any)?.error) throw new Error((data as any).error);
      toast.success(mode === "assume" ? "Conversa assumida. Bot pausado." : "Conversa transferida.");
      onHandoff?.();
      onOpenChange(false);
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao atribuir conversa");
    } finally {
      setActionBusy(null);
    }
  }

  const messagesScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (loading) return;
    const el = messagesScrollRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
  }, [loading, messages.length, open]);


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
  }, [open, phone, reloadKey]);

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

        {headerActions && (
          <div className="flex flex-wrap gap-2 -mt-1 pb-1 border-b border-white/5 mb-1">{headerActions}</div>
        )}


        <div ref={messagesScrollRef} className="max-h-[60vh] overflow-y-auto space-y-3 pr-2">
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
            messages.map((m, idx) => {
              const isUser = m.role === "user" || m.role === "client";
              const prev = idx > 0 ? messages[idx - 1] : null;
              return (
                <div key={m.id}>
                  <ChatDayDivider currentIso={m.created_at} previousIso={prev?.created_at} />
                  <div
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
                      <div>{renderTemplatePreview(m.content)}</div>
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
                </div>
              );
            })}
        </div>

        {canCompose && phone && (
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
                    if (!sending && draft.trim()) handleSendText();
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
              <Button onClick={handleSendText} disabled={sending || !draft.trim() || recording}
                className="bg-k2-cyan hover:bg-k2-cyan/90 text-white">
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

        {canHandoff && (

          <div className="border-t border-white/10 pt-3 mt-2 space-y-2">
            <div className="text-xs uppercase tracking-wide text-slate-400 flex items-center gap-2">
              <Bot className="h-3.5 w-3.5" /> Bot Cecília — pausar e atribuir
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                disabled={!!actionBusy || !user}
                onClick={() => user && runHandoff(user.id, "assume")}
                className="bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/30"
              >
                {actionBusy === "assume"
                  ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                  : <UserCheck className="h-3.5 w-3.5 mr-1.5" />}
                Assumir conversa
              </Button>

              <div className="flex items-center gap-2 ml-auto">
                <Select value={transferTo} onValueChange={setTransferTo}>
                  <SelectTrigger className="h-8 w-56 bg-slate-900/60 border-white/10 text-sm">
                    <SelectValue placeholder="Transferir para…" />
                  </SelectTrigger>
                  <SelectContent>
                    {attendants.length === 0 && (
                      <div className="px-2 py-1.5 text-xs text-slate-400">Nenhum atendente disponível</div>
                    )}
                    {attendants.map((a) => (
                      <SelectItem key={a.user_id} value={a.user_id}>
                        {a.name ?? a.user_id.slice(0, 8)}
                        <span className="text-xs text-slate-400 ml-2">· {a.role}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  size="sm"
                  disabled={!transferTo || !!actionBusy}
                  onClick={() => runHandoff(transferTo, "transfer")}
                  className="bg-k2-cyan/20 border border-k2-cyan/40 text-k2-cyan hover:bg-k2-cyan/30 disabled:opacity-50"
                >
                  {actionBusy === "transfer"
                    ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                    : <ArrowRightLeft className="h-3.5 w-3.5 mr-1.5" />}
                  Transferir
                </Button>
              </div>
            </div>
            <p className="text-[11px] text-slate-500">
              Ao assumir ou transferir, o bot pausa imediatamente e o atendente recebe uma notificação.
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
