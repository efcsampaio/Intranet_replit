import { useEffect, useMemo, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ExternalLink,
  Users,
  UserPlus,
  Loader2,
  Circle,
  MessagesSquare,
  Headset,
  ShieldCheck,
  Trash2,
  Bot,
  ArrowRightLeft,
  Inbox,
  Clock,
  CheckCircle2,
  Timer,
  RefreshCw,
} from "lucide-react";
import { useIsK2TalksQueueSupervisor, useK2TalksQueueRole } from "@/hooks/useIsK2TalksAgent";
import DashboardSidebar from "@/components/DashboardSidebar";
import DashboardHeader from "@/components/DashboardHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import K2CobConversaModal from "@/components/k2cob/K2CobConversaModal";
import AgendaConversaModal from "@/components/agenda/ConversaModal";
import K2TalksAgentWorkspace from "@/components/k2talks/K2TalksAgentWorkspace";
import K2CobSupervisorCardModal from "@/components/k2cob/K2CobSupervisorCardModal";
import QueueBucketModal from "@/components/k2talks/QueueBucketModal";
import { RenovacaoOutreachKpis } from "@/components/crm/RenovacaoOutreachKpis";
import LembreteD1EstimateModal from "@/components/k2talks/LembreteD1EstimateModal";
import LembreteD1EnviadosModal from "@/components/k2talks/LembreteD1EnviadosModal";
import QueueFailuresModal from "@/components/k2talks/QueueFailuresModal";
import { AlertTriangle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";

interface Queue {
  key: string;
  name: string;
  description: string | null;
  persona_name: string;
  persona_role: string | null;
  allowed_roles: string[];
  conversations_table: string;
  route_path: string | null;
  icon: string | null;
  color: string | null;
  persona_id: string | null;
}

interface AgentRow {
  id: string;
  user_id: string;
  role_in_queue: string;
  active: boolean;
  profile?: { name: string; email: string; role: string; avatar_url: string | null };
  presence?: { status: string; last_heartbeat: string } | null;
}

interface ConvRow {
  id: string;
  client_name: string | null;
  phone: string;
  status: string | null;
  last_message_at: string | null;
  unread_count?: number | null;
  assigned_to?: string | null;
  assigned_name?: string | null;
}

const LEMBRETE_D1_CLOSED_STATUSES = ["closed", "encerrada", "encerrado", "finalizado", "finalizada"];

function todaySPDate() {
  return new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }))
    .toISOString()
    .slice(0, 10);
}

function startOfTodaySPISO() {
  const d = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

function isClosedWhatsappStatus(status: string | null | undefined) {
  return LEMBRETE_D1_CLOSED_STATUSES.includes((status || "").toLowerCase());
}

function chunkArray<T>(values: T[], size = 250) {
  const chunks: T[][] = [];
  for (let i = 0; i < values.length; i += size) chunks.push(values.slice(i, i + size));
  return chunks;
}

async function loadLembreteD1ActiveConversations(): Promise<ConvRow[]> {
  const { data: alvos } = await (supabase as any)
    .from("lembrete_vencimento_alvo")
    .select("id,client_name,phone,conversation_id,dispatched_at,encerrado_bot")
    .eq("data_disparo", todaySPDate())
    .eq("dispatch_status", "sent")
    .not("conversation_id", "is", null)
    .order("dispatched_at", { ascending: false, nullsFirst: false })
    .limit(5000);

  const targetByConv = new Map<string, any>();
  ((alvos as any[]) ?? []).forEach((alvo) => {
    if (alvo.conversation_id && !targetByConv.has(alvo.conversation_id)) {
      targetByConv.set(alvo.conversation_id, alvo);
    }
  });

  const ids = Array.from(targetByConv.keys());
  if (!ids.length) return [];

  const inboundConvIds = new Set<string>();
  const todayStart = startOfTodaySPISO();
  for (const chunk of chunkArray(ids)) {
    const { data: inboundMsgs } = await (supabase as any)
      .from("whatsapp_messages")
      .select("conversation_id,created_at")
      .in("conversation_id", chunk)
      .eq("role", "user")
      .gte("created_at", todayStart)
      .order("created_at", { ascending: true })
      .limit(10000);

    ((inboundMsgs as any[]) ?? []).forEach((msg) => {
      const alvo = targetByConv.get(msg.conversation_id);
      if (!alvo) return;
      const dispatchedAt = alvo.dispatched_at ? new Date(alvo.dispatched_at).getTime() - 5 * 60 * 1000 : 0;
      if (new Date(msg.created_at).getTime() >= dispatchedAt) inboundConvIds.add(msg.conversation_id);
    });
  }

  const inboundIds = Array.from(inboundConvIds);
  if (!inboundIds.length) return [];

  const convById = new Map<string, any>();
  for (const chunk of chunkArray(inboundIds)) {
    const { data: convs } = await (supabase as any)
      .from("whatsapp_conversations")
      .select("id,phone,status,assigned_to,last_message_at,human_handoff,queue_key")
      .in("id", chunk);
    ((convs as any[]) ?? []).forEach((conv) => convById.set(conv.id, conv));
  }

  return inboundIds
    .map((id) => {
      const alvo = targetByConv.get(id);
      const conv = convById.get(id) ?? {};
      return {
        id,
        client_name: alvo?.client_name ?? null,
        phone: conv.phone ?? alvo?.phone ?? "—",
        status: conv.human_handoff ? "handoff" : conv.status ?? "open",
        assigned_to: conv.assigned_to ?? null,
        last_message_at: conv.last_message_at ?? alvo?.dispatched_at ?? null,
        unread_count: null,
      } as ConvRow;
    })
    .filter((row) => {
      const alvo = targetByConv.get(row.id);
      return !alvo?.encerrado_bot && !isClosedWhatsappStatus(row.status);
    })
    .sort((a, b) => new Date(b.last_message_at || 0).getTime() - new Date(a.last_message_at || 0).getTime());
}


interface Persona {
  id: string;
  name: string;
  tone: string | null;
  model: string;
}

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  Headset,
  ShieldCheck,
  MessagesSquare,
};

const ONLINE_WINDOW_MS = 90_000;

