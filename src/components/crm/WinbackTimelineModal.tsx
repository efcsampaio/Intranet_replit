import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { toast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { cn } from "@/lib/utils";
import {
  Loader2, MessageCircle, Trophy, XCircle, Send, Bot, User,
  CheckCircle2, AlertCircle, Sparkles, RefreshCw, History, Phone, ImageIcon, ArrowLeft,
  Check, CheckCheck, AlertTriangle,
} from "lucide-react";
import { StatusWinback, WINBACK_STATUS_META } from "./AdminChurnCampaign";
import { WhatsAppAudioPlayer } from "./WhatsAppAudioPlayer";

interface CampaignLite {
  id: string;
  client_name: string;
  phone: string;
  city: string | null;
  old_plan_name: string | null;
  cancellation_date: string;
  status_winback: StatusWinback;
  total_tentativas: number;
  ultimo_contato_em: string | null;
  conversation_id: string | null;
}

interface OutreachLogRow {
  id: string;
  triggered_at: string;
  ended_at: string | null;
  summary: string | null;
  client_response_summary: string | null;
  message_count: number | null;
  engagement_level: string | null;
  sentiment_with_k2: string | null;
  return_probability: number | null;
  return_window: string | null;
  next_contact_reason: string | null;
  next_contact_suggested_at: string | null;
  generated_by: string;
  ai_model: string | null;
  review_notes: string | null;
}

interface IxcCheckResult {
  loading: boolean;
  hasActiveContract: boolean | null;
  contracts: Array<{ id: string; status: string; status_internet: string; data_ativacao: string | null; plano_velocidade: string | null }>;
  error?: string;
}

interface Props {
  campaign: CampaignLite | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdated: () => void;
  ixcClientId?: string | null;
  onBack?: () => void;
}

interface WhatsappMsg {
  id: string;
  role: string;
  content: string;
  created_at: string;
  metadata?: any;
  status?: string | null;
  delivered_at?: string | null;
  read_at?: string | null;
  failed_at?: string | null;
}

// Bucket bot-marketing é privado; fallback aponta para o path no bucket (gerado em runtime via signed URL).
const PLANOS_FOLDER_PATH = "folder-planos-condominios-2026.jpeg";

function extractBotMarketingPath(url: string): string | null {
  if (!url) return null;
  if (url.includes("/bot-marketing/")) {
    return url.split("/bot-marketing/")[1].split("?")[0];
  }
  // path puro armazenado em file_url
  if (!url.startsWith("http")) return url.replace(/^\/+/, "");
  return null;
}

function extractAttachment(m: WhatsappMsg): { url: string; label: string } | null {
  const md = m.metadata;
  if (!md) return null;
  if (md.message_type === "audio" || md.media_type === "audio" || md.raw?.type === "audio") return null;
  // Mensagem de mídia recebida do cliente
  if (md.media_url) return { url: md.media_url, label: "Mídia" };
  // Tool call de envio de material de marketing pela Elis
  const calls = Array.isArray(md.tool_calls) ? md.tool_calls : [];
  const sent = calls.find((c: any) => c?.name === "send_marketing_material" && c?.ok);
  if (sent) {
    const url = sent.result?.file_url || sent.file_url || PLANOS_FOLDER_PATH;
    const title = sent.result?.title || sent.args?.title || "Folder de planos K2";
    return { url, label: title };
  }
  return null;
}

function MarketingAttachment({ url, label }: { url: string; label: string }) {
  const [resolved, setResolved] = useState<string>(url.startsWith("http") && !url.includes("/bot-marketing/") ? url : "");
  useEffect(() => {
    const path = extractBotMarketingPath(url);
    if (!path) { setResolved(url); return; }
    let cancelled = false;
    supabase.storage.from("bot-marketing").createSignedUrl(path, 60 * 60).then(({ data }) => {
      if (!cancelled && data?.signedUrl) setResolved(data.signedUrl);
    });
    return () => { cancelled = true; };
  }, [url]);
  if (!resolved) {
    return (
      <div className="mt-2 rounded-lg border border-white/10 bg-slate-950/40 px-2 py-1 text-[10px] text-slate-400 flex items-center gap-1">
        <ImageIcon className="w-3 h-3 text-k2-cyan" /> Carregando {label}...
      </div>
    );
  }
  return (
    <a href={resolved} target="_blank" rel="noreferrer" className="mt-2 block rounded-lg overflow-hidden border border-white/10 bg-slate-950/40 hover:border-k2-cyan/40 transition">
      <img src={resolved} alt={label} className="w-full max-h-60 object-cover" loading="lazy" />
      <div className="px-2 py-1 text-[10px] text-slate-300 flex items-center gap-1">
        <ImageIcon className="w-3 h-3 text-k2-cyan" /> {label}
      </div>
    </a>
  );
}

function extractAudio(m: WhatsappMsg): { mediaId?: string; mediaUrl?: string; isAudio: boolean } {
  const md = m.metadata ?? {};
  const mediaId = md.raw?.audio?.id ?? md.raw?.voice?.id ?? md.audio?.id ?? md.voice?.id ?? md.media_id;
  const mediaUrl = md.media_type === "audio" ? md.media_url : undefined;
  const isAudio =
    md.message_type === "audio" ||
    md.media_type === "audio" ||
    md.raw?.type === "audio" ||
    !!mediaId ||
    String(m.content ?? "").trim().toLowerCase() === "[áudio]" ||
    String(m.content ?? "").trim().toLowerCase() === "[audio]";
  return { mediaId, mediaUrl, isAudio };
}

export function WinbackTimelineModal({ campaign, open, onOpenChange, onUpdated, ixcClientId, onBack }: Props) {
  const [logs, setLogs] = useState<OutreachLogRow[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [messages, setMessages] = useState<WhatsappMsg[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [note, setNote] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [ixcCheck, setIxcCheck] = useState<IxcCheckResult>({ loading: false, hasActiveContract: null, contracts: [] });

  const meta = campaign ? WINBACK_STATUS_META[campaign.status_winback] ?? WINBACK_STATUS_META.nao_acionado : null;

  // Carrega histórico de acionamentos + thread completa do WhatsApp
  useEffect(() => {
    if (!open || !campaign) return;
    let cancelled = false;
    setLoadingLogs(true);
    setLoadingMessages(true);
    setLogs([]);
    setMessages([]);
    setIxcCheck({ loading: false, hasActiveContract: null, contracts: [] });
    setNote("");

    (async () => {
      const { data, error } = await supabase
        .from("client_outreach_log")
        .select("id,triggered_at,ended_at,summary,client_response_summary,message_count,engagement_level,sentiment_with_k2,return_probability,return_window,next_contact_reason,next_contact_suggested_at,generated_by,ai_model,review_notes")
        .eq("phone", campaign.phone)
        .order("triggered_at", { ascending: false })
        .limit(50);
      if (cancelled) return;
      if (error) {
        toast({ title: "Erro ao carregar histórico", description: error.message, variant: "destructive" });
      } else {
        setLogs((data ?? []) as OutreachLogRow[]);
      }
      setLoadingLogs(false);
    })();

    // Carrega mensagens do WhatsApp da conversa vinculada
    (async () => {
      if (!campaign.conversation_id) {
        setLoadingMessages(false);
        return;
      }
      const { data, error } = await supabase
        .from("whatsapp_messages")
        .select("id,role,content,created_at,metadata,status,delivered_at,read_at,failed_at")
        .eq("conversation_id", campaign.conversation_id)
        .order("created_at", { ascending: true })
        .limit(200);
      if (cancelled) return;
      if (!error && data) setMessages(data as WhatsappMsg[]);
      setLoadingMessages(false);
    })();

    return () => { cancelled = true; };
  }, [open, campaign?.id]);

  // Verifica IXC automaticamente ao abrir (busca contrato ativo)
  const checkIxc = async () => {
    if (!campaign) return;
    setIxcCheck({ loading: true, hasActiveContract: null, contracts: [] });

    try {
      let clientId = ixcClientId;
      // Se não veio o id direto, tenta achar pelo telefone
      if (!clientId) {
        const { data: findData } = await supabase.functions.invoke("ixc-query", {
          body: { action: "find_client", whatsapp: campaign.phone },
        });
        if ((findData as any)?.ok && (findData as any)?.found) {
          clientId = String((findData as any).client.id);
        }
      }
      if (!clientId) {
        setIxcCheck({ loading: false, hasActiveContract: false, contracts: [], error: "Cliente não encontrado no IXC" });
        return;
      }

      const { data, error } = await supabase.functions.invoke("ixc-query", {
        body: { action: "get_contracts", client_id: clientId },
      });
      if (error || !(data as any)?.ok) {
        setIxcCheck({ loading: false, hasActiveContract: null, contracts: [], error: error?.message || (data as any)?.error || "Falha na consulta" });
        return;
      }
      const contracts = ((data as any).contracts ?? []) as IxcCheckResult["contracts"];
      // Considera ativo: status A (ativo) e status_internet A
      const active = contracts.filter((c) => (c.status === "A" || c.status_internet === "A"));
      setIxcCheck({ loading: false, hasActiveContract: active.length > 0, contracts: active.length > 0 ? active : contracts });
    } catch (e: any) {
      setIxcCheck({ loading: false, hasActiveContract: null, contracts: [], error: e?.message ?? "Erro inesperado" });
    }
  };

  // Auto-check ao abrir (uma vez)
  useEffect(() => {
    if (open && campaign && ixcCheck.hasActiveContract === null && !ixcCheck.loading && !ixcCheck.error) {
      checkIxc();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, campaign?.id]);

  const updateStatus = async (newStatus: StatusWinback, origem: "manual" | "ixc_auto" = "manual") => {
    if (!campaign) return;
    setUpdatingStatus(true);
    const nowIso = new Date().toISOString();
    const patch: Record<string, any> = { status_winback: newStatus };
    if (newStatus === "recuperado") {
      patch.recuperado_em = nowIso;
      patch.recuperado_origem = origem;
      patch.status = "converted";
      patch.converted_at = nowIso;
    }
    const { error } = await supabase.from("churn_campaigns").update(patch as any).eq("id", campaign.id);
    setUpdatingStatus(false);
    if (error) {
      toast({ title: "Erro ao atualizar status", description: error.message, variant: "destructive" });
      return;
    }
    toast({
      title: newStatus === "recuperado" ? "Cliente recuperado 🎉" : "Status atualizado",
      description: origem === "ixc_auto" ? "Confirmado pelo IXC (contrato ativo)" : undefined,
    });
    onUpdated();
    onOpenChange(false);
  };

  const saveNote = async () => {
    if (!campaign || !note.trim()) return;
    setSavingNote(true);
    const { error } = await supabase.from("client_outreach_log").insert({
      ixc_client_id: ixcClientId ?? "manual",
      phone: campaign.phone,
      client_name: campaign.client_name,
      campaign_id: campaign.id,
      conversation_id: campaign.conversation_id,
      outreach_type: "winback",
      summary: note.trim(),
      review_notes: note.trim(),
      generated_by: "manual",
      next_contact_status: "pending_review",
    } as any);
    setSavingNote(false);
    if (error) {
      toast({ title: "Erro ao salvar nota", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Nota registrada na timeline ✅" });
    setNote("");
    // Recarrega os logs
    const { data } = await supabase
      .from("client_outreach_log")
      .select("id,triggered_at,ended_at,summary,client_response_summary,message_count,engagement_level,sentiment_with_k2,return_probability,return_window,next_contact_reason,next_contact_suggested_at,generated_by,ai_model,review_notes")
      .eq("phone", campaign.phone)
      .order("triggered_at", { ascending: false })
      .limit(50);
    setLogs((data ?? []) as OutreachLogRow[]);
  };

  if (!campaign || !meta) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto bg-slate-900 border-slate-700 text-slate-100">
        <DialogHeader>
          {onBack && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => { onOpenChange(false); onBack(); }}
              className="self-start h-7 px-2 text-xs text-slate-300 hover:text-k2-cyan -mb-1"
            >
              <ArrowLeft className="w-3 h-3 mr-1" /> Voltar para a campanha
            </Button>
          )}
          <DialogTitle className="flex items-center gap-2 flex-wrap">
            <span>{campaign.client_name}</span>
            <Badge className={cn("font-medium border text-[10px]", meta.cls)}>
              {campaign.status_winback === "recuperado" && "✓ "}{meta.label}
            </Badge>
          </DialogTitle>
          <DialogDescription className="text-slate-400 flex items-center gap-3 flex-wrap text-xs">
            <span className="inline-flex items-center gap-1"><Phone className="w-3 h-3" />{campaign.phone}</span>
            {campaign.city && <span>· {campaign.city}</span>}
            <span>· cancelou em {format(new Date(campaign.cancellation_date), "dd/MM/yy", { locale: ptBR })}</span>
            <span>· {campaign.total_tentativas} {campaign.total_tentativas === 1 ? "tentativa" : "tentativas"}</span>
          </DialogDescription>
        </DialogHeader>

        {/* Verificação IXC */}
        <div className="rounded-lg border border-white/10 bg-slate-950/60 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-200">
              <Sparkles className="w-4 h-4 text-k2-cyan" />
              Cliente já voltou para a base?
            </div>
            <Button size="sm" variant="ghost" onClick={checkIxc} disabled={ixcCheck.loading} className="h-7 text-xs text-slate-300 hover:text-k2-cyan">
              {ixcCheck.loading ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <RefreshCw className="w-3 h-3 mr-1" />}
              Reverificar
            </Button>
          </div>
          {ixcCheck.loading ? (
            <p className="text-xs text-slate-400 flex items-center gap-2"><Loader2 className="w-3 h-3 animate-spin" /> Consultando IXC...</p>
          ) : ixcCheck.error ? (
            <p className="text-xs text-rose-300 flex items-center gap-2"><AlertCircle className="w-3 h-3" /> {ixcCheck.error}</p>
          ) : ixcCheck.hasActiveContract === true ? (
            <div className="space-y-2">
              <p className="text-xs text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="w-3 h-3" /> Contrato ativo encontrado no IXC — cliente já foi recuperado.
              </p>
              {ixcCheck.contracts.map((c) => (
                <div key={c.id} className="text-[11px] text-slate-300 bg-slate-900/60 border border-emerald-500/20 rounded px-2 py-1">
                  Contrato #{c.id} · {c.plano_velocidade ?? "—"} · ativado em {c.data_ativacao ? format(new Date(c.data_ativacao), "dd/MM/yy", { locale: ptBR }) : "—"}
                </div>
              ))}
              {campaign.status_winback !== "recuperado" && (
                <Button size="sm" onClick={() => updateStatus("recuperado", "ixc_auto")} disabled={updatingStatus} className="bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/30">
                  <Trophy className="w-3 h-3 mr-1" /> Marcar como recuperado (IXC)
                </Button>
              )}
            </div>
          ) : ixcCheck.hasActiveContract === false ? (
            <p className="text-xs text-slate-400">No momento este cliente ainda não tem contrato ativo.</p>
          ) : null}
        </div>

        {/* Conversa WhatsApp (Elis ↔ cliente) */}
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-sm font-medium text-slate-200">
            <MessageCircle className="w-4 h-4 text-k2-cyan" />
            Conversa no WhatsApp ({messages.length})
          </div>
          {loadingMessages ? (
            <p className="text-xs text-slate-400 flex items-center gap-2"><Loader2 className="w-3 h-3 animate-spin" /> Carregando mensagens...</p>
          ) : messages.length === 0 ? (
            <div className="rounded-lg border border-dashed border-white/10 bg-white/[0.02] p-4 text-center">
              <p className="text-xs text-slate-500">Nenhuma mensagem trocada ainda.</p>
            </div>
          ) : (
            <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3 space-y-2 max-h-[360px] overflow-y-auto">
              {messages.map((m) => {
                const isClient = m.role === "user";
                const attach = extractAttachment(m);
                const audio = extractAudio(m);
                return (
                  <div key={m.id} className={cn("flex", isClient ? "justify-start" : "justify-end")}>
                    <div className={cn(
                      "max-w-[80%] rounded-2xl px-3 py-2 text-xs whitespace-pre-wrap leading-relaxed border",
                      isClient
                        ? "bg-slate-800/70 border-white/10 text-slate-100 rounded-tl-sm"
                        : "bg-k2-cyan/15 border-k2-cyan/30 text-slate-100 rounded-tr-sm",
                    )}>
                      <div className="flex items-center gap-1 mb-1 opacity-70">
                        {isClient
                          ? <><User className="w-3 h-3" /><span className="text-[10px] font-medium">Cliente</span></>
                          : <><Bot className="w-3 h-3 text-k2-cyan" /><span className="text-[10px] font-medium text-k2-cyan">Elis</span></>
                        }
                        <span className="text-[10px] text-slate-500 ml-auto flex items-center gap-1">
                          {format(new Date(m.created_at), "dd/MM HH:mm", { locale: ptBR })}
                          {!isClient && (() => {
                            const st = m.status;
                            if (st === "read") return <CheckCheck className="w-3 h-3 text-sky-400" aria-label="Lida" />;
                            if (st === "delivered") return <CheckCheck className="w-3 h-3 text-slate-400" aria-label="Entregue" />;
                            if (st === "failed") return <AlertTriangle className="w-3 h-3 text-destructive" aria-label="Falhou" />;
                            if (st === "sent" || (!st && m.metadata?.evolution_ok !== false)) return <Check className="w-3 h-3 text-slate-500" aria-label="Enviada" />;
                            return null;
                          })()}
                        </span>
                      </div>
                      {audio.isAudio ? (
                        audio.mediaId ? (
                          <WhatsAppAudioPlayer mediaId={audio.mediaId} />
                        ) : audio.mediaUrl ? (
                          <audio controls src={audio.mediaUrl} className="max-w-full" style={{ height: 32 }} />
                        ) : (
                          <span className="text-slate-300">Áudio indisponível</span>
                        )
                      ) : (
                        m.content
                      )}
                      {attach && (
                        <a href={attach.url} target="_blank" rel="noreferrer" className="mt-2 block rounded-lg overflow-hidden border border-white/10 bg-slate-950/40 hover:border-k2-cyan/40 transition">
                          <img src={attach.url} alt={attach.label} className="w-full max-h-60 object-cover" loading="lazy" />
                          <div className="px-2 py-1 text-[10px] text-slate-300 flex items-center gap-1">
                            <ImageIcon className="w-3 h-3 text-k2-cyan" /> {attach.label}
                          </div>
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Timeline */}
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-sm font-medium text-slate-200">
            <History className="w-4 h-4 text-k2-cyan" />
            Histórico de acionamentos ({logs.length})
          </div>
          {loadingLogs ? (
            <p className="text-xs text-slate-400 flex items-center gap-2"><Loader2 className="w-3 h-3 animate-spin" /> Carregando...</p>
          ) : logs.length === 0 ? (
            <div className="rounded-lg border border-dashed border-white/10 bg-white/[0.02] p-4 text-center">
              <p className="text-xs text-slate-500">Nenhum registro detalhado ainda. As próximas conversas com a Elis serão registradas aqui automaticamente.</p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[280px] overflow-y-auto pr-1">
              {logs.map((log) => {
                const isManual = log.generated_by === "manual";
                return (
                  <div key={log.id} className={cn(
                    "rounded-lg border p-2.5 text-xs space-y-1",
                    isManual ? "border-amber-500/20 bg-amber-500/5" : "border-white/10 bg-slate-900/40",
                  )}>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        {isManual ? <User className="w-3 h-3 text-amber-400" /> : <Bot className="w-3 h-3 text-k2-cyan" />}
                        <span className="font-medium text-slate-200">{isManual ? "Nota de atendimento" : "Acionamento IA"}</span>
                        {log.sentiment_with_k2 && (
                          <Badge className="bg-slate-800/60 border border-white/10 text-slate-300 text-[9px]">{log.sentiment_with_k2}</Badge>
                        )}
                        {log.engagement_level && (
                          <Badge className="bg-slate-800/60 border border-white/10 text-slate-300 text-[9px]">Engajamento: {log.engagement_level}</Badge>
                        )}
                        {log.return_probability !== null && log.return_probability !== undefined && (
                          <Badge className="bg-k2-cyan/10 border border-k2-cyan/30 text-k2-cyan text-[9px]">
                            Probabilidade de retorno: {log.return_probability}%
                          </Badge>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-500">
                        {format(new Date(log.triggered_at), "dd/MM/yy HH:mm", { locale: ptBR })}
                      </span>
                    </div>
                    {log.summary && <p className="text-slate-300 leading-relaxed">{log.summary}</p>}
                    {log.next_contact_reason && (
                      <p className="text-[11px] text-slate-400">→ próxima ação: {log.next_contact_reason}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <Separator className="bg-white/10" />

        {/* Adicionar nota manual */}
        <div className="space-y-2">
          <label className="text-sm font-medium text-slate-200 flex items-center gap-2">
            <MessageCircle className="w-4 h-4 text-k2-cyan" /> Adicionar nota manual
          </label>
          <Textarea
            placeholder="Ex: Cliente disse que vai pensar até sexta. Pediu pra ligar de manhã."
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            className="bg-slate-950/60 border-white/10 text-slate-100 placeholder:text-slate-500 text-sm"
          />
          <div className="flex justify-end">
            <Button size="sm" onClick={saveNote} disabled={savingNote || !note.trim()} className="bg-k2-cyan/20 border border-k2-cyan/40 text-k2-cyan hover:bg-k2-cyan/30">
              {savingNote ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Send className="w-3 h-3 mr-1" />}
              Salvar nota
            </Button>
          </div>
        </div>

        <Separator className="bg-white/10" />

        {/* Ações de status */}
        <div className="flex flex-wrap gap-2 justify-between">
          <Button
            variant="outline"
            size="sm"
            onClick={() => window.open(`https://wa.me/${campaign.phone.replace(/\D/g, "")}`, "_blank")}
            className="border-white/15 bg-slate-900/60 text-slate-200 hover:bg-white/5 hover:border-k2-cyan/30 hover:text-k2-cyan"
          >
            <MessageCircle className="w-3 h-3 mr-1" /> Abrir WhatsApp
          </Button>
          <div className="flex gap-2 flex-wrap">
            {campaign.status_winback !== "em_negociacao" && campaign.status_winback !== "recuperado" && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => updateStatus("em_negociacao")}
                disabled={updatingStatus}
                className="border-violet-500/30 text-violet-200 hover:bg-violet-500/10"
              >
                <MessageCircle className="w-3 h-3 mr-1" /> Em negociação
              </Button>
            )}
            {campaign.status_winback !== "sem_resposta" && campaign.status_winback !== "recuperado" && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => updateStatus("sem_resposta")}
                disabled={updatingStatus}
                className="border-slate-400/30 text-slate-300 hover:bg-slate-500/10"
              >
                <AlertCircle className="w-3 h-3 mr-1" /> Sem resposta
              </Button>
            )}
            {campaign.status_winback !== "sem_interesse" && campaign.status_winback !== "recuperado" && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => updateStatus("sem_interesse")}
                disabled={updatingStatus}
                className="border-rose-500/30 text-rose-300 hover:bg-rose-500/10"
              >
                <XCircle className="w-3 h-3 mr-1" /> Sem interesse
              </Button>
            )}
            {campaign.status_winback !== "recuperado" && (
              <Button
                size="sm"
                onClick={() => updateStatus("recuperado", "manual")}
                disabled={updatingStatus}
                className="bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/30"
              >
                <Trophy className="w-3 h-3 mr-1" /> Marcar recuperado
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
