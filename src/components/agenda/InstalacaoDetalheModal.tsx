import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, AlertTriangle, Send, Mic, Square } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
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

const PERIODOS = ["Manhã", "Tarde", "Noite"];

export default function InstalacaoDetalheModal({ open, onOpenChange, row }: Props) {
  const qc = useQueryClient();
  const [loading, setLoading] = useState(false);
  const [logs, setLogs] = useState<LogItem[]>([]);

  // Tratativa de reagendamento
  const [nota, setNota] = useState("");
  const [modo, setModo] = useState<"mesmo_dia" | "outro_dia">("mesmo_dia");
  const [novoPeriodo, setNovoPeriodo] = useState<string>("");
  const [novaData, setNovaData] = useState<Date | undefined>();
  const [salvando, setSalvando] = useState(false);
  const [calOpen, setCalOpen] = useState(false);

  // Envio de texto livre via WhatsApp (janela 24h)
  const [waText, setWaText] = useState("");
  const [enviandoWa, setEnviandoWa] = useState(false);
  const [marcandoCaminho, setMarcandoCaminho] = useState(false);

  // Gravação de áudio
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [sendingAudio, setSendingAudio] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);

  async function uploadAndSendAudio(blob: Blob) {
    if (!row) return;
    try {
      setSendingAudio(true);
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
        { body: { phone: row.phone, storage_path: path, mime_type: blob.type, client_name: (row as any)?.cliente_nome ?? null } },
      );
      if (fnErr) throw fnErr;
      if ((data as any)?.error) throw new Error((data as any)?.message || (data as any)?.error);
      toast.success("Áudio enviado");
      await reloadLogs();
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao enviar áudio");
    } finally {
      setSendingAudio(false);
    }
  }

  async function handleStartRecord() {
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
      toast.error(e?.message ?? "Microfone bloqueado");
    }
  }

  function handleStopRecord() {
    if (!recording) return;
    if (recTimerRef.current) { clearInterval(recTimerRef.current); recTimerRef.current = null; }
    setRecording(false);
    try { mediaRecorderRef.current?.stop(); } catch { /* ignore */ }
  }


  // Notas internas (cliente sem resposta etc.)
  const [novaNota, setNovaNota] = useState("");
  const [salvandoNota, setSalvandoNota] = useState(false);
  const [notasAtuais, setNotasAtuais] = useState<string>("");

  async function adicionarNota() {
    if (!row || !novaNota.trim()) return;
    try {
      setSalvandoNota(true);
      const stamp = `[${new Date().toLocaleString("pt-BR")}] ${novaNota.trim()}`;
      const atualizado = notasAtuais ? `${notasAtuais}\n---\n${stamp}` : stamp;
      const { error } = await (supabase as any)
        .from("installation_contacts")
        .update({ internal_notes: atualizado })
        .eq("id", row.id);
      if (error) throw error;
      setNotasAtuais(atualizado);
      setNovaNota("");
      toast.success("Nota registrada");
      await qc.invalidateQueries({ queryKey: ["installation_contacts"] });
    } catch (e: any) {
      toast.error(`Falha ao salvar nota: ${e?.message ?? e}`);
    } finally {
      setSalvandoNota(false);
    }
  }


  async function marcarTecnicoACaminho() {
    if (!row) return;
    try {
      setMarcandoCaminho(true);
      const { error } = await (supabase as any)
        .from("installation_contacts")
        .update({ status_contato: "tecnico_a_caminho" })
        .eq("id", row.id);
      if (error) throw error;
      toast.success("Status atualizado — mensagem de deslocamento será enviada");
      await qc.invalidateQueries({ queryKey: ["installation_contacts"] });
      onOpenChange(false);
    } catch (e: any) {
      toast.error(`Falha ao atualizar: ${e?.message ?? e}`);
    } finally {
      setMarcandoCaminho(false);
    }
  }

  async function reloadLogs() {
    if (!row) return;
    const items: LogItem[] = [];
    const { data: insts } = await supabase
      .from("installation_contacts")
      .select("id, whatsapp_message, whatsapp_sent_at")
      .eq("os_id", row.os_id)
      .not("whatsapp_message", "is", null);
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
        .order("created_at", { ascending: false })
        .limit(80);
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
    items.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    setLogs(items);
  }

  async function enviarWhatsapp() {
    if (!row || !waText.trim()) return;
    try {
      setEnviandoWa(true);
      const { data, error } = await supabase.functions.invoke("agenda-instalacao-send-text", {
        body: { installation_id: row.id, text: waText.trim() },
      });
      if (error) throw error;
      if (!(data as any)?.ok) throw new Error((data as any)?.error ?? "falha no envio");
      setWaText("");
      toast.success("Mensagem enviada");
      await reloadLogs();
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao enviar");
    } finally {
      setEnviandoWa(false);
    }
  }

  const isReagendar = row?.status_contato === "reagendar";

  useEffect(() => {
    if (!open) return;
    setNota("");
    setModo("mesmo_dia");
    setNovoPeriodo((row as any)?.periodo ?? "");
    setNovaData(undefined);
    setWaText("");
    setNovaNota("");
    setNotasAtuais("");
    if (row) {
      (async () => {
        const { data } = await (supabase as any)
          .from("installation_contacts")
          .select("internal_notes")
          .eq("id", row.id)
          .maybeSingle();
        setNotasAtuais((data as any)?.internal_notes ?? "");
      })();
    }
  }, [open, row]);


  useEffect(() => {
    if (!open || !row) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLogs([]);

      const items: LogItem[] = [];

      const { data: insts } = await supabase
        .from("installation_contacts")
        .select("id, whatsapp_message, whatsapp_sent_at")
        .eq("os_id", row.os_id)
        .not("whatsapp_message", "is", null);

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
          .order("created_at", { ascending: false })
          .limit(80);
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

  const podeSalvar = useMemo(() => {
    if (!nota.trim()) return false;
    if (modo === "mesmo_dia") return !!novoPeriodo;
    return !!novaData && !!novoPeriodo;
  }, [nota, modo, novoPeriodo, novaData]);

  async function salvarTratativa() {
    if (!row || !podeSalvar) return;
    try {
      setSalvando(true);
      const noteStamp = `[${new Date().toLocaleString("pt-BR")}] ${nota.trim()}`;
      const novaReason = row.reschedule_reason
        ? `${row.reschedule_reason}\n---\n${noteStamp}`
        : noteStamp;

      const patch: Record<string, any> = {
        reschedule_reason: novaReason,
        status_contato: "confirmado",
        confirmed_at: new Date().toISOString(),
        periodo: novoPeriodo,
      };

      if (modo === "outro_dia" && novaData) {
        // Mantém hora original (caso exista) e troca a data
        const orig = new Date(row.scheduled_at);
        const novo = new Date(novaData);
        novo.setHours(orig.getHours(), orig.getMinutes(), 0, 0);
        patch.scheduled_at = novo.toISOString();
        patch.rescheduled_at = new Date().toISOString();
        if (!(row as any).original_scheduled_at) {
          patch.original_scheduled_at = row.scheduled_at;
        }
      }


      const { error } = await (supabase as any)
        .from("installation_contacts")
        .update(patch)
        .eq("id", row.id);
      if (error) throw error;

      toast.success("Tratativa registrada — cliente confirmado");
      await qc.invalidateQueries({ queryKey: ["installation_contacts"] });
      onOpenChange(false);
    } catch (e: any) {
      toast.error(`Falha ao salvar: ${e?.message ?? e}`);
    } finally {
      setSalvando(false);
    }
  }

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
      <DialogContent className="max-w-[640px] bg-slate-950 border-white/10 text-slate-100 backdrop-blur">
        <DialogHeader>
          <DialogTitle>Detalhes da instalação</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
          <section className="grid grid-cols-2 gap-3 rounded-lg border border-white/10 bg-white/[0.03] p-3">
            <Field label="OS" value={row.os_id} />
            <Field label="Cliente" value={row.client_name} />
            <Field label="Telefone" value={row.phone} />
            <Field
              label="Endereço"
              value={[
                [row.endereco, row.numero].filter(Boolean).join(", "),
                row.bairro,
                row.city,
              ]
                .filter(Boolean)
                .join(" - ")}
            />
            <Field label="Técnico" value={row.tecnico_name} />
            <Field label="Data" value={dataFmt} />
            <Field label="Período" value={periodo} />
            <Field label="Status" value={row.status_contato} />
          </section>


          {row.status_contato !== "tecnico_a_caminho" && row.status_contato !== "reagendar" && (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={marcandoCaminho}
                onClick={marcarTecnicoACaminho}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-500/20 border border-amber-400/50 px-4 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/30 disabled:opacity-40 disabled:cursor-not-allowed"
                title="Dispara automaticamente a mensagem de técnico em deslocamento via WhatsApp"
              >
                {marcandoCaminho && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Marcar técnico em deslocamento
              </button>
            </div>
          )}

          {isReagendar && (
            <section className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 space-y-3">
              <div className="flex items-center gap-2 text-red-300 text-sm font-semibold">
                <AlertTriangle className="h-4 w-4" />
                Tratativa de reagendamento
              </div>

              <div>
                <label className="text-[11px] uppercase tracking-wider text-slate-400">
                  Nota da tratativa
                </label>
                <Textarea
                  value={nota}
                  onChange={(e) => setNota(e.target.value)}
                  placeholder="Ex.: Cliente pediu para mudar para o período da manhã. Confirmado por telefone."
                  className="mt-1 bg-slate-900/60 border-white/10 text-slate-100 min-h-[70px]"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setModo("mesmo_dia")}
                  className={`flex-1 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                    modo === "mesmo_dia"
                      ? "bg-cyan-500/20 border-cyan-400/60 text-cyan-300"
                      : "bg-white/5 border-white/10 text-slate-300 hover:bg-white/10"
                  }`}
                >
                  Mesmo dia / outro período
                </button>
                <button
                  type="button"
                  onClick={() => setModo("outro_dia")}
                  className={`flex-1 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                    modo === "outro_dia"
                      ? "bg-cyan-500/20 border-cyan-400/60 text-cyan-300"
                      : "bg-white/5 border-white/10 text-slate-300 hover:bg-white/10"
                  }`}
                >
                  Outro dia
                </button>
              </div>

              {modo === "outro_dia" && (
                <div>
                  <label className="text-[11px] uppercase tracking-wider text-slate-400">
                    Nova data
                  </label>
                  <Popover open={calOpen} onOpenChange={setCalOpen}>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className="mt-1 w-full text-left px-3 py-2 rounded-lg border border-white/10 bg-slate-900/60 text-sm text-slate-100"
                      >
                        {novaData
                          ? novaData.toLocaleDateString("pt-BR")
                          : "Selecionar data"}
                      </button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={novaData}
                        onSelect={(d) => {
                          setNovaData(d ?? undefined);
                          setCalOpen(false);
                        }}
                        initialFocus
                        className="p-3 pointer-events-auto"
                      />
                    </PopoverContent>
                  </Popover>
                </div>
              )}

              <div>
                <label className="text-[11px] uppercase tracking-wider text-slate-400">
                  {modo === "mesmo_dia" ? "Novo período" : "Período"}
                </label>
                <div className="mt-1 flex gap-2">
                  {PERIODOS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setNovoPeriodo(p)}
                      className={`flex-1 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                        novoPeriodo === p
                          ? "bg-emerald-500/20 border-emerald-400/60 text-emerald-300"
                          : "bg-white/5 border-white/10 text-slate-300 hover:bg-white/10"
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed">
                Ao salvar, o cliente passa para <b>Confirmado</b> (boas-vindas + confirmação na barra
                de progressão). Quando o técnico estiver em deslocamento, o cliente recebe a próxima
                mensagem automaticamente.
              </p>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!podeSalvar || salvando}
                  onClick={salvarTratativa}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-500/20 border border-emerald-400/50 px-4 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {salvando && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Salvar tratativa
                </button>
              </div>
            </section>
          )}

          <section className="rounded-lg border border-white/10 bg-white/[0.03] p-3 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Notas internas
              </h3>
              <span className="text-[10px] text-slate-500">
                Cliente sem resposta no bot/telefone, tentativas, observações
              </span>
            </div>

            {notasAtuais ? (
              <div className="rounded-md border border-white/10 bg-slate-900/60 p-2 max-h-[160px] overflow-y-auto whitespace-pre-wrap text-xs text-slate-200 leading-relaxed">
                {notasAtuais}
              </div>
            ) : (
              <div className="text-[11px] text-slate-500 italic">Sem notas registradas.</div>
            )}

            <Textarea
              value={novaNota}
              onChange={(e) => setNovaNota(e.target.value)}
              placeholder="Ex.: Tentativa 2 — ligação não atendida às 14h. WhatsApp sem resposta desde ontem."
              className="bg-slate-900/60 border-white/10 text-slate-100 min-h-[60px]"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={!novaNota.trim() || salvandoNota}
                onClick={adicionarNota}
                className="inline-flex items-center gap-2 rounded-lg bg-cyan-500/20 border border-cyan-400/50 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/30 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {salvandoNota && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Adicionar nota
              </button>
            </div>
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

            {isReagendar && (
              <div className="mt-3 rounded-lg border border-white/10 bg-[#0b141a] p-2">
                <div className="flex items-end gap-2">
                  <Textarea
                    value={waText}
                    onChange={(e) => setWaText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        enviarWhatsapp();
                      }
                    }}
                    placeholder="Mensagem para o cliente via WhatsApp…"
                    className="bg-slate-900/60 border-white/10 text-slate-100 min-h-[44px] max-h-[120px] resize-none"
                  />
                  <button
                    type="button"
                    onClick={recording ? handleStopRecord : handleStartRecord}
                    disabled={enviandoWa || sendingAudio}
                    title={recording ? "Parar e enviar áudio" : "Gravar áudio"}
                    className={`inline-flex items-center justify-center h-10 w-10 rounded-lg border disabled:opacity-40 disabled:cursor-not-allowed ${
                      recording
                        ? "bg-rose-500/20 border-rose-400/50 text-rose-300 hover:bg-rose-500/30"
                        : "bg-cyan-500/20 border-cyan-400/50 text-cyan-300 hover:bg-cyan-500/30"
                    }`}
                  >
                    {sendingAudio ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : recording ? (
                      <Square className="h-4 w-4" />
                    ) : (
                      <Mic className="h-4 w-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={enviarWhatsapp}
                    disabled={!waText.trim() || enviandoWa || recording || sendingAudio}
                    title="Enviar (Enter)"
                    className="inline-flex items-center justify-center h-10 w-10 rounded-lg bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {enviandoWa ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                  </button>
                </div>
                <p className="text-[10px] text-slate-500 mt-1.5 px-1">
                  {recording
                    ? `Gravando áudio… ${String(Math.floor(recSeconds / 60)).padStart(2, "0")}:${String(recSeconds % 60).padStart(2, "0")} — toque no quadrado para enviar.`
                    : "Texto livre só funciona dentro da janela de 24h após a última mensagem do cliente."}
                </p>
              </div>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
