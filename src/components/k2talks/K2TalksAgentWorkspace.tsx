import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search, Send, UserPlus, Loader2, MessageSquareDashed, User, Phone, Clock, UsersRound, CheckCircle2, ArrowRightLeft, MoveRight, Circle, Paperclip, Mic, X, Undo2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";

import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { K2CobMessageMedia } from "@/components/k2cob/K2CobMessageMedia";
import { WhatsAppStatusTicks } from "@/components/k2cob/WhatsAppStatusTicks";
import RecordingWaveform from "@/components/k2cob/RecordingWaveform";
import { BrowserMp3Recorder } from "@/lib/audio/mp3Recorder";
import { useK2CobPaidWatcher } from "@/hooks/useK2CobPaidWatcher";
import { ChatDayDivider } from "@/components/chat/ChatDayDivider";

type AgentStatus = "online" | "pausa" | "ausente";
const ONLINE_WINDOW_MS = 2 * 60 * 1000;
const HEARTBEAT_MS = 30 * 1000;
const STATUS_META: Record<AgentStatus, { label: string; dot: string; chip: string }> = {
  online: { label: "Online", dot: "text-emerald-400", chip: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40" },
  pausa: { label: "Em pausa", dot: "text-amber-400", chip: "bg-amber-500/15 text-amber-300 border-amber-500/40" },
  ausente: { label: "Ausente", dot: "text-slate-400", chip: "bg-slate-500/15 text-slate-300 border-slate-500/40" },
};

type Tab = "aguardando" | "meus" | "todos";
type Source = "k2cob" | "whatsapp";

interface QueueRow {
  key: string;
  name: string;
  conversations_table: string;
  color: string | null;
}

interface TalkConversation {
  id: string;
  source: Source;
  queue_key: string;
  queue_name: string;
  phone: string;
  client_name: string | null;
  status: string | null;
  assigned_to: string | null;
  assigned_at?: string | null;
  last_message_at: string | null;
  last_inbound_at?: string | null;
  unread_count: number;
  origem?: string | null;
  ixc_client_id?: string | null;
  ixc_contract_id?: string | null;
  payment_confirmed_at?: string | null;
  pix_sent_at?: string | null;
}

interface TalkMessage {
  id: string;
  direction: "inbound" | "outbound";
  body: string | null;
  created_at: string;
  status: string | null;
  error_detail?: string | null;
  media_url?: string | null;
  media_type?: string | null;
}

const supportedQueue = (q: QueueRow) =>
  q.conversations_table === "k2cob_conversations" ||
  q.conversations_table === "retencao_final_alvo" ||
  q.conversations_table === "whatsapp_conversations";

const queueFromK2Cob = (origem?: string | null) =>
  origem === "retencao_final" ? "retencao_final" : "k2cob";

const effectiveConversationTable = (q: QueueRow) =>
  q.conversations_table === "retencao_final_alvo" ? "k2cob_conversations" : q.conversations_table;

function normalizePhone(phone: string) {
  const digits = (phone || "").replace(/\D/g, "");
  return digits.startsWith("55") ? digits : `55${digits}`;
}

function normalizeSearchText(value?: string | null) {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function uniqueValues<T>(values: T[]) {
  return Array.from(new Set(values.filter(Boolean)));
}

function chunkArray<T>(values: T[], size = 80) {
  const chunks: T[][] = [];
  for (let i = 0; i < values.length; i += size) chunks.push(values.slice(i, i + size));
  return chunks;
}

function timeLabel(iso?: string | null) {
  if (!iso) return "—";
  const min = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 1) return "agora";
  if (min < 60) return `Na fila há ${min} min`;
  const h = Math.floor(min / 60);
  return `Na fila há ${h}h ${min % 60}min`;
}

export default function K2TalksAgentWorkspace({
  initialQueueKey,
  allowQueueFilter = false,
}: {
  initialQueueKey?: string;
  allowQueueFilter?: boolean;
}) {
  const { user } = useAuth();
  const [queues, setQueues] = useState<QueueRow[]>([]);
  const [allQueues, setAllQueues] = useState<QueueRow[]>([]);
  const [selectedQueue, setSelectedQueue] = useState(initialQueueKey || "all");
  const [conversations, setConversations] = useState<TalkConversation[]>([]);
  const [messages, setMessages] = useState<TalkMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [tab, setTab] = useState<Tab>("aguardando");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  const lastScrolledConvRef = useRef<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [agentsByQueue, setAgentsByQueue] = useState<Record<string, { user_id: string; name: string; status: "online" | "pausa" }[]>>({});
  const [allMembersByQueue, setAllMembersByQueue] = useState<Record<string, { user_id: string; name: string }[]>>({});
  const [onlineAgents, setOnlineAgents] = useState<{ user_id: string; name: string; queue_keys: string[]; status: "online" | "pausa" }[]>([]);
  const [presenceStatusById, setPresenceStatusById] = useState<Record<string, "online" | "pausa">>({});
  const [transferAgentId, setTransferAgentId] = useState<string>("");
  const [transferQueueKey, setTransferQueueKey] = useState<string>("");
  const [queueTransferOpen, setQueueTransferOpen] = useState(false);
  const [queueTransferAgentId, setQueueTransferAgentId] = useState<string>("");

  const [acting, setActing] = useState(false);
  const [closeDialogOpen, setCloseDialogOpen] = useState(false);
  const [closeOutcome, setCloseOutcome] = useState<"aguardando_pagamento" | "sucesso" | "sem_sucesso" | "vencemos" | "perdemos" | "parou_interagir">("sucesso");
  const [closeNote, setCloseNote] = useState("");
  const [closeKind, setCloseKind] = useState<"k2cob" | "comercial">("k2cob");
  const [closeClassificacao, setCloseClassificacao] = useState<"verde" | "amarelo" | "vermelho" | "none">("none");
  const [closeLossReason, setCloseLossReason] = useState<string>("none");
  const [uploading, setUploading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [recStream, setRecStream] = useState<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const micRecorderRef = useRef<BrowserMp3Recorder | null>(null);
  const recStreamRef = useRef<MediaStream | null>(null);
  const recTimerRef = useRef<number | null>(null);
  const [myStatus, setMyStatus] = useState<AgentStatus>("pausa");
  const myStatusRef = useRef<AgentStatus>("pausa");
  useEffect(() => { myStatusRef.current = myStatus; }, [myStatus]);

  const isManager = allowQueueFilter;

  useEffect(() => {
    setSelectedQueue(initialQueueKey || "all");
  }, [initialQueueKey]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      if (!user?.id) return;
      const { data: rawQueues } = await supabase
        .from("k2talks_queues" as any)
        .select("key,name,conversations_table,color,active")
        .eq("active", true)
        .order("name");

      const allSupported = (((rawQueues as any[]) ?? []) as QueueRow[]).filter(supportedQueue);
      let available = allSupported;
      if (!allowQueueFilter) {
        const { data: memberships } = await supabase
          .from("k2talks_queue_agents" as any)
          .select("queue_key")
          .eq("user_id", user.id)
          .eq("active", true);
        const memberKeys = new Set(((memberships as any[]) ?? []).map((m) => m.queue_key));
        available = available.filter((q) => memberKeys.has(q.key));
      }
      if (initialQueueKey) available = available.filter((q) => allowQueueFilter || q.key === initialQueueKey);
      if (!mounted) return;
      setQueues(available);
      setAllQueues(allSupported);
    })();
    return () => { mounted = false; };
  }, [user?.id, allowQueueFilter, initialQueueKey]);

  const selectedQueues = useMemo(() => {
    if (selectedQueue === "all") return queues;
    return queues.filter((q) => q.key === selectedQueue);
  }, [queues, selectedQueue]);

  const selectableQueues = allowQueueFilter ? queues : selectedQueues;

  const didInitialLoadRef = useRef(false);
  // Unread local p/ whatsapp_conversations (não há coluna persistida no DB).
  const waUnreadRef = useRef<Record<string, number>>({});
  const loadConversations = async (opts?: { silent?: boolean }) => {
    if (!user?.id || selectedQueues.length === 0) {
      setConversations([]);
      setLoading(false);
      return;
    }
    if (!opts?.silent && !didInitialLoadRef.current) setLoading(true);
    const queueByKey = new Map(queues.map((q) => [q.key, q]));
    const enabledKeys = new Set(selectedQueues.map((q) => q.key));
    const rows: TalkConversation[] = [];

    const needsK2Cob = selectedQueues.some((q) => q.conversations_table === "k2cob_conversations" || q.conversations_table === "retencao_final_alvo");
    if (needsK2Cob) {
      const { data } = await supabase
        .from("k2cob_conversations" as any)
        .select("*")
        .neq("status", "encerrada")
        .order("last_message_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .limit(500);
      ((data as any[]) ?? []).forEach((c) => {
        const key = queueFromK2Cob(c.origem);
        if (!enabledKeys.has(key)) return;
        rows.push({
          id: c.id,
          source: "k2cob",
          queue_key: key,
          queue_name: queueByKey.get(key)?.name ?? (key === "retencao_final" ? "Retenção Final" : "K2Cob"),
          phone: c.phone,
          client_name: c.client_name,
          status: c.status,
          assigned_to: c.assigned_to,
          assigned_at: c.assigned_at,
          last_message_at: c.last_message_at || c.created_at,
          last_inbound_at: c.last_inbound_at,
          unread_count: Number(c.unread_count ?? 0),
          origem: c.origem,
          ixc_client_id: c.ixc_client_id,
          ixc_contract_id: c.ixc_contract_id,
          payment_confirmed_at: c.payment_confirmed_at,
          pix_sent_at: c.pix_sent_at,
        });
      });
    }

    const whatsappKeys = selectedQueues
      .filter((q) => q.conversations_table === "whatsapp_conversations")
      .map((q) => q.key);
    const hasLembreteD1 = whatsappKeys.includes("lembrete_d1");
    if (hasLembreteD1) {
      const { data, error } = await (supabase.rpc as any)("lembrete_d1_em_atendimento_hoje", {});
      if (error) console.warn("K2Talks lembrete_d1 load failed", error.message);
      ((data as any[]) ?? []).forEach((c) => {
        rows.push({
          id: c.id,
          source: "whatsapp",
          queue_key: "lembrete_d1",
          queue_name: queueByKey.get("lembrete_d1")?.name ?? "Lembrete D-1",
          phone: c.phone,
          client_name: c.client_name ?? null,
          status: c.status,
          assigned_to: c.assigned_to,
          assigned_at: null,
          last_message_at: c.last_message_at,
          last_inbound_at: c.last_message_at,
          unread_count: 1,
        });
      });
    }

    const standardWhatsappKeys = whatsappKeys.filter((key) => key !== "lembrete_d1");
    if (standardWhatsappKeys.length > 0) {
      const { data, error } = await (supabase as any)
        .rpc("k2talks_list_whatsapp_conversations", { _queue_keys: standardWhatsappKeys, _limit: 1000 });
      if (error) console.warn("K2Talks whatsapp_conversations load failed", error.message);
      let wcRows = ((data as any[]) ?? []);

      // Renovação: só incluir conversas onde o cliente JÁ INTERAGIU (mensagem inbound).
      // Também calcula last_inbound_at e contagem inicial de "unread" (inbounds trailing
      // sem resposta do bot/operador) para acender o badge amarelo na lista.
      const inboundMetaByConv = new Map<
        string,
        { lastInboundAt: string | null; trailingInbound: number }
      >();
      const isRenovQueue = (k: string) => k === "renovacao" || k === "renov_ia";
      const renovacaoConvs = wcRows.filter((r) => isRenovQueue(r.queue_key));
      const renovacaoConvIds = uniqueValues(renovacaoConvs.map((r) => r.id));
      const renovacaoPhones = uniqueValues(renovacaoConvs.map((r) => r.phone).filter(Boolean) as string[]);


      // Cutoff por telefone = sent_at mais recente da campanha de renovação.
      // Inbounds anteriores a esse cutoff são de fluxos antigos (ex.: K2Cob) e
      // não devem qualificar a conversa para a fila de Renovação.
      const renovCutoffByPhone = new Map<string, string>();
      if (renovacaoPhones.length) {
        const outs = (
          await Promise.all(
            chunkArray(renovacaoPhones).map(async (chunk) => {
              const { data } = await (supabase as any)
                .from("renovacao_outreach")
                .select("phone,sent_at")
                .in("phone", chunk)
                .order("sent_at", { ascending: false });
              return (data as any[]) ?? [];
            }),
          )
        ).flat();
        ((outs as any[]) ?? []).forEach((o) => {
          if (o.phone && o.sent_at && !renovCutoffByPhone.has(o.phone)) {
            renovCutoffByPhone.set(o.phone, o.sent_at);
          }
        });
      }

      if (renovacaoConvIds.length) {
        const msgs = (
          await Promise.all(
            chunkArray(renovacaoConvIds, 60).map(async (chunk) => {
              const { data } = await (supabase as any)
                .from("whatsapp_messages")
                .select("conversation_id,role,created_at")
                .in("conversation_id", chunk)
                .order("created_at", { ascending: true });
              return (data as any[]) ?? [];
            }),
          )
        ).flat();
        const convPhone = new Map(renovacaoConvs.map((r) => [r.id, r.phone]));
        ((msgs as any[]) ?? []).forEach((m) => {
          const phoneForConv = convPhone.get(m.conversation_id);
          const cutoff = phoneForConv ? renovCutoffByPhone.get(phoneForConv) : null;
          // Mensagens anteriores ao disparo de renovação são de outro fluxo:
          // não contam como inbound da Renovação nem zeram o badge.
          if (cutoff && m.created_at < cutoff) return;
          const isInbound = m.role === "user" || m.role === "client";
          const entry =
            inboundMetaByConv.get(m.conversation_id) ?? {
              lastInboundAt: null,
              trailingInbound: 0,
            };
          if (isInbound) {
            entry.lastInboundAt = m.created_at;
            entry.trailingInbound += 1;
          } else {
            entry.trailingInbound = 0;
          }
          inboundMetaByConv.set(m.conversation_id, entry);
        });
        // Filtra: só conversas com pelo menos uma inbound POSTERIOR ao disparo
        wcRows = wcRows.filter((r) =>
          isRenovQueue(r.queue_key)
            ? inboundMetaByConv.get(r.id)?.lastInboundAt
            : true,
        );
      }


      const convIds = wcRows.map((r) => r.id);
      const phones = uniqueValues(wcRows.map((r) => r.phone).filter(Boolean) as string[]);
      const localPhones = uniqueValues(phones.map((p) => (p.startsWith("55") ? p.slice(2) : p)));
      const nameByConv = new Map<string, string>();
      const nameByPhone = new Map<string, string>();
      const nameByLocalPhone = new Map<string, string>();
      if (convIds.length) {
        const churn = (
          await Promise.all(
            chunkArray(convIds, 80).map(async (chunk) => {
              const { data } = await (supabase as any)
                .from("churn_campaigns")
                .select("conversation_id,phone,client_name")
                .in("conversation_id", chunk);
              return (data as any[]) ?? [];
            }),
          )
        ).flat();
        ((churn as any[]) ?? []).forEach((r) => {
          if (r.conversation_id && r.client_name) nameByConv.set(r.conversation_id, r.client_name);
          if (r.phone && r.client_name) nameByPhone.set(r.phone, r.client_name);
        });
      }
      if (phones.length) {
        const churnByPhone = (
          await Promise.all(
            chunkArray(phones).map(async (chunk) => {
              const { data } = await (supabase as any)
                .from("churn_campaigns")
                .select("phone,client_name")
                .in("phone", chunk);
              return (data as any[]) ?? [];
            }),
          )
        ).flat();
        ((churnByPhone as any[]) ?? []).forEach((r) => {
          if (r.phone && r.client_name && !nameByPhone.has(r.phone)) nameByPhone.set(r.phone, r.client_name);
        });
      }
      // Fila "agenda" (e qualquer outra) — nomes vêm de installation_contacts (sem 55).
      if (localPhones.length) {
        const contacts = (
          await Promise.all(
            chunkArray(localPhones).map(async (chunk) => {
              const { data } = await (supabase as any)
                .from("installation_contacts")
                .select("phone,client_name")
                .in("phone", chunk);
              return (data as any[]) ?? [];
            }),
          )
        ).flat();
        ((contacts as any[]) ?? []).forEach((c) => {
          if (c.phone && c.client_name) nameByLocalPhone.set(c.phone, c.client_name);
        });
      }
      // Renovação: nomes vêm de contratos_renovacao (sem 55) e, como fallback,
      // de renovacao_outreach → contratos_renovacao quando o telefone da conversa
      // diferir do cadastrado mas tiver sido alvo do disparo.
      if ((enabledKeys.has("renovacao") || enabledKeys.has("renov_ia")) && (localPhones.length || phones.length)) {
        const [rr, oo] = await Promise.all([
          Promise.all(
            chunkArray(localPhones).map(async (chunk) => {
              const { data } = await (supabase as any)
                .from("contratos_renovacao")
                .select("cliente_telefone,cliente_nome")
                .in("cliente_telefone", chunk);
              return (data as any[]) ?? [];
            }),
          ).then((parts) => parts.flat()),
          Promise.all(
            chunkArray(phones).map(async (chunk) => {
              const { data } = await (supabase as any)
                .from("renovacao_outreach")
                .select("phone,contratos_renovacao(cliente_nome)")
                .in("phone", chunk)
                .not("renovacao_id", "is", null);
              return (data as any[]) ?? [];
            }),
          ).then((parts) => parts.flat()),
        ]);
        ((rr as any[]) ?? []).forEach((r) => {
          if (r.cliente_telefone && r.cliente_nome && !nameByLocalPhone.has(r.cliente_telefone)) {
            nameByLocalPhone.set(r.cliente_telefone, r.cliente_nome);
          }
        });
        ((oo as any[]) ?? []).forEach((o: any) => {
          const nm = o.contratos_renovacao?.cliente_nome;
          if (o.phone && nm && !nameByPhone.has(o.phone)) nameByPhone.set(o.phone, nm);
        });
      }
      // Lembrete D-1 / Suporte HD1: nomes em lembrete_vencimento_alvo por telefone (com 55).
      if ((enabledKeys.has("lembrete_d1") || enabledKeys.has("suporte_hd1")) && phones.length) {
        const alvos = (
          await Promise.all(
            chunkArray(phones).map(async (chunk) => {
              const { data } = await (supabase as any)
                .from("lembrete_vencimento_alvo")
                .select("phone,client_name")
                .in("phone", chunk);
              return (data as any[]) ?? [];
            }),
          )
        ).flat();
        ((alvos as any[]) ?? []).forEach((a) => {
          if (a.phone && a.client_name && !nameByPhone.has(a.phone)) {
            nameByPhone.set(a.phone, a.client_name);
          }
        });
      }
      wcRows.forEach((c) => {
        const key = c.queue_key;
        if (!enabledKeys.has(key)) return;
        const local = c.phone?.startsWith("55") ? c.phone.slice(2) : c.phone;
        const inboundMeta = inboundMetaByConv.get(c.id);
        const initialUnread = inboundMeta?.trailingInbound ?? 0;
        const trackedUnread = waUnreadRef.current[c.id];
        rows.push({
          id: c.id,
          source: "whatsapp",
          queue_key: key,
          queue_name: queueByKey.get(key)?.name ?? key,
          phone: c.phone,
          client_name:
            nameByConv.get(c.id) ??
            nameByPhone.get(c.phone) ??
            nameByLocalPhone.get(local) ??
            null,
          status: c.human_handoff ? "handoff" : c.status,
          assigned_to: c.assigned_to,
          assigned_at: c.assigned_at,
          last_message_at: c.last_message_at,
          last_inbound_at: inboundMeta?.lastInboundAt ?? null,
          unread_count: trackedUnread != null ? trackedUnread : initialUnread,
        } as any);
      });

    }

    rows.sort((a, b) => {
      return new Date(b.last_message_at || 0).getTime() - new Date(a.last_message_at || 0).getTime();
    });
    setConversations(rows);
    setLoading(false);
    didInitialLoadRef.current = true;
  };

  useEffect(() => {
    didInitialLoadRef.current = false;
    loadConversations();
  }, [user?.id, selectedQueue, queues.length]);

  const openIdRef = useRef<string | null>(null);
  useEffect(() => { openIdRef.current = openId; }, [openId]);

  // Aplica nova mensagem inbound localmente: bumpa last_message_at (re-ordena ao topo)
  // e incrementa unread_count, exceto se o operador já está na tela da conversa.
  const applyInboundLocal = useCallback((convId: string, source: Source, createdAt: string | null) => {
    const ts = createdAt || new Date().toISOString();
    const isFocused =
      openIdRef.current === convId &&
      typeof document !== "undefined" &&
      document.visibilityState === "visible";
    setConversations((prev) => {
      const found = prev.find((c) => c.id === convId);
      if (!found) return prev;
      const nextUnread = isFocused ? 0 : (found.unread_count || 0) + 1;
      if (source === "whatsapp") {
        if (isFocused) delete waUnreadRef.current[convId];
        else waUnreadRef.current[convId] = nextUnread;
      }
      return prev.map((c) =>
        c.id === convId
          ? { ...c, last_message_at: ts, last_inbound_at: ts, unread_count: nextUnread }
          : c,
      );
    });
    return isFocused;
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleReload = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => loadConversations({ silent: true }), 800);
    };
    const channel = supabase
      .channel(`k2talks_workspace_${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes" as any, { event: "*", schema: "public", table: "k2cob_conversations" }, scheduleReload)
      .on("postgres_changes" as any, { event: "*", schema: "public", table: "whatsapp_conversations" }, scheduleReload)
      .on("postgres_changes" as any, { event: "INSERT", schema: "public", table: "k2cob_messages" }, (payload: any) => {
        const m = payload?.new || {};
        if (m.direction === "inbound" && m.conversation_id) {
          const focused = applyInboundLocal(m.conversation_id, "k2cob", m.created_at);
          if (focused) {
            supabase.from("k2cob_conversations" as any).update({ unread_count: 0 }).eq("id", m.conversation_id).then(() => {});
          }
        }
        scheduleReload();
      })
      .on("postgres_changes" as any, { event: "INSERT", schema: "public", table: "whatsapp_messages" }, (payload: any) => {
        const m = payload?.new || {};
        const isInbound = m.role === "user" || m.role === "client";
        if (isInbound && m.conversation_id) {
          applyInboundLocal(m.conversation_id, "whatsapp", m.created_at);
        }
        scheduleReload();
      })
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [user?.id, selectedQueue, queues.length, applyInboundLocal]);

  // Ao abrir uma conversa (ou voltar foco com ela aberta), zera o unread local e no DB (k2cob).
  useEffect(() => {
    if (!openId) return;
    const conv = conversations.find((c) => c.id === openId);
    if (!conv) return;
    const clearUnread = () => {
      delete waUnreadRef.current[conv.id];
      setConversations((prev) => prev.map((c) => (c.id === conv.id ? { ...c, unread_count: 0 } : c)));
      if (conv.source === "k2cob") {
        supabase.from("k2cob_conversations" as any).update({ unread_count: 0 }).eq("id", conv.id).then(() => {});
      }
    };
    clearUnread();
    const onVis = () => {
      if (document.visibilityState === "visible" && openIdRef.current === conv.id) {
        clearUnread();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);

  const aguardando = useMemo(() => conversations.filter((c) => !c.assigned_to || c.status === "aguardando"), [conversations]);
  const meus = useMemo(() => conversations.filter((c) => c.assigned_to === user?.id), [conversations, user?.id]);
  const todos = conversations;

  const visible = (tab === "aguardando" ? aguardando : tab === "meus" ? meus : todos)
    .filter((c) => {
      const s = normalizeSearchText(search);
      if (!s) return true;
      const phoneSearch = search.replace(/\D/g, "");
      return normalizeSearchText(c.client_name).includes(s) || (!!phoneSearch && normalizePhone(c.phone).includes(phoneSearch));
    })
    .slice()
    .sort((a, b) => new Date(b.last_message_at || 0).getTime() - new Date(a.last_message_at || 0).getTime());

  useEffect(() => {
    if (openId && visible.some((c) => c.id === openId)) return;
    setOpenId(visible[0]?.id ?? null);
  }, [visible, openId]);

  const openConv = conversations.find((c) => c.id === openId) ?? null;

  // Watcher: detecta pagamentos via IXC para conversas k2cob/retenção em atendimento
  // do agente atual; faz piscar em verde no card da fila.
  const watchedK2CobIds = useMemo(
    () => conversations
      .filter((c) => c.source === "k2cob" && c.assigned_to === user?.id && c.status !== "encerrada")
      .map((c) => c.id),
    [conversations, user?.id],
  );
  const { paidIds, clearPaid } = useK2CobPaidWatcher(watchedK2CobIds);

  const loadMessages = useCallback(async (conv: typeof openConv) => {
    if (!conv) {
      setMessages([]);
      return;
    }
    if (conv.source === "k2cob") {
      const { data } = await supabase
        .from("k2cob_messages" as any)
        .select("id,direction,body,created_at,wa_status,error_detail,media_url,media_type")
        .eq("conversation_id", conv.id)
        .order("created_at", { ascending: true })
        .limit(1000);
      setMessages(((data as any[]) ?? []).map((m) => ({
        id: m.id,
        direction: m.direction,
        body: m.body,
        created_at: m.created_at,
        status: m.wa_status,
        error_detail: m.error_detail,
        media_url: m.media_url,
        media_type: m.media_type,
      })));
    } else {
      const { data } = await (supabase as any)
        .from("whatsapp_messages")
        .select("id,role,content,created_at,status,error_detail,metadata")
        .eq("conversation_id", conv.id)
        .order("created_at", { ascending: true })
        .limit(1000);
      setMessages(((data as any[]) ?? []).map((m) => {
        const meta = (m.metadata ?? {}) as any;
        const raw = meta?.raw ?? {};
        // Tipo: tenta media_type explícito, depois infere do payload bruto da Meta
        let mtype: string | null = meta?.media_type ?? null;
        if (!mtype) {
          if (raw.image || raw.sticker) mtype = "image";
          else if (raw.audio || raw.voice) mtype = "audio";
          else if (raw.video) mtype = "video";
          else if (raw.document) mtype = "document";
        }
        return {
          id: m.id,
          direction: m.role === "user" || m.role === "client" ? "inbound" : "outbound",
          body: m.content,
          created_at: m.created_at,
          status: m.status,
          error_detail: m.error_detail,
          media_url: meta?.media_url ?? null,
          media_type: mtype,
        };
      }));
    }
  }, []);


  useEffect(() => {
    let mounted = true;
    (async () => {
      if (!openConv) {
        setMessages([]);
        return;
      }
      setLoadingMessages(true);
      await loadMessages(openConv);
      if (mounted) setLoadingMessages(false);
    })();
    return () => { mounted = false; };
  }, [openConv?.id, openConv?.source, loadMessages]);

  // Realtime: assina mensagens da conversa aberta para refletir envios/recebimentos sem precisar trocar de conversa.
  useEffect(() => {
    if (!openConv) return;
    const table = openConv.source === "k2cob" ? "k2cob_messages" : "whatsapp_messages";
    const channel = supabase
      .channel(`k2talks_msgs_${openConv.id}`)
      .on(
        "postgres_changes" as any,
        { event: "*", schema: "public", table, filter: `conversation_id=eq.${openConv.id}` },
        () => { loadMessages(openConv); },
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [openConv?.id, openConv?.source, loadMessages]);

  // Mantém o painel rolado para a última mensagem.
  // - Ao trocar de conversa: rola instantaneamente para o fim (jump).
  // - Ao chegar nova mensagem na conversa já aberta: rola suave para o fim.
  useEffect(() => {
    const el = messagesScrollRef.current;
    if (!el || loadingMessages) return;
    const convId = openConv?.id ?? null;
    const isNewConv = convId !== lastScrolledConvRef.current;
    lastScrolledConvRef.current = convId;
    // Usa rAF para garantir que o DOM já pintou as mensagens antes de medir.
    requestAnimationFrame(() => {
      el.scrollTo({ top: el.scrollHeight, behavior: isNewConv ? "auto" : "smooth" });
    });
  }, [openConv?.id, messages.length, loadingMessages]);

  const handleClaim = async () => {
    if (!openConv || !user?.id) return;
    setClaiming(true);
    try {
      if (openConv.source === "k2cob") {
        if (!openConv.assigned_to) {
          const { error } = await supabase.rpc("k2cob_claim" as any, { _conversation_id: openConv.id });
          if (error) throw error;
        } else {
          const { error } = await supabase.rpc("k2cob_transfer" as any, {
            _conversation_id: openConv.id,
            _to_user_id: user.id,
            _note: "Assumido no K2Talks.",
          });
          if (error) throw error;
        }
      } else {
        const { error } = await (supabase as any)
          .from("whatsapp_conversations")
          .update({ assigned_to: user.id, assigned_at: new Date().toISOString(), human_handoff: true, status: "handoff" })
          .eq("id", openConv.id);
        if (error) throw error;
      }
      toast.success("Atendimento atribuído a você.");
      setTab("meus");
      await loadConversations();
    } catch (e: any) {
      toast.error(e?.message || "Falha ao atender.");
    } finally {
      setClaiming(false);
    }
  };

  // Presence: ao logar, inicializa em "pausa" (preserva status existente se já houver) e mantém heartbeat
  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    (async () => {
      const { data: existing } = await supabase
        .from("k2cob_agent_presence" as any)
        .select("status")
        .eq("user_id", user.id)
        .maybeSingle();
      const rawStatus = ((existing as any)?.status as string) || "";
      const initial: AgentStatus = (rawStatus in STATUS_META ? rawStatus : "pausa") as AgentStatus;
      if (cancelled) return;
      setMyStatus(initial);
      myStatusRef.current = initial;
      await (supabase as any)
        .from("k2cob_agent_presence")
        .upsert(
          { user_id: user.id, status: initial, last_heartbeat: new Date().toISOString(), entered_at: new Date().toISOString() },
          { onConflict: "user_id" },
        );
    })();
    const tick = setInterval(async () => {
      await (supabase as any)
        .from("k2cob_agent_presence")
        .update({ status: myStatusRef.current, last_heartbeat: new Date().toISOString() })
        .eq("user_id", user.id);
    }, HEARTBEAT_MS);
    return () => { cancelled = true; clearInterval(tick); };
  }, [user?.id]);

  const updateMyStatus = async (next: AgentStatus) => {
    if (!user?.id) return;
    setMyStatus(next);
    myStatusRef.current = next;
    const { error } = await (supabase as any)
      .from("k2cob_agent_presence")
      .upsert(
        { user_id: user.id, status: next, last_heartbeat: new Date().toISOString() },
        { onConflict: "user_id" },
      );
    if (error) toast.error("Falha ao atualizar status.");
  };

  // Lista de agentes ONLINE/EM PAUSA para transferência (filtra por janela de heartbeat)
  // Usa allQueues (todas as filas suportadas) para que um agente que pertence a várias
  // filas apareça associado a TODAS elas — mesmo que o usuário atual não seja membro.
  useEffect(() => {
    if (!user?.id || allQueues.length === 0) return;
    let cancelled = false;
    const load = async () => {
      const sinceIso = new Date(Date.now() - ONLINE_WINDOW_MS).toISOString();
      const { data: presence } = await supabase
        .from("k2cob_agent_presence" as any)
        .select("user_id,status,last_heartbeat")
        .in("status", ["online", "pausa"])
        .gte("last_heartbeat", sinceIso);
      const presenceRows = ((presence as any[]) ?? []) as { user_id: string; status: "online" | "pausa" }[];
      const statusById: Record<string, "online" | "pausa"> = {};
      presenceRows.forEach((p) => { statusById[p.user_id] = p.status; });
      const activeIds = Object.keys(statusById);
      if (activeIds.length === 0) {
        if (!cancelled) { setOnlineAgents([]); setAgentsByQueue({}); setPresenceStatusById({}); }
        return;
      }
      // memberships em TODAS as filas suportadas (não só as do usuário atual),
      // para que o tag "queue_keys" reflita corretamente todas as filas do agente
      // e para que a transferência para outras filas liste os agentes corretos.
      const queueKeys = allQueues.map((q) => q.key);
      const { data: members } = await supabase
        .from("k2talks_queue_agents" as any)
        .select("queue_key,user_id")
        .in("user_id", activeIds)
        .in("queue_key", queueKeys)
        .eq("active", true);
      const { data: profs } = await supabase
        .from("profiles_public" as any)
        .select("user_id,name")
        .in("user_id", activeIds);
      const profMap = new Map(((profs as any[]) ?? []).map((p) => [p.user_id, p.name || p.user_id]));

      const queuesByUser: Record<string, string[]> = {};
      ((members as any[]) ?? []).forEach((m) => {
        (queuesByUser[m.user_id] ||= []).push(m.queue_key);
      });
      const list = activeIds.map((uid) => ({
        user_id: uid,
        name: (profMap.get(uid) as string) || uid,
        queue_keys: queuesByUser[uid] || [],
        status: statusById[uid],
      }));
      const byQueue: Record<string, { user_id: string; name: string; status: "online" | "pausa" }[]> = {};
      list.forEach((a) => {
        a.queue_keys.forEach((qk) => {
          (byQueue[qk] ||= []).push({ user_id: a.user_id, name: a.name, status: a.status });
        });
      });
      if (!cancelled) {
        setOnlineAgents(list);
        setAgentsByQueue(byQueue);
        setPresenceStatusById(statusById);
      }
    };
    load();
    const t = setInterval(load, 30000);
    return () => { cancelled = true; clearInterval(t); };
  }, [user?.id, allQueues.map((q) => q.key).join(",")]);

  // Lista de TODOS os agentes ativos por fila (online ou não) — usada no modal
  // "Transferir para outra fila" para permitir atribuir mesmo agentes offline.
  useEffect(() => {
    if (allQueues.length === 0) return;
    let cancelled = false;
    (async () => {
      const queueKeys = allQueues.map((q) => q.key);
      const { data: members } = await supabase
        .from("k2talks_queue_agents" as any)
        .select("queue_key,user_id")
        .in("queue_key", queueKeys)
        .eq("active", true);
      const userIds = Array.from(new Set(((members as any[]) ?? []).map((m) => m.user_id)));
      if (userIds.length === 0) {
        if (!cancelled) setAllMembersByQueue({});
        return;
      }
      const { data: profs } = await supabase
        .from("profiles_public" as any)
        .select("user_id,name")
        .in("user_id", userIds);
      const profMap = new Map(((profs as any[]) ?? []).map((p) => [p.user_id, p.name || p.user_id]));
      const byQueue: Record<string, { user_id: string; name: string }[]> = {};
      ((members as any[]) ?? []).forEach((m) => {
        (byQueue[m.queue_key] ||= []).push({ user_id: m.user_id, name: (profMap.get(m.user_id) as string) || m.user_id });
      });
      Object.values(byQueue).forEach((arr) => arr.sort((a, b) => a.name.localeCompare(b.name)));
      if (!cancelled) setAllMembersByQueue(byQueue);
    })();
    return () => { cancelled = true; };
  }, [allQueues.map((q) => q.key).join(",")]);

  const handleSend = async () => {
    const body = draft.trim();
    if (!body || !openConv) return;
    if (!isManager && openConv.assigned_to !== user?.id) return;
    setSending(true);
    // Safety net: se a edge function travar (Meta/Evolution lentos), libera o
    // botão em 30s com erro claro em vez de spinner infinito.
    const safety = setTimeout(() => {
      setSending(false);
      toast.error("Tempo esgotado ao enviar. Tente novamente.");
    }, 30_000);
    try {
      const result = openConv.source === "k2cob"
        ? await supabase.functions.invoke("k2cob-send-message", { body: { conversation_id: openConv.id, body } })
        : await supabase.functions.invoke("whatsapp-operator-send", { body: { phone: openConv.phone, text: body, client_name: openConv.client_name } });
      let data: any = result.data;
      // supabase-js engole o body em respostas não-2xx; recupera manualmente para
      // mostrar a causa real (outside_24h_window, blocked_*, whatsapp_send_failed...).
      if (result.error && !data) {
        try {
          const ctx = (result.error as any)?.context;
          if (ctx && typeof ctx.json === "function") {
            data = await ctx.clone().json();
          } else if (ctx && typeof ctx.text === "function") {
            const txt = await ctx.clone().text();
            try { data = JSON.parse(txt); } catch { data = { error: txt }; }
          }
        } catch {/* noop */}
      }
      if (result.error || data?.error) {
        const code = data?.error || result.error?.message || "send_failed";
        const detail =
          data?.message ||
          data?.details?.error?.message ||
          (typeof data?.details === "string" ? data.details : null);
        const human: Record<string, string> = {
          outside_24h_window: "Janela de 24h expirou — só é possível continuar via template aprovado.",
          k2cob_whatsapp_muted: "Envios pausados automaticamente (alerta de spam Meta). Aguarde liberação.",
          blocked_retencao_final: "Cliente está na esteira de Retenção Final — bloqueado para K2Cob.",
          blocked_blacklist: "Cliente está na blacklist do CRM.",
          blocked_optout: "Cliente solicitou opt-out — não é possível contatar.",
          blocked_throttle: "Limite de envios para este número atingido. Tente em alguns minutos.",
          whatsapp_cloud_not_configured: "Credenciais do WhatsApp Cloud ausentes. Avise um admin.",
          not_assigned_to_you: "Esta conversa está com outro atendente.",
          conversation_not_found: "Conversa não encontrada (recarregue a página).",
          unauthenticated: "Sessão expirada. Faça login novamente.",
          forbidden: "Você não tem permissão para enviar nesta fila.",
        };
        const msg = human[code] || detail || code || "Falha ao enviar mensagem.";
        console.error("[send-message failed]", { code, data, error: result.error });
        toast.error(msg);
        return;
      }
      setDraft("");
    } catch (e: any) {
      console.error("[send-message exception]", e);
      toast.error(e?.message || "Erro inesperado ao enviar.");
    } finally {
      clearTimeout(safety);
      setSending(false);
    }
  };

  // ============================================================
  // Anexos e áudio (replica K2Cob para todas as filas do K2Talks)
  // ============================================================
  const isK2Cob = openConv?.source === "k2cob";
  const attachmentsBucket = isK2Cob ? "k2cob-attachments" : "whatsapp-attachments";

  const sendMediaViaEdge = async (storage_path: string, mime_type: string, file_name: string, caption?: string) => {
    if (!openConv) return { ok: false as const, code: "no_conv" };
    if (isK2Cob) {
      const { data, error } = await supabase.functions.invoke("k2cob-send-attachment", {
        body: { conversation_id: openConv.id, storage_path, mime_type, file_name, caption: caption ?? "" },
      });
      return { ok: !error && !(data as any)?.error, code: (data as any)?.error as string | undefined, message: (data as any)?.message as string | undefined };
    }
    const { data, error } = await supabase.functions.invoke("whatsapp-operator-send-audio", {
      body: { phone: openConv.phone, storage_path, mime_type, file_name, caption: caption ?? "", client_name: openConv.client_name },
    });
    return { ok: !error && !(data as any)?.error, code: (data as any)?.error as string | undefined, message: (data as any)?.message as string | undefined };
  };

  const handleAttachClick = () => {
    if (!canSend || uploading || sending || recording) return;
    fileInputRef.current?.click();
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !openConv) return;
    if (file.size > 16 * 1024 * 1024) { toast.error("Arquivo muito grande (máx 16 MB)."); return; }
    setUploading(true);
    try {
      const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
      const safeBase = file.name.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 60) || "anexo";
      const prefix = isK2Cob ? openConv.id : (user?.id ?? openConv.id);
      const path = `${prefix}/${Date.now()}_${safeBase}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from(attachmentsBucket)
        .upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });
      if (upErr) { toast.error("Falha no upload do arquivo."); return; }
      const r = await sendMediaViaEdge(path, file.type || "application/octet-stream", file.name, draft.trim());
      if (!r.ok) {
        toast.error(
          r.code === "outside_24h_window"
            ? "Fora da janela de 24h — o cliente precisa enviar uma mensagem primeiro."
            : r.message || "Falha ao enviar anexo.",
        );
        return;
      }
      setDraft("");
      toast.success("Anexo enviado.");
    } finally { setUploading(false); }
  };

  const uploadAudioBlob = async (blob: Blob, mime: string) => {
    if (!openConv) return;
    setUploading(true);
    try {
      const ext = mime.includes("mp4") ? "mp4"
        : mime.includes("mpeg") ? "mp3"
        : mime.includes("wav") ? "wav"
        : mime.includes("webm") ? "webm"
        : "ogg";
      const prefix = isK2Cob ? openConv.id : (user?.id ?? openConv.id);
      const path = `${prefix}/${Date.now()}_audio.${ext}`;
      const { error: upErr } = await supabase.storage
        .from(attachmentsBucket)
        .upload(path, blob, { contentType: mime, upsert: false });
      if (upErr) { toast.error("Falha no upload do áudio."); return; }
      const r = await sendMediaViaEdge(path, mime, `audio.${ext}`);
      if (!r.ok) {
        toast.error(
          r.code === "outside_24h_window"
            ? "Fora da janela de 24h — peça ao cliente para enviar algo primeiro."
            : r.message || "Falha ao enviar áudio.",
        );
        return;
      }
      toast.success("Áudio enviado.");
    } finally { setUploading(false); }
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
    if (!canSend || uploading || sending || recording) return;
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
      if (audioBlob.size < 1500) { toast.error("Áudio muito curto."); return; }
      await uploadAudioBlob(audioBlob, "audio/mpeg");
    } catch (err) {
      console.error(err);
      cleanupRecording();
      toast.error("Falha ao finalizar gravação.");
    }
  };

  const handleCancelRecord = () => {
    const rec = micRecorderRef.current;
    if (rec) { try { rec.cancel(); } catch {} }
    micRecorderRef.current = null;
    cleanupRecording();
  };



  const handleClose = async () => {
    if (!openConv) return;
    // Para filas k2cob/retenção_final, abrimos modal com seleção de resultado
    if (openConv.source === "k2cob") {
      const pixPending = !!openConv.pix_sent_at && !openConv.payment_confirmed_at;
      const isPaid = paidIds.has(openConv.id) || !!openConv.payment_confirmed_at;
      setCloseKind("k2cob");
      setCloseOutcome(isPaid ? "sucesso" : pixPending ? "aguardando_pagamento" : "sucesso");
      setCloseNote("");
      setCloseDialogOpen(true);
      return;
    }
    // Para a fila comercial (whatsapp), modal com Vencemos / Perdemos / Parou de interagir
    if (openConv.source === "whatsapp" && openConv.queue_key === "comercial") {
      setCloseKind("comercial");
      setCloseOutcome("vencemos");
      setCloseNote("");
      setCloseClassificacao("none");
      setCloseLossReason("none");
      setCloseDialogOpen(true);
      return;
    }
    setActing(true);
    try {
      const { error } = await (supabase as any)
        .from("whatsapp_conversations")
        .update({ status: "encerrada", human_handoff: false, assigned_to: null })
        .eq("id", openConv.id);
      if (error) throw error;
      toast.success("Atendimento encerrado.");
      setOpenId(null);
      await loadConversations();
    } catch (e: any) {
      toast.error(e?.message || "Falha ao encerrar.");
    } finally {
      setActing(false);
    }
  };

  const submitCloseComercial = async () => {
    if (!openConv) return;
    setActing(true);
    try {
      const { error } = await (supabase as any)
        .from("whatsapp_conversations")
        .update({
          status: "encerrada",
          human_handoff: false,
          assigned_to: null,
          outcome: closeOutcome,
          closed_at: new Date().toISOString(),
          closed_by: user?.id ?? null,
          closing_note: closeNote.trim() || null,
        })
        .eq("id", openConv.id);
      if (error) throw error;

      // Sprint 8 — Avaliação da Elis: persistir classificação/motivo do supervisor.
      // O trigger no banco já cria/atualiza a linha automaticamente; aqui só
      // gravamos os campos que dependem do supervisor.
      try {
        const patch: Record<string, any> = {
          supervisor_id: user?.id ?? null,
          supervisor_note: closeNote.trim() || null,
          reviewed_at: new Date().toISOString(),
          auto_generated: false,
        };
        if (closeClassificacao !== "none") patch.classificacao = closeClassificacao;
        if (closeOutcome !== "vencemos" && closeLossReason !== "none") {
          patch.loss_reason = closeLossReason;
        }
        await (supabase as any)
          .from("elis_evaluations")
          .update(patch)
          .eq("conversation_id", openConv.id);
      } catch (evalErr) {
        console.warn("[elis_evaluations] update falhou (não bloqueante)", evalErr);
      }

      toast.success("Atendimento encerrado.");
      setCloseDialogOpen(false);
      setOpenId(null);
      await loadConversations();
    } catch (e: any) {
      toast.error(e?.message || "Falha ao encerrar.");
    } finally {
      setActing(false);
    }
  };

  const submitCloseK2Cob = async () => {
    if (!openConv) return;
    setActing(true);
    try {
      const { error } = await supabase.rpc("k2cob_close" as any, {
        _conversation_id: openConv.id,
        _note: closeNote.trim() || null,
        _outcome: closeOutcome,
      });
      if (error) throw error;
      toast.success(
        closeOutcome === "aguardando_pagamento"
          ? "Atendimento marcado como aguardando pagamento."
          : "Atendimento encerrado.",
      );
      clearPaid(openConv.id);
      setCloseDialogOpen(false);
      if (closeOutcome !== "aguardando_pagamento") setOpenId(null);
      await loadConversations();
    } catch (e: any) {
      toast.error(e?.message || "Falha ao encerrar.");
    } finally {
      setActing(false);
    }
  };


  const handleTransferAgent = async () => {
    if (!openConv || !transferAgentId) return;
    setActing(true);
    try {
      if (openConv.source === "k2cob") {
        const { error } = await supabase.rpc("k2cob_transfer" as any, {
          _conversation_id: openConv.id,
          _to_user_id: transferAgentId,
          _note: "Transferido pelo supervisor.",
        });
        if (error) throw error;
      } else {
        const { error } = await (supabase as any)
          .from("whatsapp_conversations")
          .update({ assigned_to: transferAgentId, assigned_at: new Date().toISOString(), human_handoff: true, status: "handoff" })
          .eq("id", openConv.id);
        if (error) throw error;
      }
      toast.success("Atendimento transferido.");
      setTransferAgentId("");
      await loadConversations();
    } catch (e: any) {
      toast.error(e?.message || "Falha ao transferir.");
    } finally {
      setActing(false);
    }
  };

  const handleReturnToQueue = async () => {
    if (!openConv) return;
    if (!confirm("Devolver este atendimento para a fila? O cliente voltará a aguardar atendimento.")) return;
    setActing(true);
    try {
      const table = openConv.source === "k2cob" ? "k2cob_conversations" : "whatsapp_conversations";
      const patch: any = { assigned_to: null, assigned_at: null, status: "aguardando" };
      if (openConv.source === "whatsapp") {
        patch.human_handoff = false;
      }
      const { error } = await (supabase as any).from(table).update(patch).eq("id", openConv.id);
      if (error) throw error;
      toast.success("Atendimento devolvido para a fila.");
      setOpenId(null);
      await loadConversations();
    } catch (e: any) {
      toast.error(e?.message || "Falha ao devolver para a fila.");
    } finally {
      setActing(false);
    }
  };

  const handleDevolverMailing = async () => {
    if (!openConv) return;
    if (openConv.source !== "whatsapp") return;
    if (!confirm("Reenviar o template de 2ª chamada para este cliente e devolvê-lo ao final do mailing? A conversa atual será encerrada.")) return;
    setActing(true);
    try {
      const { data, error } = await supabase.functions.invoke("renovacao-ai-devolver-mailing", {
        body: { conversation_id: openConv.id },
      });
      if (error) throw error;
      if ((data as any)?.error) throw new Error((data as any).error);
      toast.success("2ª chamada disparada. Cliente devolvido ao mailing.");
      setOpenId(null);
      await loadConversations();
    } catch (e: any) {
      toast.error(e?.message || "Falha ao devolver ao mailing.");
    } finally {
      setActing(false);
    }
  };

  const openQueueTransfer = () => {
    if (!openConv || !transferQueueKey || transferQueueKey === openConv.queue_key) return;
    const targetQueue = allQueues.find((q) => q.key === transferQueueKey);
    if (!targetQueue) {
      toast.error("Fila de destino não encontrada.");
      return;
    }
    const targetTable = effectiveConversationTable(targetQueue);
    // Suportamos: whatsapp_conversations e k2cob_conversations (inclusive Retenção Final via origem=retencao_final).
    if (targetTable !== "whatsapp_conversations" && targetTable !== "k2cob_conversations") {
      toast.error("Transferência para esta fila ainda não é suportada.");
      return;
    }
    setQueueTransferAgentId("");
    setQueueTransferOpen(true);
  };

  const handleConfirmQueueTransfer = async () => {
    if (!openConv || !transferQueueKey || transferQueueKey === openConv.queue_key) return;
    const targetQueue = allQueues.find((q) => q.key === transferQueueKey);
    if (!targetQueue) {
      toast.error("Fila de destino não encontrada.");
      return;
    }
    setActing(true);
    try {
      const toAgent = queueTransferAgentId || null;
      const nowIso = new Date().toISOString();
      const baseAssign = toAgent
        ? { assigned_to: toAgent, assigned_at: nowIso, status: "em_atendimento" as const }
        : { assigned_to: null, assigned_at: null, status: "aguardando" as const };
      const targetTable = effectiveConversationTable(targetQueue);

      // === Mesma tabela: apenas troca queue_key/origem ===
      if (openConv.source === "whatsapp" && targetTable === "whatsapp_conversations") {
        const patch: any = {
          queue_key: transferQueueKey,
          ...baseAssign,
          human_handoff: !!toAgent,
        };
        if (toAgent) patch.status = "handoff";
        const { error } = await (supabase as any)
          .from("whatsapp_conversations")
          .update(patch)
          .eq("id", openConv.id);
        if (error) throw error;
      } else if (openConv.source === "k2cob" && targetTable === "k2cob_conversations") {
        const newOrigem = transferQueueKey === "retencao_final" ? "retencao_final" : "k2cob";
        const { error } = await (supabase as any)
          .from("k2cob_conversations")
          .update({ origem: newOrigem, ...baseAssign })
          .eq("id", openConv.id);
        if (error) throw error;
      }
      // === Cross-table: k2cob -> whatsapp (Comercial/Agenda/etc) ===
      else if (openConv.source === "k2cob" && targetTable === "whatsapp_conversations") {
        // 1) Procura conversa existente em whatsapp_conversations para o mesmo telefone
        const { data: existing } = await (supabase as any)
          .from("whatsapp_conversations")
          .select("id")
          .eq("phone", openConv.phone)
          .order("last_message_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        const patch: any = {
          queue_key: transferQueueKey,
          ...baseAssign,
          human_handoff: !!toAgent,
          last_message_at: nowIso,
        };
        if (toAgent) patch.status = "handoff";
        if (existing?.id) {
          const { error } = await (supabase as any)
            .from("whatsapp_conversations")
            .update(patch)
            .eq("id", existing.id);
          if (error) throw error;
        } else {
          const { error } = await (supabase as any)
            .from("whatsapp_conversations")
            .insert({ phone: openConv.phone, ...patch });
          if (error) throw error;
        }
        // 2) Encerra a conversa de origem no K2Cob
        const { error: closeErr } = await (supabase as any)
          .from("k2cob_conversations")
          .update({
            status: "encerrada",
            assigned_to: null,
            closed_at: nowIso,
            closed_by: user?.id ?? null,
            outcome: "transferido_k2talks",
            closing_note: `Transferido para ${targetQueue.name}`,
          })
          .eq("id", openConv.id);
        if (closeErr) throw closeErr;
      }
      // === Cross-table: whatsapp -> k2cob ===
      else if (openConv.source === "whatsapp" && targetTable === "k2cob_conversations") {
        const newOrigem = transferQueueKey === "retencao_final" ? "retencao_final" : "k2cob";
        const { data: existing } = await (supabase as any)
          .from("k2cob_conversations")
          .select("id")
          .eq("phone", openConv.phone)
          .order("last_message_at", { ascending: false, nullsFirst: false })
          .limit(1)
          .maybeSingle();
        const patch: any = { origem: newOrigem, ...baseAssign, last_message_at: nowIso };
        if (existing?.id) {
          const { error } = await (supabase as any)
            .from("k2cob_conversations")
            .update(patch)
            .eq("id", existing.id);
          if (error) throw error;
        } else {
          const { error } = await (supabase as any)
            .from("k2cob_conversations")
            .insert({ phone: openConv.phone, ...patch });
          if (error) throw error;
        }
        // Encerra a conversa de origem no WhatsApp
        const { error: closeErr } = await (supabase as any)
          .from("whatsapp_conversations")
          .update({
            status: "encerrada",
            assigned_to: null,
            human_handoff: false,
          })
          .eq("id", openConv.id);
        if (closeErr) throw closeErr;
      } else {
        throw new Error("Combinação de filas não suportada.");
      }

      toast.success(
        toAgent
          ? `Movido para ${targetQueue.name} e atribuído ao agente.`
          : `Movido para ${targetQueue.name}.`,
      );
      setTransferQueueKey("");
      setQueueTransferAgentId("");
      setQueueTransferOpen(false);
      setOpenId(null);
      await loadConversations();
    } catch (e: any) {
      toast.error(e?.message || "Falha ao mover de fila.");
    } finally {
      setActing(false);
    }
  };



  const canSend = !!openConv && (openConv.assigned_to === user?.id || isManager);
  const canClaim = !!openConv && (!openConv.assigned_to || isManager || openConv.assigned_to === user?.id);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap justify-end">
        <Badge variant="outline" className={cn("text-[10px] gap-1.5", STATUS_META[myStatus]?.chip)}>
          <Circle className={cn("h-2 w-2 fill-current", STATUS_META[myStatus]?.dot)} />
          Meu status
        </Badge>
        <Select value={myStatus} onValueChange={(v) => updateMyStatus(v as AgentStatus)}>
          <SelectTrigger className="h-8 w-40 text-xs bg-[#0a0f1c] border-white/10 text-slate-100">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(STATUS_META) as AgentStatus[]).map((s) => (
              <SelectItem key={s} value={s}>
                <span className="inline-flex items-center gap-2">
                  <Circle className={cn("h-2 w-2 fill-current", STATUS_META[s]?.dot)} />
                  {STATUS_META[s]?.label}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {selectableQueues.length > 1 && (
          <>
            <span className="text-xs text-slate-400 ml-2">Fila</span>
            <Select value={selectedQueue} onValueChange={(v) => { setSelectedQueue(v); setTab("aguardando"); }}>
              <SelectTrigger className="w-56 bg-[#0a0f1c] border-white/10 text-slate-100">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(allowQueueFilter || selectableQueues.length > 1) && <SelectItem value="all">Todas as filas</SelectItem>}
                {selectableQueues.map((q) => <SelectItem key={q.key} value={q.key}>{q.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </>
        )}
      </div>

      <div className="grid grid-cols-12 gap-3 h-[calc(100dvh-118px)] min-h-[560px]">
        <Card className="col-span-12 md:col-span-3 flex flex-col overflow-hidden bg-[#0a0f1c] border-white/10 text-slate-100">
          <div className="p-3 border-b border-border/40 space-y-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar atendimento na fila" className="pl-8 h-9 text-xs bg-slate-950/70 border-white/10" />
            </div>
            <div className={cn("grid gap-1", allowQueueFilter ? "grid-cols-3" : "grid-cols-2")}>
              <QueueTab active={tab === "aguardando"} tone="amber" onClick={() => setTab("aguardando")} label="Aguardando" count={aguardando.length} />
              <QueueTab active={tab === "meus"} tone="cyan" onClick={() => setTab("meus")} label="Meus" count={meus.length} />
              {allowQueueFilter && <QueueTab active={tab === "todos"} tone="slate" onClick={() => setTab("todos")} label="Todos" count={todos.length} />}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {loading ? (
              <div className="p-3 space-y-2">{[1, 2, 3, 4].map((i) => <div key={i} className="h-16 rounded-md bg-muted/30 animate-pulse" />)}</div>
            ) : visible.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">Nenhum atendimento nesta fila.</div>
            ) : (
              <ul className="divide-y divide-border/30">
                {visible.map((c) => {
                  const selected = c.id === openId;
                  const hasUnread = c.unread_count > 0;
                  const isPaid = paidIds.has(c.id) || !!c.payment_confirmed_at;
                  return (
                    <li key={`${c.source}:${c.id}`}>
                      <button onClick={() => setOpenId(c.id)} className={cn("w-full text-left px-3 py-3 hover:bg-muted/30 transition-colors", selected && "bg-cyan-500/10 border-l-2 border-cyan-400", hasUnread && !selected && "border-l-2 border-amber-400 bg-amber-500/10 animate-pulse", isPaid && "border-l-2 border-emerald-400 bg-emerald-500/10 animate-pulse")}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold uppercase truncate text-foreground">{c.client_name || c.phone}</span>
                          {isPaid && <span className="shrink-0 text-[9px] text-emerald-100 rounded-full px-1.5 py-0.5 bg-emerald-600 uppercase tracking-wide">Pago</span>}
                          {hasUnread && !isPaid && <span className="shrink-0 text-[10px] text-white rounded-full px-1.5 py-0.5 bg-amber-500">{c.unread_count}</span>}
                        </div>
                        <div className="mt-0.5 text-[10px] text-muted-foreground truncate">{c.queue_name} · {normalizePhone(c.phone)}</div>
                        <div className={cn("mt-1 text-[10px]", isPaid ? "text-emerald-300" : "text-amber-300/80")}>{isPaid ? "Pagamento confirmado — encerrar atendimento" : timeLabel(c.last_inbound_at || c.last_message_at)}</div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Card>

        <Card className="col-span-12 md:col-span-6 flex flex-col overflow-hidden bg-[#0a0f1c] border-white/10 text-slate-100">
          {openConv ? (
            <>
              <div className="px-4 py-3 border-b border-border/40 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-semibold text-sm truncate uppercase">{openConv.client_name || openConv.phone}</div>
                  <div className="text-[11px] text-muted-foreground truncate">{openConv.phone}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Badge className={cn("text-[10px]", openConv.assigned_to ? "bg-cyan-500/15 text-cyan-200 border-cyan-500/30" : "bg-amber-500/15 text-amber-300 border-amber-500/30")}>{openConv.assigned_to ? "Em atendimento" : "Aguardando"}</Badge>
                  {openConv.assigned_to && (() => {
                    const isMe = openConv.assigned_to === user?.id;
                    const fromOnline = onlineAgents.find((a) => a.user_id === openConv.assigned_to)?.name;
                    const fromMembers = Object.values(allMembersByQueue).flat().find((a) => a.user_id === openConv.assigned_to)?.name;
                    const name = isMe ? (user?.name || "Você") : (fromOnline || fromMembers || "Atendente");
                    return (
                      <Badge className="text-[10px] bg-emerald-500/15 text-emerald-200 border-emerald-500/30 uppercase tracking-wide font-semibold">
                        <User className="h-3 w-3 mr-1" />
                        {name}
                      </Badge>
                    );
                  })()}
                </div>
              </div>
              <div ref={messagesScrollRef} className="flex-1 overflow-y-auto p-4 space-y-2 bg-[#02060f]">
                {loadingMessages ? (
                  <div className="space-y-2">{[1, 2, 3].map((i) => <div key={i} className="h-12 rounded-md bg-muted/30 animate-pulse" />)}</div>
                ) : messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center text-muted-foreground"><MessageSquareDashed className="h-10 w-10 mb-2" /><p className="text-sm">Sem mensagens ainda.</p></div>
                ) : messages.map((m, idx) => {
                  const out = m.direction === "outbound";
                  const prev = idx > 0 ? messages[idx - 1] : null;
                  return (
                    <div key={m.id}>
                      <ChatDayDivider currentIso={m.created_at} previousIso={prev?.created_at} />
                      <div className={`flex ${out ? "justify-end" : "justify-start"}`}>
                        <div className={cn("max-w-[78%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap break-words", out ? "bg-cyan-600/90 text-white" : "bg-slate-800/80 text-slate-100 border border-slate-700/60")}>
                          <K2CobMessageMedia mediaUrl={m.media_url ?? null} mediaType={m.media_type ?? null} body={m.body} />
                          <div className={cn("mt-1 flex items-center gap-1 text-[10px]", out ? "text-cyan-100/80" : "text-slate-400")}>
                            <span>{new Date(m.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
                            {out && <WhatsAppStatusTicks status={m.status} sentAt={m.created_at} failedReason={m.error_detail} />}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="border-t border-border/40 p-3">
                {openConv?.queue_key === "renovacao" && canSend && (
                  <div className="mb-2 flex items-center justify-between gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">
                    <span>
                      ✍️ Cliente assinou. Confirme a troca no IXC e clique em <strong>Plano alterado</strong> — a Cecília avisa o cliente e encerra.
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      className="h-7 bg-emerald-500 text-emerald-950 hover:bg-emerald-400"
                      disabled={sending}
                      onClick={async () => {
                        if (!openConv) return;
                        if (!confirm("Confirmar: plano já foi alterado no IXC?")) return;
                        setSending(true);
                        try {
                          const { data, error } = await supabase.functions.invoke("whatsapp-operator-send", {
                            body: { phone: openConv.phone, text: "/plano-ok", client_name: openConv.client_name },
                          });
                          if (error || (data as any)?.error) {
                            toast.error("Falha ao finalizar: " + ((data as any)?.error || error?.message));
                          } else {
                            toast.success("Cecília enviou a confirmação e encerrou o atendimento.");
                          }
                        } finally {
                          setSending(false);
                        }
                      }}
                    >
                      Plano alterado — finalizar
                    </Button>
                  </div>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  accept="application/pdf,image/*,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,audio/*,video/mp4"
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
                    disabled={!canSend || uploading || sending || recording}
                    title="Anexar arquivo (PDF, imagem, áudio...)"
                    className="shrink-0 text-cyan-300 hover:bg-cyan-500 hover:text-white"
                  >
                    {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Paperclip className="h-5 w-5" />}
                  </Button>
                  <Textarea
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder={recording ? "Gravando áudio…" : canSend ? "Escreva uma mensagem… (ou anexe 📎 / grave 🎤)" : "Clique em Atender para responder este cliente"}
                    disabled={!canSend || sending || recording}
                    maxLength={4000}
                    rows={2}
                    className="resize-none bg-background/40"
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (canSend && draft.trim()) handleSend(); } }}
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
                    disabled={!canSend || uploading || sending}
                    title={recording ? "Parar e enviar áudio" : "Gravar áudio"}
                    className={cn(
                      "shrink-0 text-cyan-300 hover:bg-cyan-500 hover:text-white",
                      recording && "bg-green-500 text-white hover:bg-green-600 hover:text-white",
                    )}
                  >
                    {recording ? <Send className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                  </Button>
                  <Button onClick={handleSend} disabled={!canSend || sending || recording || !draft.trim()} className="bg-cyan-500 hover:bg-cyan-600 text-white">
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
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground p-8 text-center"><MessageSquareDashed className="h-12 w-12 mb-3" /><p className="text-sm">Selecione um atendimento para visualizar a conversa.</p></div>
          )}
        </Card>

        <Card className="hidden md:flex md:col-span-3 flex-col overflow-hidden bg-[#0a0f1c] border-white/10 text-slate-100">
          {openConv ? (
            <>
              <div className="p-4 border-b border-border/40">
                <div className="flex items-center gap-3">
                  <div className="h-14 w-14 rounded-full bg-muted/50 flex items-center justify-center"><User className="h-7 w-7 text-muted-foreground" /></div>
                  <div className="min-w-0"><div className="font-semibold text-sm truncate uppercase">{openConv.client_name || "Sem nome"}</div><div className="text-[11px] text-muted-foreground flex items-center gap-1"><Phone className="h-3 w-3" />{openConv.phone}</div></div>
                </div>
              </div>
              {openConv.assigned_to !== user?.id && canClaim && (
                <div className="p-4"><Button onClick={handleClaim} disabled={claiming} className="w-full bg-cyan-500 hover:bg-cyan-600 text-white">{claiming ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <UserPlus className="h-4 w-4 mr-2" />}Atender</Button></div>
              )}
              {(isManager || openConv.assigned_to === user?.id) && (
                <div className="px-4 pb-3 space-y-2 border-b border-border/40">
                  <div className="text-[10px] uppercase tracking-wide text-slate-400">Ações do supervisor</div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] text-slate-400">Transferir para agente</label>
                    <div className="flex gap-1.5">
                      <Select value={transferAgentId} onValueChange={setTransferAgentId}>
                        <SelectTrigger className="h-8 text-xs bg-slate-950/70 border-white/10 flex-1">
                          <SelectValue placeholder="Selecionar agente" />
                        </SelectTrigger>
                        <SelectContent>
                          {(() => {
                            const list = isManager
                              ? onlineAgents
                              : (agentsByQueue[openConv.queue_key] ?? []);
                            const filtered = list.filter((a) => a.user_id !== openConv.assigned_to && a.user_id !== user?.id);
                            if (filtered.length === 0) {
                              return <SelectItem value="__none" disabled>Nenhum agente disponível {isManager ? "" : "na fila"}</SelectItem>;
                            }
                            // online primeiro, pausa depois
                            const sorted = [...filtered].sort((a, b) => {
                              const sa = (a as any).status === "online" ? 0 : 1;
                              const sb = (b as any).status === "online" ? 0 : 1;
                              return sa - sb;
                            });
                            return sorted.map((a) => {
                              const tags = "queue_keys" in a ? (a as any).queue_keys as string[] : [];
                              const queueNames = tags.map((k) => queues.find((q) => q.key === k)?.name).filter(Boolean).join(", ");
                              const status = (a as any).status as "online" | "pausa" | undefined;
                              const isPausa = status === "pausa";
                              return (
                                <SelectItem key={a.user_id} value={a.user_id} disabled={isPausa}>
                                  <span className="inline-flex items-center gap-2">
                                    <Circle className={cn("h-2 w-2 fill-current", isPausa ? "text-amber-400" : "text-emerald-400")} />
                                    {a.name}
                                    {isPausa && <span className="text-[10px] text-amber-300/80 ml-1">(em pausa)</span>}
                                    {isManager && queueNames && <span className="text-[10px] text-muted-foreground">· {queueNames}</span>}
                                  </span>
                                </SelectItem>
                              );
                            });
                          })()}
                        </SelectContent>
                      </Select>
                      <Button size="sm" variant="outline" disabled={!transferAgentId || acting} onClick={handleTransferAgent} className="h-8 px-2 border-white/10 bg-slate-900/60 hover:bg-slate-800">
                        <ArrowRightLeft className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] text-slate-400">Mover para outra fila</label>
                    <div className="flex gap-1.5">
                      <Select value={transferQueueKey} onValueChange={setTransferQueueKey}>
                        <SelectTrigger className="h-8 text-xs bg-slate-950/70 border-white/10 flex-1">
                          <SelectValue placeholder="Selecionar fila" />
                        </SelectTrigger>
                        <SelectContent>
                          {allQueues.filter((q) => q.key !== openConv.queue_key).map((q) => (
                            <SelectItem key={q.key} value={q.key}>{q.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button size="sm" variant="outline" disabled={!transferQueueKey || acting} onClick={openQueueTransfer} className="h-8 px-2 border-white/10 bg-slate-900/60 hover:bg-slate-800">
                        <MoveRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                  {openConv.assigned_to && (
                    <Button size="sm" variant="outline" disabled={acting} onClick={handleReturnToQueue} className="w-full h-8 text-xs border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200">
                      {acting ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5 mr-1.5" />}
                      Devolver para a fila
                    </Button>
                  )}
                  {openConv.source === "whatsapp" && (openConv.queue_key === "renov_ia" || openConv.queue_key === "renovacao") && (
                    <Button size="sm" variant="outline" disabled={acting} onClick={handleDevolverMailing} className="w-full h-8 text-xs border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-200">
                      {acting ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5 mr-1.5" />}
                      Devolver ao mailing (2ª chamada)
                    </Button>
                  )}
                  <Button size="sm" variant="outline" disabled={acting} onClick={handleClose} className="w-full h-8 text-xs border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-200">
                    {acting ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />}
                    Encerrar atendimento
                  </Button>
                </div>
              )}
              <div className="px-4 pb-4 text-xs text-muted-foreground space-y-1.5 border-t border-border/40 pt-3 mt-1">
                <div className="flex items-center gap-2"><Clock className="h-3.5 w-3.5" /><span>{openConv.assigned_to ? "Em atendimento" : "Aguardando atendimento"}</span></div>
                <div className="flex items-center gap-2"><UsersRound className="h-3.5 w-3.5" /><span>{openConv.queue_name}</span></div>
                {openConv.ixc_contract_id && <div>Contrato IXC: {openConv.ixc_contract_id}</div>}
                {openConv.ixc_client_id && <div>Cliente IXC: {openConv.ixc_client_id}</div>}
              </div>
              <QueueInfo conversation={openConv} />
              <div className="px-4 py-4 border-t border-border/40"><div className="text-xs uppercase tracking-wide text-slate-400 mb-2">Histórico</div><p className="text-[11px] text-slate-500">Eventos serão exibidos conforme o atendimento evoluir.</p></div>
            </>
          ) : <div className="flex-1 flex items-center justify-center text-xs text-muted-foreground p-6 text-center">Os dados do cliente aparecerão aqui.</div>}
        </Card>
      </div>

      <Dialog open={queueTransferOpen} onOpenChange={(o) => { setQueueTransferOpen(o); if (!o) setQueueTransferAgentId(""); }}>
        <DialogContent className="bg-[#0a0f1c] border-white/10 text-slate-100">
          <DialogHeader>
            <DialogTitle>Transferir para outra fila</DialogTitle>
            <DialogDescription className="text-slate-400">
              Selecione o agente que receberá esta conversa na fila <span className="text-slate-200 font-medium">{queues.find((q) => q.key === transferQueueKey)?.name ?? ""}</span>. Se nenhum for selecionado, a conversa volta para a fila como "Aguardando".
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <label className="text-[11px] text-slate-400">Agente</label>
            <Select value={queueTransferAgentId || "__none"} onValueChange={(v) => setQueueTransferAgentId(v === "__none" ? "" : v)}>
              <SelectTrigger className="bg-slate-950/70 border-white/10 text-slate-100">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-[#0a0f1c] border-white/10 text-slate-100">
                <SelectItem value="__none" className="text-slate-200 focus:bg-white/10 focus:text-slate-100 data-[state=checked]:bg-white/10">
                  <span className="inline-flex items-center gap-2 text-slate-300">
                    <Circle className="h-2 w-2 fill-current text-slate-500" />
                    Deixar na fila (sem atribuir)
                  </span>
                </SelectItem>
                {(() => {
                  const list = (allMembersByQueue[transferQueueKey] ?? []).filter((a) => a.user_id !== user?.id);
                  if (list.length === 0) {
                    return <SelectItem value="__empty" disabled className="text-slate-400">Nenhum agente cadastrado nesta fila</SelectItem>;
                  }
                  const sorted = [...list].sort((a, b) => {
                    const sa = presenceStatusById[a.user_id] === "online" ? 0 : presenceStatusById[a.user_id] === "pausa" ? 1 : 2;
                    const sb = presenceStatusById[b.user_id] === "online" ? 0 : presenceStatusById[b.user_id] === "pausa" ? 1 : 2;
                    return sa - sb;
                  });
                  return sorted.map((a) => {
                    const status = presenceStatusById[a.user_id];
                    const isOnline = status === "online";
                    const isPausa = status === "pausa";
                    return (
                      <SelectItem key={a.user_id} value={a.user_id} disabled={isPausa} className="text-slate-100 focus:bg-white/10 focus:text-slate-100 data-[state=checked]:bg-white/10">
                        <span className="inline-flex items-center gap-2">
                          <Circle className={cn("h-2 w-2 fill-current", isOnline ? "text-emerald-400" : isPausa ? "text-amber-400" : "text-slate-500")} />
                          <span>{a.name}</span>
                          {isPausa && <span className="text-[10px] text-amber-300/80 ml-1">(em pausa)</span>}
                          {!isOnline && !isPausa && <span className="text-[10px] text-slate-500 ml-1">(offline)</span>}
                        </span>
                      </SelectItem>
                    );
                  });
                })()}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setQueueTransferOpen(false)} disabled={acting} className="border-white/10 bg-slate-800/80 text-slate-100 hover:bg-slate-700 hover:text-white">
              Cancelar
            </Button>
            <Button onClick={handleConfirmQueueTransfer} disabled={acting} className="bg-cyan-500 hover:bg-cyan-600 text-white">
              {acting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <MoveRight className="h-4 w-4 mr-2" />}
              Confirmar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={closeDialogOpen} onOpenChange={(o) => { if (!acting) setCloseDialogOpen(o); }}>
        <DialogContent className="bg-slate-950 border-white/10 text-slate-100">
          <DialogHeader>
            <DialogTitle>Encerrar atendimento</DialogTitle>
            <DialogDescription className="text-slate-400">
              Selecione o resultado e adicione uma observação opcional.
            </DialogDescription>
          </DialogHeader>

          {closeKind === "k2cob" && openConv && !!openConv.pix_sent_at && !openConv.payment_confirmed_at && !paidIds.has(openConv.id) && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
              PIX enviado e pagamento ainda não confirmado — recomendamos manter como <strong>aguardando pagamento</strong>.
            </div>
          )}
          {closeKind === "k2cob" && openConv && (paidIds.has(openConv.id) || !!openConv.payment_confirmed_at) && (
            <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200">
              Pagamento confirmado no IXC — encerre como <strong>finalizado com sucesso</strong>.
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs text-slate-300">Resultado do atendimento</label>
            <Select value={closeOutcome} onValueChange={(v) => setCloseOutcome(v as any)}>
              <SelectTrigger className="bg-slate-900 border-white/10 text-slate-100">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-slate-900 border-white/10 text-slate-100">
                {closeKind === "k2cob" ? (
                  <>
                    <SelectItem value="aguardando_pagamento">Aguardando pagamento</SelectItem>
                    <SelectItem value="sucesso">Finalizado com sucesso</SelectItem>
                    <SelectItem value="sem_sucesso">Finalizado sem sucesso</SelectItem>
                  </>
                ) : (
                  <>
                    <SelectItem value="vencemos">Vencemos</SelectItem>
                    <SelectItem value="perdemos">Perdemos</SelectItem>
                    <SelectItem value="parou_interagir">Parou de interagir</SelectItem>
                  </>
                )}
              </SelectContent>
            </Select>
            {closeKind === "k2cob" && closeOutcome === "aguardando_pagamento" && (
              <p className="text-[11px] text-slate-400">
                A conversa continua na sua lista com status "aguardando pagamento" para você acompanhar a confirmação e encerrar em definitivo depois.
              </p>
            )}
          </div>

          {closeKind === "comercial" && (
            <div className="space-y-3 rounded-md border border-white/10 bg-slate-900/60 p-3">
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                Avaliação da Elis
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-slate-300">Classificação do atendimento</label>
                <Select value={closeClassificacao} onValueChange={(v) => setCloseClassificacao(v as any)}>
                  <SelectTrigger className="bg-slate-900 border-white/10 text-slate-100">
                    <SelectValue placeholder="(opcional)" />
                  </SelectTrigger>
                  <SelectContent className="bg-slate-900 border-white/10 text-slate-100">
                    <SelectItem value="none">— não classificar —</SelectItem>
                    <SelectItem value="verde">🟢 Excelente</SelectItem>
                    <SelectItem value="amarelo">🟡 Boa</SelectItem>
                    <SelectItem value="vermelho">🔴 Ruim</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {closeOutcome !== "vencemos" && (
                <div className="space-y-1.5">
                  <label className="text-xs text-slate-300">Motivo principal da perda</label>
                  <Select value={closeLossReason} onValueChange={setCloseLossReason}>
                    <SelectTrigger className="bg-slate-900 border-white/10 text-slate-100">
                      <SelectValue placeholder="(opcional)" />
                    </SelectTrigger>
                    <SelectContent className="bg-slate-900 border-white/10 text-slate-100">
                      <SelectItem value="none">— não informar —</SelectItem>
                      <SelectItem value="preco">Preço</SelectItem>
                      <SelectItem value="fidelidade">Fidelidade</SelectItem>
                      <SelectItem value="cobertura">Cobertura</SelectItem>
                      <SelectItem value="concorrencia">Concorrência</SelectItem>
                      <SelectItem value="cliente_desistiu">Cliente desistiu</SelectItem>
                      <SelectItem value="sem_resposta">Sem resposta</SelectItem>
                      <SelectItem value="atendimento_humano">Atendimento humano</SelectItem>
                      <SelectItem value="plano_inadequado">Plano inadequado</SelectItem>
                      <SelectItem value="outro">Outro</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          )}


          <Textarea
            value={closeNote}
            onChange={(e) => setCloseNote(e.target.value)}
            placeholder="Observação (opcional)"
            rows={4}
            maxLength={500}
            className="bg-slate-900 border-white/10 text-slate-100 placeholder:text-slate-500"
          />

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setCloseDialogOpen(false)}
              disabled={acting}
              className="bg-slate-900 border-white/10 text-slate-100 hover:bg-slate-800 hover:text-white"
            >
              Cancelar
            </Button>
            <Button
              onClick={closeKind === "k2cob" ? submitCloseK2Cob : submitCloseComercial}
              disabled={acting}
              className={cn(
                "text-white",
                closeKind === "k2cob"
                  ? (closeOutcome === "aguardando_pagamento" ? "bg-amber-500 hover:bg-amber-600" :
                     closeOutcome === "sucesso" ? "bg-emerald-500 hover:bg-emerald-600" :
                     "bg-rose-500 hover:bg-rose-600")
                  : (closeOutcome === "vencemos" ? "bg-emerald-500 hover:bg-emerald-600" :
                     closeOutcome === "perdemos" ? "bg-rose-500 hover:bg-rose-600" :
                     "bg-slate-500 hover:bg-slate-600"),
              )}
            >
              {acting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {closeKind === "k2cob" && closeOutcome === "aguardando_pagamento" ? "Marcar aguardando pagamento" : "Encerrar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}


function QueueTab({ active, tone, onClick, label, count }: { active: boolean; tone: "amber" | "cyan" | "slate"; onClick: () => void; label: string; count: number }) {
  const activeClass = tone === "amber" ? "bg-amber-500/15 text-amber-300 border-amber-500/40" : tone === "cyan" ? "bg-cyan-500/15 text-cyan-300 border-cyan-500/40" : "bg-slate-500/15 text-slate-200 border-slate-500/40";
  return (
    <button
      onClick={onClick}
      title={`${label} (${count})`}
      className={cn(
        "min-w-0 flex items-center justify-center gap-1 px-1.5 py-1.5 rounded border text-[10px] font-semibold tracking-tight",
        active ? activeClass : "bg-transparent text-muted-foreground border-border/40 hover:text-foreground",
      )}
    >
      <span className="truncate">{label}</span>
      <span className="shrink-0 opacity-80 tabular-nums">{count}</span>
    </button>
  );
}

function QueueInfo({ conversation }: { conversation: TalkConversation }) {
  const [alvo, setAlvo] = useState<any | null>(null);
  useEffect(() => {
    let active = true;
    if (!conversation.ixc_contract_id) { setAlvo(null); return; }
    (async () => {
      const { data } = await supabase
        .from("k2cob_contratos_alvo" as any)
        .select("status_label,dias_atraso,valor_em_aberto,titulos_em_aberto,plano")
        .eq("ixc_contract_id", conversation.ixc_contract_id)
        .maybeSingle();
      if (active) setAlvo(data ?? null);
    })();
    return () => { active = false; };
  }, [conversation.ixc_contract_id]);
  if (!alvo) return null;
  return (
    <div className="px-4 pb-4 border-t border-border/40 pt-3">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground mb-2">Etapa K2Cob</div>
      <div className="rounded-md border px-2.5 py-2 bg-rose-500/15 text-rose-300 border-rose-500/40"><div className="text-xs font-semibold">{alvo.status_label || "Carteira K2Cob"}</div><div className="text-[10px] opacity-80 mt-0.5">{Number(alvo.dias_atraso ?? 0)} dias</div></div>
      <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-300 mt-2"><div><div className="text-[10px] text-muted-foreground">Em aberto</div><div className="font-semibold">{Number(alvo.valor_em_aberto ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</div></div><div><div className="text-[10px] text-muted-foreground">Títulos</div><div className="font-semibold">{alvo.titulos_em_aberto ?? "—"}</div></div>{alvo.plano && <div className="col-span-2"><div className="text-[10px] text-muted-foreground">Plano</div><div className="font-semibold truncate">{alvo.plano}</div></div>}</div>
    </div>
  );
}