const K2TalksQueueDetail = () => {
  const { queueKey } = useParams<{ queueKey: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const [queue, setQueue] = useState<Queue | null>(null);
  const [persona, setPersona] = useState<Persona | null>(null);
  const [agents, setAgents] = useState<AgentRow[]>([]);
  const [conversations, setConversations] = useState<ConvRow[]>([]);
  const [queueStats, setQueueStats] = useState<{
    fila: number;
    em_atendimento: number;
    aguardando_pagamento: number;
    encerradas_periodo: number;
    vencemos: number;
    perdemos: number;
    parou_interagir: number;
    ia_renovados: number;
    renovados_humanos: number;
    tma_min: number | null;
    fr_min: number | null;
  }>({ fila: 0, em_atendimento: 0, aguardando_pagamento: 0, encerradas_periodo: 0, vencemos: 0, perdemos: 0, parou_interagir: 0, ia_renovados: 0, renovados_humanos: 0, tma_min: null, fr_min: null });
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(Date.now());

  const [addOpen, setAddOpen] = useState(false);
  const [availableProfiles, setAvailableProfiles] = useState<
    { user_id: string; name: string; email: string }[]
  >([]);
  const [newAgentId, setNewAgentId] = useState<string>("");
  const [newAgentRole, setNewAgentRole] = useState("operador");
  const [openedConv, setOpenedConv] = useState<ConvRow | null>(null);
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [transferTarget, setTransferTarget] = useState<ConvRow | null>(null);
  const [bucket, setBucket] = useState<"fila" | "em_atendimento" | "aguardando_pagamento" | "encerradas_periodo" | "outcome_vencemos" | "outcome_perdemos" | "outcome_parou" | "ia_renovados" | null>(null);
  const [transferToUserId, setTransferToUserId] = useState<string>("");
  const [actingId, setActingId] = useState<string | null>(null);
  const [estimateOpen, setEstimateOpen] = useState(false);
  const [enviadosOpen, setEnviadosOpen] = useState(false);
  const [failuresOpen, setFailuresOpen] = useState(false);
  const [failuresCount, setFailuresCount] = useState<number>(0);
  const [lembreteEstimate, setLembreteEstimate] = useState<{ proj: number; sent: number; pending: number; skipped: number } | null>(null);
  // Filtro de período para as filas de renovação (KPIs + modais de encerradas/renovados).
  const [periodKey, setPeriodKey] = useState<"hoje" | "mes" | "3m" | "6m" | "ano">("mes");
  const showPeriodFilter = queueKey === "renovacao" || queueKey === "renov_ia";
  const periodStartISO = useMemo(() => {
    const now = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    if (periodKey === "hoje") { /* já é início do dia */ }
    else if (periodKey === "mes") d.setDate(1);
    else if (periodKey === "3m") { d.setMonth(now.getMonth() - 2); d.setDate(1); }
    else if (periodKey === "6m") { d.setMonth(now.getMonth() - 5); d.setDate(1); }
    else if (periodKey === "ano") { d.setMonth(0); d.setDate(1); }
    return d.toISOString();
  }, [periodKey]);
  const periodLabel = periodKey === "hoje" ? "hoje" : periodKey === "mes" ? "mês atual" : periodKey === "3m" ? "últimos 3 meses" : periodKey === "6m" ? "últimos 6 meses" : "este ano";

  const isAdmin = user?.role === "admin";
  const isGlobalSupervisor = (user?.role as string) === "supervisor";
  const isQueueSupervisor = useIsK2TalksQueueSupervisor(queueKey || "");
  const { loading: queueRoleLoading, role: queueRole } = useK2TalksQueueRole(queueKey || "");
  const canManage = isAdmin || isGlobalSupervisor || isQueueSupervisor;
  // Operador da fila (sem privilégio de supervisão): vê apenas a UI de atendimento,
  // filtrada às conversas atribuídas a ele + disponíveis para assumir.
  const isQueueOperator = !canManage && !!queueRole;
  const canAttend = canManage || isQueueOperator;

  const load = async () => {
    if (!queueKey) return;
    setLoading(true);
    const { data: qData } = await supabase
      .from("k2talks_queues" as any)
      .select("*")
      .eq("key", queueKey)
      .maybeSingle();
    const q = (qData as unknown as Queue | null) ?? null;
    setQueue(q);
    if (!q) {
      setLoading(false);
      return;
    }

    // persona
    if (q.persona_id) {
      const { data: pData } = await supabase
        .from("k2talks_personas" as any)
        .select("id,name,tone,model")
        .eq("id", q.persona_id)
        .maybeSingle();
      setPersona((pData as unknown as Persona) || null);
    } else {
      setPersona(null);
    }


    // agents + profiles
    const { data: agRows } = await supabase
      .from("k2talks_queue_agents" as any)
      .select("id,user_id,role_in_queue,active")
      .eq("queue_key", queueKey)
      .eq("active", true)
      .order("created_at");

    const explicitIds = new Set(((agRows as any[]) ?? []).map((a) => a.user_id));

    // Detect queues that use k2cob_agent_presence as source of truth (k2cob, retencao_final, ...)
    const usesK2cobPresence =
      q.key === "k2cob" ||
      q.key === "retencao_final" ||
      (q.conversations_table ?? "").startsWith("k2cob_");

    // Collect presence-only users (active heartbeat) to surface them as "presença"
    let presenceOnlyIds: string[] = [];
    if (usesK2cobPresence) {
      const cutoff = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const { data: presAll } = await supabase
        .from("k2cob_agent_presence")
        .select("user_id,status,last_heartbeat")
        .gte("last_heartbeat", cutoff);
      presenceOnlyIds = ((presAll as any[]) ?? [])
        .map((p) => p.user_id)
        .filter((uid) => !explicitIds.has(uid));
    }

    const allUserIds = Array.from(new Set([...explicitIds, ...presenceOnlyIds]));
    let profileMap = new Map<string, any>();
    let presenceMap = new Map<string, any>();
    if (allUserIds.length > 0) {
      const { data: profs } = await (supabase as any)
        .from("profiles_public")
        .select("user_id,name,role,avatar_url,department")
        .in("user_id", allUserIds);
      (profs ?? []).forEach((p: any) => profileMap.set(p.user_id, p));

      const { data: pres } = await supabase
        .from("k2cob_agent_presence")
        .select("user_id,status,last_heartbeat")
        .in("user_id", allUserIds);
      (pres ?? []).forEach((p: any) => presenceMap.set(p.user_id, p));
    }

    const explicitAgents: AgentRow[] = ((agRows as any[]) ?? []).map((a) => ({
      ...a,
      profile: profileMap.get(a.user_id),
      presence: presenceMap.get(a.user_id) || null,
    }));

    const presenceAgents: AgentRow[] = presenceOnlyIds.map((uid) => ({
      id: `presence:${uid}`,
      user_id: uid,
      role_in_queue: "presença",
      active: true,
      profile: profileMap.get(uid),
      presence: presenceMap.get(uid) || null,
    }));

    setAgents([...explicitAgents, ...presenceAgents]);

    // conversations: load from conversations_table (known shapes)
    await loadConversations(q);
    // métricas operacionais da fila (cards no topo)
    loadQueueStats(q);

    setLoading(false);
  };

  const loadQueueStats = async (q: Queue) => {
    try {
      const startOfTodaySP = (() => {
        const d = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
        d.setHours(0, 0, 0, 0);
        return d.toISOString();
      })();
      const startOfMonthSP = (q.key === "renovacao" || q.key === "renov_ia")
        ? periodStartISO
        : (() => {
            const d = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
            d.setDate(1);
            d.setHours(0, 0, 0, 0);
            return d.toISOString();
          })();

      let fila = 0;
      let emAt = 0;
      let aguardPag = 0;
      let encerradas = 0;
      let vencemos = 0;
      let perdemos = 0;
      let parouInteragir = 0;
      let tma: number | null = null;
      let fr: number | null = null;
      let iaRenovados = 0;
      let renovadosHumanos = 0;
      let iaRenovPhones11: Set<string> = new Set();

      const computeAvg = (vals: number[]) =>
        vals.length ? Math.round(vals.reduce((s, v) => s + v, 0) / vals.length) : null;

      if (q.conversations_table === "k2cob_conversations") {
        // Contagens precisas via head:true (não traz linhas, só total).
        const [filaRes, emAtRes, agPagRes, encMesRes] = await Promise.all([
          supabase.from("k2cob_conversations" as any).select("id", { count: "exact", head: true }).eq("status", "aguardando"),
          supabase.from("k2cob_conversations" as any).select("id", { count: "exact", head: true }).eq("status", "em_atendimento"),
          supabase.from("k2cob_conversations" as any).select("id", { count: "exact", head: true }).eq("status", "aguardando_pagamento"),
          supabase.from("k2cob_conversations" as any).select("id", { count: "exact", head: true }).eq("status", "encerrada").gte("closed_at", startOfMonthSP),
        ]);
        fila = filaRes.count ?? 0;
        emAt = emAtRes.count ?? 0;
        aguardPag = agPagRes.count ?? 0;
        encerradas = encMesRes.count ?? 0;

        // TMA + 1ª resposta: precisa de datas, então busca só encerradas/atendimento de hoje.
        const [encHojeRes, atvRes] = await Promise.all([
          supabase
            .from("k2cob_conversations" as any)
            .select("assigned_at,closed_at,created_at")
            .eq("status", "encerrada")
            .gte("closed_at", startOfTodaySP)
            .limit(2000),
          supabase
            .from("k2cob_conversations" as any)
            .select("assigned_at,created_at")
            .eq("status", "em_atendimento")
            .gte("assigned_at", startOfTodaySP)
            .limit(2000),
        ]);
        const encHoje = (encHojeRes.data as any[]) ?? [];
        const atvHoje = (atvRes.data as any[]) ?? [];
        tma = computeAvg(
          encHoje
            .filter((c) => c.assigned_at && c.closed_at)
            .map((c) => (new Date(c.closed_at).getTime() - new Date(c.assigned_at).getTime()) / 60000)
            .filter((m) => m > 0 && m < 60 * 24),
        );
        fr = computeAvg(
          [...encHoje, ...atvHoje]
            .filter((c) => c.assigned_at && c.created_at)
            .map((c) => (new Date(c.assigned_at).getTime() - new Date(c.created_at).getTime()) / 60000)
            .filter((m) => m >= 0 && m < 60 * 12),
        );
      } else if (q.conversations_table === "whatsapp_conversations") {
        const { data } = await (supabase as any)
          .from("whatsapp_conversations")
          .select("id,status,assigned_to,assigned_at,created_at,last_message_at,human_handoff")
          .eq("queue_key", q.key)
          .limit(2000);
        let list = ((data as any[]) ?? []);
        const isClosed = (s: string) => ["closed", "encerrada", "encerrado", "finalizado", "finalizada"].includes((s || "").toLowerCase());

        // Fila Renovação: só conta conversas em que o cliente já interagiu (mensagem inbound).
        // renov_ia / lembrete_d1: separam por inbound — fila=sem inbound, em_atendimento=com inbound (bot conduz).
        const isRenovIA = q.key === "renov_ia";
        const isLembreteD1Bot = q.key === "lembrete_d1";
        const isBotQueue = isRenovIA || isLembreteD1Bot;
        let inboundSet: Set<string> | null = null;
        if ((q.key === "renovacao" || isBotQueue) && list.length > 0) {
          const ids = list.map((c) => c.id);
          const { data: inboundMsgs } = await (supabase as any)
            .from("whatsapp_messages")
            .select("conversation_id")
            .in("conversation_id", ids)
            .eq("role", "user");
          inboundSet = new Set(((inboundMsgs as any[]) ?? []).map((m) => m.conversation_id));
          if (q.key === "renovacao") {
            list = list.filter((c) => inboundSet!.has(c.id));
          }
        }

        // Renovados Renov_IA: fonte de verdade é o IXC — data_renovacao no período
        // e status_acesso=A. Isso evita subcontagem por status interno/local.
        let iaHandoffConvIds = new Set<string>();
        let iaHandoffConvIdsMonth = new Set<string>();
        if (q.key === "renov_ia") {
          // Alinhado ao filtro operacional da cobrança (IXC):
          // status_contrato ∈ (A=Ativo, I=Inativo, N=Negativado)
          // status_internet ∈ (A, CM, CA, FA)
          const { data: renovs } = await (supabase as any)
            .from("contratos_renovacao")
            .select("ixc_contrato_id, cliente_telefone")
            .eq("status_negociacao", "renovado")
            .in("status_internet", ["A", "CM", "CA", "FA"])
            .in("status_contrato", ["A", "I", "N"])
            .gte("data_renovacao_ixc", startOfMonthSP.slice(0, 10))
            .not("data_renovacao_ixc", "is", null)
            .limit(5000);
          const contractIds = new Set<string>();
          const phonesInPeriod = new Set<string>();
          ((renovs as any[]) ?? []).forEach((r) => {
            const cid = String(r.ixc_contrato_id || "").trim();
            if (cid) contractIds.add(cid);
            const t11 = String(r.cliente_telefone || "").replace(/\D/g, "").slice(-11);
            if (t11) {
              iaRenovPhones11.add(t11);
              phonesInPeriod.add(t11);
            }
          });
          iaRenovados = contractIds.size;

          if (phonesInPeriod.size > 0) {
            const { data: convs } = await (supabase as any)
              .from("whatsapp_conversations")
              .select("id, phone, queue_key")
              .in("queue_key", ["renov_ia", "renovacao"])
              .limit(20000);
            ((convs as any[]) ?? []).forEach((c) => {
              const t11 = String(c.phone || "").replace(/\D/g, "").slice(-11);
              if (!phonesInPeriod.has(t11)) return;
              iaHandoffConvIds.add(c.id);
              iaHandoffConvIdsMonth.add(c.id);
            });
          }
        } else if (q.key === "renovacao") {
          // 1) Telefones alcançados pela Cecília (qualquer tempo)
          const cecPhones11 = new Set<string>();
          const pageSize = 1000;
          for (let from = 0; from < 20000; from += pageSize) {
            const { data: batch } = await (supabase as any)
              .from("renovacao_outreach")
              .select("phone")
              .range(from, from + pageSize - 1);
            const rows = (batch as any[]) ?? [];
            rows.forEach((r) => {
              const t11 = String(r.phone || "").replace(/\D/g, "").slice(-11);
              if (t11) cecPhones11.add(t11);
            });
            if (rows.length < pageSize) break;
          }

          // 2) Contratos renovados no período
          const { data: renovs } = await (supabase as any)
            .from("contratos_renovacao")
            .select("cliente_telefone")
            .eq("status_negociacao", "renovado")
            .gte("data_renovacao_efetiva", startOfMonthSP.slice(0, 10))
            .limit(5000);
          const iaPhonesInPeriod = new Set<string>();
          const foraDaIA = new Set<string>();
          const seenAll = new Set<string>();
          ((renovs as any[]) ?? []).forEach((r) => {
            const t11 = String(r.cliente_telefone || "").replace(/\D/g, "").slice(-11);
            if (!t11 || seenAll.has(t11)) return;
            seenAll.add(t11);
            if (cecPhones11.has(t11)) {
              iaRenovPhones11.add(t11);
              iaPhonesInPeriod.add(t11);
            } else {
              foraDaIA.add(t11);
            }
          });

          // 3) Mapear conversas dos telefones IA para o modal e para excluir de "encerradas"
          if (iaPhonesInPeriod.size > 0) {
            const { data: convs } = await (supabase as any)
              .from("whatsapp_conversations")
              .select("id, phone, queue_key")
              .in("queue_key", ["renov_ia", "renovacao"])
              .limit(20000);
            ((convs as any[]) ?? []).forEach((c) => {
              const t11 = String(c.phone || "").replace(/\D/g, "").slice(-11);
              if (!iaPhonesInPeriod.has(t11)) return;
              iaHandoffConvIds.add(c.id);
              iaHandoffConvIdsMonth.add(c.id);
            });
          }
          // Toda renovação que passou pela Cecília conta como IA — o double-check
          // na fila Renovação é acompanhamento de segurança, não intervenção humana.
          iaRenovados = iaPhonesInPeriod.size;
          // "Renovados (c/ humano)" agora conta somente casos fora do fluxo IA (raros).
          renovadosHumanos = foraDaIA.size;
        }



        if (isBotQueue) {
          fila = list.filter((c) => !isClosed(c.status) && !inboundSet!.has(c.id)).length;
          emAt = list.filter((c) => !isClosed(c.status) && inboundSet!.has(c.id)).length;
        } else {
          fila = list.filter((c) => !c.assigned_to && !isClosed(c.status)).length;
          emAt = list.filter((c) => c.assigned_to && !isClosed(c.status)).length;
        }
        aguardPag = 0;
        const encerradasMes = list.filter(
          (c) => isClosed(c.status) && c.last_message_at && c.last_message_at >= startOfMonthSP,
        );
        // Para renovacao: exclui as conversas atribuídas à Renov_IA (já contam no card da IA).
        encerradas = q.key === "renovacao"
          ? encerradasMes.filter((c) => !iaHandoffConvIds.has(c.id)).length
          : encerradasMes.length;

        // Lembrete D-1: a fonte de verdade dos "encerrados" é o alvo marcado pelo
        // bot Isabela (encerrado_bot=true), não a conversa em whatsapp_conversations
        // — porque o telefone pode ter conversa aberta em outra fila (agenda/k2cob/comercial)
        // e o webhook não abre uma conversa dedicada em lembrete_d1 nesses casos.
        if (q.key === "lembrete_d1") {
          const { count: encAlvoCount } = await (supabase as any)
            .from("lembrete_vencimento_alvo")
            .select("id", { count: "exact", head: true })
            .eq("encerrado_bot", true)
            .gte("data_disparo", startOfMonthSP.slice(0, 10));
          encerradas = encAlvoCount ?? 0;
        }

        const encerradasHoje = encerradasMes.filter((c) => c.last_message_at >= startOfTodaySP);
        tma = computeAvg(
          encerradasHoje
            .filter((c) => c.assigned_at && c.last_message_at)
            .map((c) => (new Date(c.last_message_at).getTime() - new Date(c.assigned_at).getTime()) / 60000)
            .filter((m) => m > 0 && m < 60 * 24),
        );
        fr = computeAvg(
          list
            .filter((c) => c.assigned_at && c.created_at && c.assigned_at >= startOfTodaySP)
            .map((c) => (new Date(c.assigned_at).getTime() - new Date(c.created_at).getTime()) / 60000)
            .filter((m) => m >= 0 && m < 60 * 12),
        );

        // iaRenovados já calculado acima (por telefone) para renov_ia e renovacao.

        if (q.key === "lembrete_d1") {
          const activeLembreteRows = await loadLembreteD1ActiveConversations();
          emAt = activeLembreteRows.length;
        }


        // Contagens por resultado (somente filas que usam o campo `outcome`, ex.: comercial)
        if (q.key === "comercial") {
          const baseOutcome = () =>
            (supabase as any)
              .from("whatsapp_conversations")
              .select("id", { count: "exact", head: true })
              .eq("queue_key", q.key)
              .gte("closed_at", startOfMonthSP);
          const [vRes, pRes, sRes] = await Promise.all([
            baseOutcome().eq("outcome", "vencemos"),
            baseOutcome().eq("outcome", "perdemos"),
            baseOutcome().eq("outcome", "parou_interagir"),
          ]);
          vencemos = vRes.count ?? 0;
          perdemos = pRes.count ?? 0;
          parouInteragir = sRes.count ?? 0;
        }
      } else if (q.conversations_table === "contratos_renovacao") {
        const { data } = await (supabase as any)
          .from("contratos_renovacao")
          .select("id,status_negociacao,responsavel_user_id,ultimo_contato_at,created_at")
          .limit(2000);
        const list = ((data as any[]) ?? []);
        const isClosed = (s: string) =>
          ["finalizado", "renovado", "perdido", "encerrado", "cancelado"].includes((s || "").toLowerCase());
        fila = list.filter((c) => !c.responsavel_user_id && !isClosed(c.status_negociacao)).length;
        emAt = list.filter((c) => c.responsavel_user_id && !isClosed(c.status_negociacao)).length;
        aguardPag = 0;
        encerradas = list.filter(
          (c) => isClosed(c.status_negociacao) && c.ultimo_contato_at && c.ultimo_contato_at >= startOfMonthSP,
        ).length;
      } else if (q.conversations_table === "retencao_final_alvo") {
        const { data } = await (supabase as any)
          .from("retencao_final_alvo")
          .select("id,status,assigned_to,last_message_at,created_at")
          .limit(2000);
        const list = ((data as any[]) ?? []);
        const isClosed = (s: string) =>
          ["retido", "perdido", "encerrado", "cancelado", "finalizado"].includes((s || "").toLowerCase());
        fila = list.filter((c) => !c.assigned_to && !isClosed(c.status)).length;
        emAt = list.filter((c) => c.assigned_to && !isClosed(c.status)).length;
        aguardPag = 0;
        encerradas = list.filter(
          (c) => isClosed(c.status) && c.last_message_at && c.last_message_at >= startOfMonthSP,
        ).length;
      }

      // Renov_IA: override "Renovados" com a contagem oficial do IXC (mesmo filtro da dashboard)
      if (q.key === "renov_ia") {
        try {
          const dataIni = (startOfMonthSP || periodStartISO).slice(0, 10);
          const dataFim = new Date(
            new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" })
          ).toISOString().slice(0, 10);
          const { data: ixcData } = await (supabase as any).functions.invoke("renovacao-count-ixc", {
            body: { data_ini: dataIni, data_fim: dataFim },
          });
          const periodo = Number(ixcData?.periodo);
          if (Number.isFinite(periodo)) iaRenovados = periodo;
        } catch (err) {
          console.warn("[renov_ia] falha ao consultar renovacao-count-ixc, mantendo contagem local", err);
        }
      }


      setQueueStats({
        fila,
        em_atendimento: emAt,
        aguardando_pagamento: aguardPag,
        encerradas_periodo: encerradas,
        vencemos,
        perdemos,
        parou_interagir: parouInteragir,
        ia_renovados: iaRenovados,
        renovados_humanos: renovadosHumanos,
        tma_min: tma,
        fr_min: fr,
      });
    } catch (e) {
      console.warn("loadQueueStats failed", e);
    }
  };

  const loadConversations = async (q: Queue) => {
    try {
      let rows: ConvRow[] = [];
      if (q.conversations_table === "k2cob_conversations") {
        const { data } = await supabase
          .from("k2cob_conversations")
          .select("id,client_name,phone,status,last_message_at,unread_count,assigned_to")
          .in("status", ["em_atendimento", "open", "pending", "waiting", "aguardando"])
          .order("last_message_at", { ascending: false, nullsFirst: false })
          .limit(50);
        rows = ((data as any) ?? []) as ConvRow[];
      } else if (q.conversations_table === "contratos_renovacao") {
        const { data } = await (supabase as any)
          .from("contratos_renovacao")
          .select("id,cliente_nome,cliente_telefone,status_negociacao,ultimo_contato_at,responsavel_user_id")
          .in("status_negociacao", ["em_negociacao", "pendente", "iniciado"])
          .order("ultimo_contato_at", { ascending: false, nullsFirst: false })
          .limit(50);
        rows = ((data as any) ?? []).map((r: any) => ({
          id: r.id,
          client_name: r.cliente_nome,
          phone: r.cliente_telefone,
          status: r.status_negociacao,
          last_message_at: r.ultimo_contato_at,
          assigned_to: r.responsavel_user_id,
        }));
      } else if (q.conversations_table === "retencao_final_alvo") {
        const { data } = await (supabase as any)
          .from("retencao_final_alvo")
          .select("id,client_name,phone,status,last_message_at,sent_at,scheduled_send_at,assigned_to")
          .in("status", ["ready", "sent", "responded", "encaminhado"])
          .order("last_message_at", { ascending: false, nullsFirst: false })
          .limit(50);
        rows = ((data as any) ?? []).map((r: any) => ({
          id: r.id,
          client_name: r.client_name,
          phone: r.phone ?? "—",
          status: r.status,
          last_message_at: r.last_message_at || r.sent_at || r.scheduled_send_at,
          assigned_to: r.assigned_to,
        }));
      } else if (q.conversations_table === "whatsapp_conversations") {
        const { data } = await (supabase as any)
          .from("whatsapp_conversations")
          .select("id,phone,status,last_message_at,assigned_to,queue_key,human_handoff,leads(name)")
          .eq("queue_key", q.key)
          .order("last_message_at", { ascending: false, nullsFirst: false })
          .limit(200);
        let wcRows: any[] = (data as any) ?? [];

        // Filas Renovação e Renov_IA: só entram conversas em que o cliente já interagiu (mensagem inbound).
        if ((q.key === "renovacao" || q.key === "renov_ia") && wcRows.length > 0) {
          const ids = wcRows.map((r) => r.id);
          const { data: inboundMsgs } = await (supabase as any)
            .from("whatsapp_messages")
            .select("conversation_id")
            .in("conversation_id", ids)
            .eq("role", "user");
          const withInbound = new Set(((inboundMsgs as any[]) ?? []).map((m) => m.conversation_id));
          wcRows = wcRows.filter((r) => withInbound.has(r.id)).slice(0, 50);
        } else {
          wcRows = wcRows.slice(0, 50);
        }

        if (q.key === "lembrete_d1") {
          rows = (await loadLembreteD1ActiveConversations()).slice(0, 50);
          setConversations(rows);
          return;
        }



        const phones = wcRows.map((r) => r.phone).filter(Boolean) as string[];
        const localPhones = Array.from(
          new Set(phones.map((p) => (p.startsWith("55") ? p.slice(2) : p))),
        );
        const nameByPhone = new Map<string, string>();
        if (localPhones.length > 0) {
          const { data: contacts } = await (supabase as any)
            .from("installation_contacts")
            .select("phone,client_name")
            .in("phone", localPhones);
          ((contacts as any) ?? []).forEach((c: any) => {
            if (c.phone && c.client_name) nameByPhone.set(c.phone, c.client_name);
          });
        }

        // Fallback: nomes em churn_campaigns por conversation_id (fila comercial vem daí)
        const convIds = wcRows.map((r) => r.id);
        const nameByConvId = new Map<string, string>();
        if (convIds.length > 0) {
          const { data: churn } = await (supabase as any)
            .from("churn_campaigns")
            .select("conversation_id,client_name")
            .in("conversation_id", convIds);
          ((churn as any) ?? []).forEach((c: any) => {
            if (c.conversation_id && c.client_name) nameByConvId.set(c.conversation_id, c.client_name);
          });
        }
        // Fallback adicional: nome em churn_campaigns por telefone normalizado
        const nameByPhoneFull = new Map<string, string>();
        if (phones.length > 0) {
          const { data: churn2 } = await (supabase as any)
            .from("churn_campaigns")
            .select("phone,client_name")
            .in("phone", phones);
          ((churn2 as any) ?? []).forEach((c: any) => {
            if (c.phone && c.client_name && !nameByPhoneFull.has(c.phone))
              nameByPhoneFull.set(c.phone, c.client_name);
          });
        }

        // Fallback específico filas Renovação/Renov_IA: nomes em contratos_renovacao por telefone local
        const nameByRenovacaoPhone = new Map<string, string>();
        if ((q.key === "renovacao" || q.key === "renov_ia") && localPhones.length > 0) {
          const { data: ren } = await (supabase as any)
            .from("contratos_renovacao")
            .select("cliente_telefone,cliente_nome")
            .in("cliente_telefone", localPhones);
          ((ren as any) ?? []).forEach((c: any) => {
            if (c.cliente_telefone && c.cliente_nome && !nameByRenovacaoPhone.has(c.cliente_telefone))
              nameByRenovacaoPhone.set(c.cliente_telefone, c.cliente_nome);
          });
        }

        // Fallback filas Lembrete D-1 / Suporte HD1: nomes em lembrete_vencimento_alvo por telefone
        const nameByLembretePhone = new Map<string, string>();
        if ((q.key === "lembrete_d1" || q.key === "suporte_hd1") && phones.length > 0) {
          try {
            const { data: lemb } = await (supabase as any)
              .from("lembrete_vencimento_alvo")
              .select("phone,client_name")
              .in("phone", phones);
            ((lemb as any) ?? []).forEach((c: any) => {
              if (c.phone && c.client_name && !nameByLembretePhone.has(c.phone))
                nameByLembretePhone.set(c.phone, c.client_name);
            });
          } catch { /* tabela pode não existir ainda */ }
        }



        rows = wcRows.map((r: any) => {
          const local = r.phone?.startsWith("55") ? r.phone.slice(2) : r.phone;
          return {
            id: r.id,
            client_name:
              r.leads?.name ??
              nameByConvId.get(r.id) ??
              nameByPhone.get(local) ??
              nameByPhoneFull.get(r.phone) ??
              nameByRenovacaoPhone.get(local) ??
              nameByLembretePhone.get(r.phone) ??
              null,

            phone: r.phone,
            status: r.human_handoff ? "handoff" : r.status,
            last_message_at: r.last_message_at,
            assigned_to: r.assigned_to,
          };
        });
      } else {
        rows = [];
      }

      // Resolve nomes dos atendentes responsáveis
      const assigneeIds = Array.from(
        new Set(rows.map((r) => r.assigned_to).filter(Boolean) as string[]),
      );
      if (assigneeIds.length > 0) {
        const { data: profs } = await (supabase as any)
          .from("profiles_public")
          .select("user_id,name")
          .in("user_id", assigneeIds);
        const nameByUser = new Map<string, string>();
        ((profs as any[]) ?? []).forEach((p) => {
          nameByUser.set(p.user_id, p.name || p.user_id.slice(0, 8));
        });
        rows = rows.map((r) => ({
          ...r,
          assigned_name: r.assigned_to ? nameByUser.get(r.assigned_to) ?? null : null,
        }));
      }

      setConversations(rows);
    } catch (e) {
      console.warn("loadConversations failed", e);
      setConversations([]);
    }
  };


  useEffect(() => {
    load();
  }, [queueKey]);

  // Recarrega apenas os KPIs quando o período muda (evita reload total da fila).
  useEffect(() => {
    if (!queue) return;
    if (queue.key !== "renovacao" && queue.key !== "renov_ia") return;
    loadQueueStats(queue);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodKey, queue?.key]);

  // tick para "tempo desde"
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  // reset page when conversations change
  useEffect(() => {
    setPage(1);
  }, [conversations.length]);

  // mantém openedConv em sincronia com a lista recarregada (assigned_to, status…)
  useEffect(() => {
    if (!openedConv) return;
    const fresh = conversations.find((c) => c.id === openedConv.id);
    if (fresh && fresh !== openedConv) setOpenedConv(fresh);
  }, [conversations, openedConv]);

  // Estimativa mensal da fila lembrete_d1 (base títulos históricos + status dos alvos)
  useEffect(() => {
    if (queue?.key !== "lembrete_d1") return;
    let cancelled = false;
    const load = async () => {
      const { data, error } = await (supabase.rpc as any)("lembrete_d1_estimativa_mes", {});
      if (cancelled) return;
      if (error || !data || !data[0]) {
        setLembreteEstimate({ proj: 0, sent: 0, pending: 0, skipped: 0 });
        return;
      }
      const r = data[0];
      setLembreteEstimate({
        proj: Number(r.total_titulos_mes ?? 0),
        sent: Number(r.sent_alvo ?? 0),
        pending: Number(r.pending_alvo ?? 0),
        skipped: Number(r.skipped_alvo ?? 0),
      });
    };
    load();
    const t = setInterval(load, 60_000);
    return () => { cancelled = true; clearInterval(t); };
  }, [queue?.key, estimateOpen]);

  // Contagem de falhas por fila (para o KpiTile "Falha / Enriquecer")
  useEffect(() => {
    if (!queue) return;
    let cancelled = false;
    const load = async () => {
      try {
        let count = 0;
        if (queue.key === "lembrete_d1") {
          const { count: c } = await (supabase as any)
            .from("lembrete_vencimento_outreach")
            .select("id", { count: "exact", head: true })
            .in("wa_status", ["failed", "error"]);
          count = c ?? 0;
        } else if (queue.conversations_table === "whatsapp_conversations") {
          const { data: convs } = await (supabase as any)
            .from("whatsapp_conversations")
            .select("id")
            .eq("queue_key", queue.key)
            .limit(20000);
          const ids = ((convs as any[]) ?? []).map((c) => c.id);
          if (ids.length) {
            let total = 0;
            for (let i = 0; i < ids.length; i += 500) {
              const { count: c } = await (supabase as any)
                .from("whatsapp_messages")
                .select("id", { count: "exact", head: true })
                .in("conversation_id", ids.slice(i, i + 500))
                .in("status", ["failed", "error"]);
              total += c ?? 0;
            }
            count = total;
          }
        } else if (queue.conversations_table === "k2cob_conversations") {
          const { count: c } = await (supabase as any)
            .from("k2cob_conversations")
            .select("id", { count: "exact", head: true })
            .in("status", ["falha_envio", "failed", "erro_envio"]);
          count = c ?? 0;
        }
        if (!cancelled) setFailuresCount(count);
      } catch {
        if (!cancelled) setFailuresCount(0);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [queue?.key, queue?.conversations_table, failuresOpen]);



  // realtime: agentes da fila
  useEffect(() => {
    if (!queueKey) return;
    const ch = supabase
      .channel(`k2talks_agents_${queueKey}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "k2talks_queue_agents", filter: `queue_key=eq.${queueKey}` },
        () => load(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "k2cob_agent_presence" },
        () => load(),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [queueKey]);

  const openAddAgent = async () => {
    const { data } = await (supabase as any)
      .from("profiles_public")
      .select("user_id,name,department")
      .order("name");
    const assigned = new Set(agents.map((a) => a.user_id));
    setAvailableProfiles(
      ((data as any[]) ?? []).filter((p) => !assigned.has(p.user_id)),
    );
    setNewAgentId("");
    setNewAgentRole("operador");
    setAddOpen(true);
  };

  const addAgent = async () => {
    if (!newAgentId || !queueKey) return;
    const { error } = await supabase.from("k2talks_queue_agents" as any).insert({
      queue_key: queueKey,
      user_id: newAgentId,
      role_in_queue: newAgentRole,
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Agente adicionado.");
    setAddOpen(false);
    load();
  };

  const removeAgent = async (a: AgentRow) => {
    if (!confirm(`Remover ${a.profile?.name || "agente"} da fila?`)) return;
    const { error } = await supabase
      .from("k2talks_queue_agents" as any)
      .delete()
      .eq("id", a.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Agente removido.");
    load();
  };

  const handleClaim = async (c: ConvRow) => {
    if (!user?.id || !queue) return;
    setActingId(c.id);
    try {
      const table = queue.conversations_table;
      if (table === "k2cob_conversations") {
        if (!c.assigned_to) {
          const { error } = await supabase.rpc("k2cob_claim" as any, { _conversation_id: c.id });
          if (error) throw error;
        } else {
          const { error } = await supabase.rpc("k2cob_transfer" as any, {
            _conversation_id: c.id,
            _to_user_id: user.id,
            _note: "Supervisor assumiu o atendimento.",
          });
          if (error) throw error;
        }
      } else if (table === "contratos_renovacao") {
        const { error } = await (supabase as any)
          .from("contratos_renovacao")
          .update({ responsavel_user_id: user.id })
          .eq("id", c.id);
        if (error) throw error;
      } else {
        const { error } = await (supabase as any)
          .from(table)
          .update({ assigned_to: user.id })
          .eq("id", c.id);
        if (error) throw error;
      }
      toast.success(c.assigned_to ? "Você assumiu este atendimento." : "Atendimento assumido.");
      await loadConversations(queue);
    } catch (e: any) {
      toast.error(e?.message || "Falha ao atender.");
    } finally {
      setActingId(null);
    }
  };

  const openTransfer = (c: ConvRow) => {
    setTransferTarget(c);
    setTransferToUserId("");
  };

  const submitTransfer = async () => {
    if (!queue || !transferTarget || !transferToUserId) return;
    setActingId(transferTarget.id);
    try {
      const table = queue.conversations_table;
      if (table === "k2cob_conversations") {
        const { error } = await supabase.rpc("k2cob_transfer" as any, {
          _conversation_id: transferTarget.id,
          _to_user_id: transferToUserId,
          _note: "Transferência via fila K2Talks.",
        });
        if (error) throw error;
      } else if (table === "contratos_renovacao") {
        const { error } = await (supabase as any)
          .from("contratos_renovacao")
          .update({ responsavel_user_id: transferToUserId })
          .eq("id", transferTarget.id);
        if (error) throw error;
      } else {
        const { error } = await (supabase as any)
          .from(table)
          .update({ assigned_to: transferToUserId })
          .eq("id", transferTarget.id);
        if (error) throw error;
      }
      toast.success("Conversa transferida.");
      setTransferTarget(null);
      await loadConversations(queue);
    } catch (e: any) {
      toast.error(e?.message || "Falha ao transferir.");
    } finally {
      setActingId(null);
    }
  };

  const visibleConversations = useMemo(() => {
    if (!isQueueOperator) return conversations;
    // Operador vê: as conversas dele + as ainda sem responsável (disponíveis para assumir).
    return conversations.filter(
      (c) => !c.assigned_to || c.assigned_to === user?.id,
    );
  }, [conversations, isQueueOperator, user?.id]);

  const stats = useMemo(() => {
    const online = agents.filter((a) => {
      if (!a.presence) return false;
      const last = new Date(a.presence.last_heartbeat).getTime();
      return now - last < ONLINE_WINDOW_MS && a.presence.status === "online";
    }).length;
    const waiting = visibleConversations.filter((c) => !c.assigned_to).length;
    const inProgress = visibleConversations.filter((c) => !!c.assigned_to).length;
    return { online, total: agents.length, waiting, inProgress };
  }, [agents, visibleConversations, now]);

  const sortedAgents = useMemo(() => {
    const getRank = (a: AgentRow) => {
      if (!a.presence) return 3;
      const last = new Date(a.presence.last_heartbeat).getTime();
      const fresh = now - last < ONLINE_WINDOW_MS;
      if (!fresh) return 3;
      if (a.presence.status === "online") return 0;
      if (a.presence.status === "pausa") return 1;
      if (a.presence.status === "ausente") return 2;
      return 3;
    };
    return [...agents].sort((a, b) => getRank(a) - getRank(b));
  }, [agents, now]);

  const agentOpenCount = useMemo(() => {
    const map = new Map<string, number>();
    conversations.forEach((c) => {
      if (c.assigned_to) {
        map.set(c.assigned_to, (map.get(c.assigned_to) || 0) + 1);
      }
    });
    return map;
  }, [conversations]);

  const Icon = (queue?.icon && ICONS[queue.icon]) || MessagesSquare;
  const color = queue?.color || "#06b6d4";

  if (!loading && queue && !canManage && queueRoleLoading) {
    return (
      <div className="crm-scope min-h-screen bg-[#02060f] text-slate-100">
        <DashboardHeader onMenuToggle={() => setMobileOpen(true)} />
        <DashboardSidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />
        <main className="md:pl-16 pt-14">
          <div className="flex items-center justify-center py-16 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin mr-2" />
            Carregando atendimento...
          </div>
        </main>
      </div>
    );
  }

  // Detalhe da fila (cards informativos, agentes online, adicionar agente, lista de
  // conversas em aberto). O atendimento real acontece na aba "Atendimento" do
  // K2Talks via K2TalksAgentWorkspace — aqui voltamos à visão clássica que o
  // supervisor/admin usava antes para gerir a fila.

  return (
    <div className="crm-scope min-h-screen bg-[#02060f] text-slate-100">
      <DashboardHeader onMenuToggle={() => setMobileOpen(true)} />
      <DashboardSidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />

      <main className="md:pl-16 pt-14">
        <div className="max-w-[1400px] mx-auto p-3 md:p-6">
          <div className="flex items-center gap-3 mb-4">
            <Button variant="ghost" size="sm" onClick={() => navigate("/k2talks?tab=filas")} className="gap-2">
              <ArrowLeft className="h-4 w-4" />
              K2Talks
            </Button>
            <span className="text-muted-foreground">/</span>
            <span className="text-sm font-medium">{queue?.name || queueKey}</span>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-16 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin mr-2" />
              Carregando fila...
            </div>
          ) : !queue ? (
            <Card className="p-8 text-center text-muted-foreground">Fila não encontrada.</Card>
          ) : (
            <>
              <Card
                className="relative p-5 border border-slate-700/60 bg-slate-900/70 mb-5 overflow-hidden"
                style={{
                  borderTopColor: color,
                  borderTopWidth: 4,
                  boxShadow: `0 1px 0 0 ${color}22 inset`,
                }}
              >
                <div
                  className="absolute inset-x-0 top-0 h-28 opacity-40 pointer-events-none"
                  style={{ background: `radial-gradient(120% 80% at 0% 0%, ${color}33, transparent 60%)` }}
                />
                <div className="relative flex items-start justify-between gap-4 flex-wrap">
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className="h-12 w-12 rounded-xl flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: `${color}26`,
                        color: color,
                        boxShadow: `inset 0 0 0 1px ${color}55`,
                      }}
                    >
                      <Icon className="h-6 w-6" />
                    </div>
                    <div className="min-w-0">
                      <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2 flex-wrap">
                        {queue.name}
                        {persona && (
                          <Badge
                            className="gap-1 text-[10px] border-0 font-semibold"
                            style={{ backgroundColor: `${color}33`, color: color }}
                          >
                            <Bot className="h-3 w-3" />
                            {persona.name}
                          </Badge>
                        )}
                      </h1>
                      <p className="text-sm text-slate-300 mt-1.5">{queue.description}</p>
                      <div className="flex flex-wrap gap-1.5 mt-2.5">
                        {queue.allowed_roles.map((r) => (
                          <Badge key={r} className="text-[10px] bg-slate-700/70 text-slate-100 border-0">
                            {r}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-col gap-2">
                    {queue.route_path && (
                      <>
                        <Button asChild variant="default" size="sm" className="gap-2 relative">
                          <Link to={queue.route_path}>
                            Abrir workspace
                            <ExternalLink className="h-4 w-4" />
                          </Link>
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="gap-2 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10 hover:text-emerald-200"
                          onClick={() => load()}
                          disabled={loading}
                        >
                          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                          Atualizar
                        </Button>
                      </>
                    )}
                    {showPeriodFilter && (
                      <Select value={periodKey} onValueChange={(v) => setPeriodKey(v as any)}>
                        <SelectTrigger className="h-8 text-xs bg-slate-900/70 border-slate-700 text-slate-200">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="hoje">Hoje</SelectItem>
                          <SelectItem value="mes">Mês atual</SelectItem>
                          <SelectItem value="3m">Últimos 3 meses</SelectItem>
                          <SelectItem value="6m">Últimos 6 meses</SelectItem>
                          <SelectItem value="ano">Este ano</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                </div>
              </Card>

              {!isQueueOperator && (() => {
                const isK2cob = queue.conversations_table === "k2cob_conversations";
                const isComercial = queue.key === "comercial";
                const isRenovIaQueue = queue.key === "renov_ia";
                const isRenovacaoQueue = queue.key === "renovacao";
                const fmtDur = (m: number | null) => {
                  if (m == null) return "—";
                  if (m < 60) return `${m} min`;
                  const h = Math.floor(m / 60);
                  const r = m % 60;
                  return r ? `${h}h ${r}m` : `${h}h`;
                };
                return (
                  <div className={cn("grid grid-cols-2 md:grid-cols-4 gap-3 mb-5", isComercial ? "lg:grid-cols-9" : (isRenovIaQueue || isRenovacaoQueue) ? "lg:grid-cols-8" : "lg:grid-cols-7")}>


                    <KpiTile
                      label="Agentes online"
                      value={
                        <>
                          {stats.online}
                          <span className="text-base text-slate-500 font-normal">/{stats.total}</span>
                        </>
                      }
                      tone="emerald"
                      icon={<Users className="h-4 w-4" />}
                    />
                    <KpiTile
                      label="Fila"
                      value={queueStats.fila}
                      tone="amber"
                      icon={<Inbox className="h-4 w-4" />}
                      onClick={() => setBucket("fila")}
                    />
                    <KpiTile
                      label="Em atendimento"
                      value={queueStats.em_atendimento}
                      tone="cyan"
                      icon={<Headset className="h-4 w-4" />}
                      onClick={() => setBucket("em_atendimento")}
                    />
                    {isK2cob && (
                      <KpiTile
                        label="Aguardando pagamento"
                        value={queueStats.aguardando_pagamento}
                        tone="amber"
                        icon={<Clock className="h-4 w-4" />}
                        hint="PIX enviado, aguardando confirmação"
                        onClick={() => setBucket("aguardando_pagamento")}
                      />
                    )}
                    <KpiTile
                      label="Encerradas no período"
                      value={queueStats.encerradas_periodo}
                      tone="emerald"
                      icon={<CheckCircle2 className="h-4 w-4" />}
                      hint="Finalizadas no mês atual"
                      onClick={() => setBucket("encerradas_periodo")}
                    />
                    {isRenovIaQueue && (
                      <KpiTile
                        label="Renovados (IA)"
                        value={queueStats.ia_renovados}
                        tone="emerald"
                        icon={<CheckCircle2 className="h-4 w-4" />}
                        hint="Contratos assinados no mês pelo fluxo da Cecília (double-check humano é apenas segurança)."
                        onClick={() => setBucket("ia_renovados")}
                      />
                    )}
                    {isRenovacaoQueue && (
                      <KpiTile
                        label="Renovados"
                        value={queueStats.renovados_humanos}
                        tone="emerald"
                        icon={<CheckCircle2 className="h-4 w-4" />}
                        hint="Contratos renovados no mês com toque humano (double-check ou condução manual)."
                      />
                    )}
                    {isComercial && (
                      <>
                        <KpiTile
                          label="Vencemos"
                          value={queueStats.vencemos}
                          tone="emerald"
                          icon={<CheckCircle2 className="h-4 w-4" />}
                          hint="Encerradas como Vencemos (mês)"
                          onClick={() => setBucket("outcome_vencemos")}
                        />
                        <KpiTile
                          label="Perdemos"
                          value={queueStats.perdemos}
                          tone="amber"
                          icon={<Inbox className="h-4 w-4" />}
                          hint="Encerradas como Perdemos (mês)"
                          onClick={() => setBucket("outcome_perdemos")}
                        />
                        <KpiTile
                          label="Parou de interagir"
                          value={queueStats.parou_interagir}
                          tone="violet"
                          icon={<Clock className="h-4 w-4" />}
                          hint="Encerradas como Parou de interagir (mês)"
                          onClick={() => setBucket("outcome_parou")}
                        />
                      </>
                    )}
                    {queue.key === "lembrete_d1" && (
                      <>
                        <KpiTile
                          label="Estimativa mês"
                          value={
                            <>
                              {(lembreteEstimate?.proj ?? 0).toLocaleString("pt-BR")}
                              <span className="text-sm text-slate-500 font-normal"> títulos</span>
                            </>
                          }
                          tone="sky"
                          icon={<Timer className="h-4 w-4" />}
                          hint="Total de vencimentos no mês (base cobrança)"
                          onClick={() => setEstimateOpen(true)}
                        />
                        <KpiTile
                          label="Enviados"
                          value={
                            <>
                              {(lembreteEstimate?.sent ?? 0).toLocaleString("pt-BR")}
                              <span className="text-sm text-slate-500 font-normal">
                                {" "}/ {((lembreteEstimate?.sent ?? 0) + (lembreteEstimate?.pending ?? 0) + (lembreteEstimate?.skipped ?? 0)).toLocaleString("pt-BR")}
                              </span>
                            </>
                          }
                          tone="emerald"
                          icon={<CheckCircle2 className="h-4 w-4" />}
                          hint={`Pendentes: ${(lembreteEstimate?.pending ?? 0).toLocaleString("pt-BR")} · Sem telefone: ${(lembreteEstimate?.skipped ?? 0).toLocaleString("pt-BR")}`}
                          onClick={() => setEnviadosOpen(true)}
                        />
                      </>
                    )}
                    <KpiTile
                      label="TMA"
                      value={fmtDur(queueStats.tma_min)}
                      tone="violet"
                      icon={<Timer className="h-4 w-4" />}
                      hint="Tempo médio de atendimento"
                    />
                    <KpiTile
                      label="1ª resposta"
                      value={fmtDur(queueStats.fr_min)}
                      tone="sky"
                      icon={<Clock className="h-4 w-4" />}
                      hint="Da entrada à atribuição"
                    />
                    <KpiTile
                      label="Falha / Enriquecer"
                      value={failuresCount.toLocaleString("pt-BR")}
                      tone="amber"
                      icon={<AlertTriangle className="h-4 w-4" />}
                      hint="Envios com falha — exportar/enriquecer via Lemit"
                      onClick={() => setFailuresOpen(true)}
                    />
                  </div>
                );
              })()}

              {!isQueueOperator && queueKey === "renovacao" && (
                <div className="mb-5">
                  <RenovacaoOutreachKpis />
                </div>
              )}

              {isQueueOperator && (
                <div className="grid grid-cols-2 gap-3 mb-5">
                  <Card className="p-4 bg-slate-900/70 border border-slate-700/60">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 font-medium">Minhas conversas</div>
                    <div className="text-3xl font-bold text-cyan-400 mt-1">{stats.inProgress}</div>
                  </Card>
                  <Card className="p-4 bg-slate-900/70 border border-slate-700/60">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 font-medium">Disponíveis para atender</div>
                    <div className="text-3xl font-bold text-amber-400 mt-1">{stats.waiting}</div>
                  </Card>
                </div>
              )}

              <div className={`grid gap-4 ${isQueueOperator ? "" : "lg:grid-cols-5"}`}>
                {!isQueueOperator && (
                <Card className="p-4 bg-slate-900/70 border border-slate-700/60 lg:col-span-2">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                      <Users className="h-4 w-4" style={{ color }} />
                      Agentes da fila
                      <Badge className="bg-slate-700/70 text-slate-100 border-0 text-[10px]">
                        {agents.length}
                      </Badge>
                    </h3>
                    {isAdmin && (
                      <Button
                        size="sm"
                        onClick={openAddAgent}
                        className="gap-1.5 h-7 text-xs font-semibold border-0 text-white hover:opacity-90"
                        style={{ backgroundColor: color }}
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        Adicionar
                      </Button>
                    )}
                  </div>

                  {agents.length === 0 ? (
                    <div className="text-sm text-slate-400 py-8 text-center">
                      Nenhum agente associado.{" "}
                      {isAdmin && (
                        <button onClick={openAddAgent} className="text-cyan-400 hover:underline font-medium">
                          Adicionar agora
                        </button>
                      )}
                    </div>
                  ) : (
                    <ul className="space-y-2">
                      {sortedAgents.map((a) => {
                        const hbFresh =
                          a.presence && now - new Date(a.presence.last_heartbeat).getTime() < ONLINE_WINDOW_MS;
                        const presenceStatus = hbFresh ? (a.presence?.status as string) : "offline";
                        const isOnline = presenceStatus === "online";
                        const dotColor =
                          presenceStatus === "online"
                            ? "bg-emerald-400"
                            : presenceStatus === "pausa"
                            ? "bg-amber-400"
                            : presenceStatus === "ausente"
                            ? "bg-slate-300"
                            : "bg-slate-600";
                        const statusLabel =
                          presenceStatus === "online"
                            ? "online agora"
                            : presenceStatus === "pausa"
                            ? "em pausa"
                            : presenceStatus === "ausente"
                            ? "ausente"
                            : a.presence?.last_heartbeat
                            ? `offline · visto há ${formatDistanceToNow(new Date(a.presence.last_heartbeat), { locale: ptBR })}`
                            : "offline";
                        const isPresenceOnly = a.id.startsWith("presence:");
                        const openCount = agentOpenCount.get(a.user_id) || 0;
                        return (
                          <li
                            key={a.id}
                            className="flex items-center gap-3 p-2.5 rounded-lg border border-slate-700/60 bg-slate-950/60 hover:bg-slate-900/80 transition-colors"
                          >
                            <div className="relative">
                              <Avatar className="h-10 w-10 ring-1 ring-slate-700">
                                <AvatarImage src={a.profile?.avatar_url ?? undefined} />
                                <AvatarFallback className="text-xs font-semibold bg-slate-700 text-slate-100">
                                  {(a.profile?.name || "?").slice(0, 2).toUpperCase()}
                                </AvatarFallback>
                              </Avatar>
                              <span
                                className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-slate-950 ${dotColor}`}
                                title={statusLabel}
                              />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-semibold text-white truncate flex items-center gap-2">
                                {a.profile?.name || "Sem nome"}
                                {openCount > 0 && (
                                  <Badge
                                    className="text-[10px] border-0 font-bold"
                                    style={{ backgroundColor: `${color}33`, color: color }}
                                  >
                                    {openCount}
                                  </Badge>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-400 flex items-center gap-2">
                                <span className="truncate">{(a.profile as any)?.department || ""}</span>
                                <Badge
                                  className="text-[9px] py-0 border-0"
                                  style={
                                    isPresenceOnly
                                      ? { backgroundColor: "#334155", color: "#cbd5e1" }
                                      : { backgroundColor: `${color}33`, color: color }
                                  }
                                >
                                  {a.role_in_queue}
                                </Badge>
                              </div>
                              <div className="text-[10px] text-slate-500 mt-0.5">{statusLabel}</div>
                            </div>
                            {isAdmin && !isPresenceOnly && (
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => removeAgent(a)}
                                className="text-destructive hover:text-destructive h-7 w-7"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Card>
                )}

                <Card className={`p-4 bg-slate-900/70 border border-slate-700/60 ${isQueueOperator ? "" : "lg:col-span-3"}`}>
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                      <MessagesSquare className="h-4 w-4" style={{ color }} />
                      {isQueueOperator ? "Meus atendimentos e disponíveis" : "Fila atual de clientes"}
                      <Badge className="bg-slate-700/70 text-slate-100 border-0 text-[10px]">
                        {visibleConversations.length}
                      </Badge>
                    </h3>
                  </div>

                  {visibleConversations.length === 0 ? (
                    <div className="text-sm text-slate-400 py-8 text-center">
                      {isQueueOperator
                        ? "Nenhuma conversa atribuída a você nem disponível para atendimento agora."
                        : "Sem conversas em aberto nesta fila."}
                    </div>
                  ) : (
                    <div className="max-h-[480px] overflow-y-auto -mx-1 px-1">
                      <ul className="space-y-1.5">
                        {(() => {
                          const totalPages = Math.ceil(visibleConversations.length / pageSize);
                          const safePage = Math.min(page, totalPages || 1);
                          const start = (safePage - 1) * pageSize;
                          const paginated = visibleConversations.slice(start, start + pageSize);
                          return (
                            <>
                              {paginated.map((c) => (
                                <li
                                  key={c.id}
                                  onClick={() => setOpenedConv(c)}
                                  className="flex items-center justify-between gap-3 p-2.5 rounded-lg border border-slate-700/60 bg-slate-950/60 hover:border-cyan-500/40 hover:bg-slate-900/80 cursor-pointer transition-colors"
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="text-sm font-semibold text-white truncate">
                                      {c.client_name || c.phone}
                                    </div>
                                    <div className="text-[11px] text-slate-400">
                                      {c.phone}
                                      {c.last_message_at && (
                                        <>
                                          {" · "}
                                          {formatDistanceToNow(new Date(c.last_message_at), {
                                            locale: ptBR,
                                            addSuffix: true,
                                          })}
                                        </>
                                      )}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {!!c.unread_count && c.unread_count > 0 && (
                                      <Badge className="bg-emerald-500 text-white text-[10px] h-5">
                                        {c.unread_count}
                                      </Badge>
                                    )}
                                    <Badge
                                      className="text-[10px] border-0 font-medium"
                                      style={
                                        c.assigned_to
                                          ? { backgroundColor: `${color}33`, color: color }
                                          : { backgroundColor: "#78350f", color: "#fcd34d" }
                                      }
                                    >
                                      {c.assigned_to
                                        ? `em atendimento · ${c.assigned_name || "responsável"}`
                                        : c.status || "aguardando"}
                                    </Badge>

                                  </div>

                                </li>
                              ))}
                              {totalPages > 1 && (
                                <li className="pt-3">
                                  <div className="flex items-center justify-center gap-2 flex-wrap">
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="default"
                                      disabled={page <= 1}
                                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                                    >
                                      ← Anterior
                                    </Button>
                                    {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => {
                                      const active = p === (page <= totalPages ? page : totalPages);
                                      return (
                                        <Button
                                          key={p}
                                          type="button"
                                          size="sm"
                                          variant={active ? "default" : "outline"}
                                          className={
                                            active
                                              ? ""
                                              : "border-primary/40 text-primary hover:bg-primary/10"
                                          }
                                          onClick={() => setPage(p)}
                                        >
                                          {p}
                                        </Button>
                                      );
                                    })}
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="default"
                                      disabled={page >= totalPages}
                                      onClick={() =>
                                        setPage((p) => Math.min(totalPages, p + 1))
                                      }
                                    >
                                      Próxima →
                                    </Button>
                                  </div>
                                </li>
                              )}
                            </>
                          );
                        })()}
                      </ul>
                    </div>
                  )}
                </Card>
              </div>
            </>
          )}
        </div>
      </main>

      {queue?.conversations_table === "k2cob_conversations" && (
        <K2CobSupervisorCardModal
          open={bucket !== null && !bucket.startsWith("outcome_")}
          onOpenChange={(o) => !o && setBucket(null)}
          bucket={bucket && !bucket.startsWith("outcome_") ? (bucket as any) : null}
          paidIds={new Set<string>()}
          onPaidActed={() => {}}
        />
      )}
      {queue && queue.conversations_table !== "k2cob_conversations" && bucket && (
        <QueueBucketModal
          open={!!bucket}
          onOpenChange={(o) => !o && setBucket(null)}
          bucket={bucket as any}
          queue={queue}
          periodStartISO={showPeriodFilter ? periodStartISO : undefined}
          periodLabel={showPeriodFilter ? periodLabel : undefined}
          onOpenConv={(c) => {
            setBucket(null);
            setOpenedConv(c);
          }}
        />
      )}

      <LembreteD1EstimateModal open={estimateOpen} onOpenChange={setEstimateOpen} />
      <LembreteD1EnviadosModal
        open={enviadosOpen}
        onOpenChange={setEnviadosOpen}
        onOpenConversation={({ phone, clientName }) => {
          setEnviadosOpen(false);
          setOpenedConv({ id: `phone:${phone}`, phone, client_name: clientName, status: null, last_message_at: null } as ConvRow);
        }}
      />
      {queue && (
        <QueueFailuresModal
          open={failuresOpen}
          onOpenChange={setFailuresOpen}
          queueKey={queue.key}
          conversationsTable={queue.conversations_table}
          onOpenConversation={({ phone, clientName }) => {
            setFailuresOpen(false);
            setOpenedConv({ id: `phone:${phone}`, phone, client_name: clientName, status: null, last_message_at: null } as ConvRow);
          }}
        />
      )}



      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Adicionar agente à fila</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <label className="text-xs text-muted-foreground">Usuário</label>
              <Select value={newAgentId} onValueChange={setNewAgentId}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione um usuário..." />
                </SelectTrigger>
                <SelectContent>
                  {availableProfiles.length === 0 ? (
                    <div className="text-xs text-muted-foreground p-2">
                      Todos os usuários já estão na fila.
                    </div>
                  ) : (
                    availableProfiles.map((p) => (
                      <SelectItem key={p.user_id} value={p.user_id}>
                        {p.name}{(p as any).department ? ` — ${(p as any).department}` : ""}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Função na fila</label>
              <Select value={newAgentRole} onValueChange={setNewAgentRole}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="operador">Operador</SelectItem>
                  <SelectItem value="supervisor">Supervisor</SelectItem>
                  <SelectItem value="backup">Backup</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAddOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={addAgent} disabled={!newAgentId}>
              Adicionar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!transferTarget} onOpenChange={(v) => !v && setTransferTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Transferir conversa</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="text-sm text-muted-foreground">
              Cliente: <span className="font-medium text-foreground">{transferTarget?.client_name || transferTarget?.phone}</span>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Transferir para</label>
              <Select value={transferToUserId} onValueChange={setTransferToUserId}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione um agente..." />
                </SelectTrigger>
                <SelectContent>
                  {agents
                    .filter((a) => a.user_id !== transferTarget?.assigned_to)
                    .map((a) => (
                      <SelectItem key={a.user_id} value={a.user_id}>
                        {a.profile?.name || a.user_id}
                        {a.role_in_queue ? ` — ${a.role_in_queue}` : ""}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setTransferTarget(null)}>Cancelar</Button>
            <Button onClick={submitTransfer} disabled={!transferToUserId || actingId === transferTarget?.id}>
              {actingId === transferTarget?.id ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Transferir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>


      {(() => {
        if (!openedConv) {
          return queue?.conversations_table === "whatsapp_conversations" ? (
            <AgendaConversaModal open={false} onOpenChange={() => {}} phone={null} />
          ) : (
            <K2CobConversaModal open={false} onOpenChange={() => {}} phone={null} />
          );
        }
        const c = openedConv;
        const headerActions = canAttend ? (
          <>
            {c.assigned_to !== user?.id && (
              <Button
                size="sm"
                className="h-8 px-3 text-xs bg-emerald-500 hover:bg-emerald-600 text-white"
                disabled={actingId === c.id || (isQueueOperator && !!c.assigned_to)}
                onClick={() => handleClaim(c)}
              >
                {actingId === c.id ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                ) : (
                  <Headset className="h-3.5 w-3.5 mr-1.5" />
                )}
                {c.assigned_to ? "Assumir" : "Atender"}
              </Button>
            )}
            {canManage && (
              <Button
                size="sm"
                variant="outline"
                className="h-8 px-3 text-xs border-slate-600 bg-slate-900 hover:bg-slate-800 text-slate-100"
                disabled={actingId === c.id}
                onClick={() => openTransfer(c)}
              >
                <ArrowRightLeft className="h-3.5 w-3.5 mr-1.5" />
                Transferir
              </Button>
            )}
          </>
        ) : null;

        const canCompose = !!user?.id && c.assigned_to === user.id;

        return queue?.conversations_table === "whatsapp_conversations" ? (
          <AgendaConversaModal
            open={true}
            onOpenChange={(v) => !v && setOpenedConv(null)}
            phone={c.phone ?? null}
            clientName={c.client_name ?? undefined}
            headerActions={headerActions}
            canCompose={canCompose}
          />
        ) : (
          <K2CobConversaModal
            open={true}
            onOpenChange={(v) => !v && setOpenedConv(null)}
            phone={c.phone ?? null}
            clientName={c.client_name ?? null}
            headerActions={headerActions}
            conversationId={c.id}
            canCompose={canCompose}
          />
        );

      })()}
    </div>
  );
};

function KpiTile({
  label,
  value,
  tone,
  icon,
  hint,
  onClick,
}: {
  label: string;
  value: React.ReactNode;
  tone: "amber" | "cyan" | "emerald" | "violet" | "sky";
  icon: React.ReactNode;
  hint?: string;
  onClick?: () => void;
}) {
  const toneCls: Record<string, string> = {
    amber: "text-amber-400 bg-amber-500/10 border-amber-500/20",
    cyan: "text-cyan-400 bg-cyan-500/10 border-cyan-500/20",
    emerald: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
    violet: "text-violet-400 bg-violet-500/10 border-violet-500/20",
    sky: "text-sky-400 bg-sky-500/10 border-sky-500/20",
  };
  const valueColor: Record<string, string> = {
    amber: "text-amber-400",
    cyan: "text-cyan-400",
    emerald: "text-emerald-400",
    violet: "text-violet-300",
    sky: "text-sky-300",
  };
  return (
    <Card
      className={`p-4 bg-slate-900/70 border border-slate-700/60 ${onClick ? "cursor-pointer hover:border-cyan-500/40 hover:bg-cyan-500/5 transition-colors" : ""}`}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={(e) => {
        if (onClick && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onClick();
        }
      }}
    >
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[10px] uppercase tracking-wider text-slate-400 font-medium">{label}</span>
        <span className={`h-7 w-7 rounded-md border flex items-center justify-center ${toneCls[tone]}`}>
          {icon}
        </span>
      </div>
      <div className={`text-2xl font-bold mt-1 ${valueColor[tone]}`}>{value}</div>
      {hint && <div className="text-[11px] text-slate-500 mt-1">{hint}</div>}
    </Card>
  );
}

export default K2TalksQueueDetail;
