import { useEffect, useMemo, useState, Fragment } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { Loader2, RefreshCw, Send, UserMinus, AlertCircle, MessageCircle, CalendarIcon, ChevronDown, ChevronRight, Ticket, ArrowUpDown, ArrowUp, ArrowDown, Briefcase, CheckCircle2, Copy, Megaphone, MessageSquare, Trophy, Filter, X, Search, HelpCircle, CalendarClock, XCircle, LifeBuoy } from "lucide-react";
import { WinbackTimelineModal } from "@/components/crm/WinbackTimelineModal";
import { WinbackClientInteractionModal } from "@/components/crm/WinbackClientInteractionModal";
import { WinbackCampaignSummary } from "@/components/crm/WinbackCampaignSummary";
import { WinbackProviderBreakdownModal } from "@/components/crm/WinbackProviderBreakdownModal";
import { ProviderBadge } from "@/components/crm/ProviderBadge";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { cn } from "@/lib/utils";
import type { DateRange } from "react-day-picker";

interface ChurnItem {
  contract_id: string;
  client_id: string;
  client_name: string;
  phone: string;
  city: string;
  old_plan: string | null;
  old_value: number | null;
  activation_date: string | null;
  cancellation_date: string;
  tenure_days: number | null;
  cancellation_reason: string | null;
  cancellation_description?: string | null;
  cancellation_notes?: string | null;
  cancellation_category: string | null;
  profile_name?: string | null;
  profile_color?: string | null;
}

// Status do funil de winback (rastreio do ciclo pós-acionamento).
// nao_acionado → acionado → respondeu → interesse | sem_interesse → recuperado
export type StatusWinback =
  | "nao_acionado"
  | "acionado"
  | "respondeu"
  | "interesse"
  | "em_negociacao"
  | "agendado"
  | "sem_interesse"
  | "sem_resposta"
  | "recuperado"
  | "pendencia_financeira"
  | "resolvido_financeiro"
  | "atendimento"
  | "nao_fechou";

interface CampaignRow {
  id: string;
  client_name: string;
  phone: string;
  city: string | null;
  old_plan_name: string | null;
  old_plan_value: number | null;
  cancellation_date: string;
  tenure_days: number | null;
  status: string;
  conversation_id: string | null;
  sent_at: string | null;
  scheduled_send_at: string | null;
  responded_at: string | null;
  detected_sentiment: string | null;
  handoff_briefing: string | null;
  handoff_sent_at: string | null;
  suggested_plan: string | null;
  offer_used: string | null;
  status_winback: StatusWinback;
  total_tentativas: number;
  ultimo_contato_em: string | null;
  responsavel_id: string | null;
  recuperado_em: string | null;
  recuperado_origem: string | null;
  campaign_label: string | null;
  campaign_lifecycle: "ativa" | "pausada" | "encerrada" | null;
  current_provider: string | null;
  winback_note: string | null;
  ixc_contract_id: string | null;
  scheduled_callback_at: string | null;
  scheduled_callback_note: string | null;
  created_at: string | null;
}

// Mapa visual dos status do winback (segue paleta K2 dark-glass).
export const WINBACK_STATUS_META: Record<StatusWinback, { label: string; cls: string }> = {
  nao_acionado:  { label: "Não acionado",   cls: "bg-slate-700/40 border-slate-500/30 text-slate-300" },
  acionado:      { label: "Acionado",       cls: "bg-k2-blue-accent/15 border-k2-blue-accent/40 text-k2-blue-accent" },
  respondeu:     { label: "Respondeu",      cls: "bg-k2-cyan/15 border-k2-cyan/40 text-k2-cyan" },
  interesse:     { label: "Interesse",      cls: "bg-amber-500/15 border-amber-500/40 text-amber-300" },
  em_negociacao: { label: "Em negociação",  cls: "bg-violet-500/15 border-violet-500/40 text-violet-300" },
  agendado:      { label: "Agendado",       cls: "bg-violet-500/15 border-violet-500/40 text-violet-300" },
  sem_interesse: { label: "Sem interesse",  cls: "bg-rose-500/15 border-rose-500/40 text-rose-300" },
  sem_resposta:  { label: "Sem resposta",   cls: "bg-slate-600/30 border-slate-400/30 text-slate-300" },
  recuperado:    { label: "Recuperado",     cls: "bg-emerald-500/15 border-emerald-500/40 text-emerald-300" },
  pendencia_financeira: { label: "Pendência financeira", cls: "bg-amber-500/15 border-amber-500/40 text-amber-200" },
  resolvido_financeiro: { label: "Pendência resolvida", cls: "bg-slate-500/15 border-slate-400/40 text-slate-300" },
  atendimento:   { label: "Atendimento",    cls: "bg-sky-500/15 border-sky-500/40 text-sky-300" },
  nao_fechou:    { label: "Não fechou",     cls: "bg-orange-500/15 border-orange-500/40 text-orange-300" },
};

// Considera um cliente "pronto para reacionar" se foi acionado há >3 dias e não houve resposta.
const REACIONAMENTO_DIAS = 3;
const isPrecisaReacionar = (c: CampaignRow): boolean => {
  if (!c.ultimo_contato_em) return false;
  if (c.status_winback !== "acionado") return false;
  const ms = Date.now() - new Date(c.ultimo_contato_em).getTime();
  return ms >= REACIONAMENTO_DIAS * 86400000;
};

const DEFAULT_TEMPLATE =
  `Oi {nome}! 👋 Aqui é a Elis, da K2 Network.\n\n` +
  `Vi que você esteve com a gente até {mes_cancelamento}{plano_clausula}. ` +
  `Estamos fazendo uma pesquisa rápida com quem deixou nossa base — me ajuda com ` +
  `2 perguntinhas? Prometo ser breve 🙏\n\n` +
  `Como está sendo sua experiência com o provedor atual?`;

const normalizeIxcMonthlyValue = (value: number | null | undefined): number | null => {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Number((n >= 1000 ? n / 100 : n).toFixed(2));
};

const formatMonthlyValue = (value: number | null | undefined): string => {
  const normalized = normalizeIxcMonthlyValue(value);
  return normalized ? normalized.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "";
};

export function AdminChurnCampaign() {
  // Filtros de busca - range de datas
  const today = new Date();
  const ninetyDaysAgo = new Date(today.getTime() - 90 * 86400000);
  const [dateRange, setDateRange] = useState<DateRange | undefined>({ from: ninetyDaysAgo, to: today });
  const [excludeInad, setExcludeInad] = useState(true);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<ChurnItem[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // Ordenação da tabela de cancelados
  type SortKey = "tenure" | "cancel_date" | "reason" | "profile";
  const [sortKey, setSortKey] = useState<SortKey>("cancel_date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSortKey(key); setSortDir(key === "reason" || key === "profile" ? "asc" : "desc"); }
  };
  const SortIcon = ({ k }: { k: SortKey }) =>
    sortKey !== k ? <ArrowUpDown className="w-3 h-3 inline ml-1 opacity-50" />
      : sortDir === "asc" ? <ArrowUp className="w-3 h-3 inline ml-1" />
      : <ArrowDown className="w-3 h-3 inline ml-1" />;

  // Disparo
  const [template, setTemplate] = useState(DEFAULT_TEMPLATE);
  const [sending, setSending] = useState(false);

  // Histórico
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);

  // Modal de timeline (Fase 2)
  const [selectedCampaign, setSelectedCampaign] = useState<CampaignRow | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [interactionClient, setInteractionClient] = useState<{ phone: string; client_name: string } | null>(null);

  // Filtro de status do funil de winback
  const [statusFilter, setStatusFilter] = useState<StatusWinback | "todos" | "reacionar">("todos");
  const [searchQuery, setSearchQuery] = useState("");
  // Filtros avançados (Fase 3)
  type CampaignSort = "recentes" | "antigos" | "tentativas" | "ultimo_contato";
  const [campaignSort, setCampaignSort] = useState<CampaignSort>("recentes");
  const [periodFilter, setPeriodFilter] = useState<"todos" | "7d" | "30d" | "90d">("todos");
  const [tentativasFilter, setTentativasFilter] = useState<"todos" | "0" | "1" | "2+" | "3+">("todos");
  // Seleção em lote para reacionar
  const [selectedCampaigns, setSelectedCampaigns] = useState<Set<string>>(new Set());
  const [batchSending, setBatchSending] = useState(false);
  // Filtro por lote (campanha = dia)
  const [selectedCampaignDay, setSelectedCampaignDay] = useState<string | null>(null);
  // Modal "clientes da campanha"
  const [campaignModal, setCampaignModal] = useState<{ label: string; ids: string[] } | null>(null);
  const [campaignStatusFilter, setCampaignStatusFilter] = useState<string>("all");
  const [showProviderModal, setShowProviderModal] = useState(false);
  // Lembra o último modal de campanha aberto para permitir "voltar" da timeline do cliente
  const [lastCampaignModal, setLastCampaignModal] = useState<{ label: string; ids: string[] } | null>(null);
  // Filtro por label de campanha (no card "Clientes em funil de winback")
  const [campaignLabelFilter, setCampaignLabelFilter] = useState<string>("todas");
  // Visões rápidas (Quick Filters) — combinações pré-definidas usadas pelo time.
  // Derivam de campos já existentes (status_winback, current_provider, created_at).
  type QuickFilter = "todas" | "oport_hoje" | "fin_provedor";
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("todas");
  // Busca global por cliente (nome, telefone ou contrato IXC)
  const [globalSearch, setGlobalSearch] = useState<string>("");
  // Busca dentro do modal de campanha
  const [modalSearch, setModalSearch] = useState<string>("");

  // Filtro de performance (vindo dos cards do WinbackCampaignSummary)
  type PerfFilter = "all" | "disparados" | "responderam" | "pediram_proposta" | "prontos" | "agendados" | "recuperados" | "handoff" | "financeiro" | "nao_fechou";
  const [perfFilter, setPerfFilter] = useState<PerfFilter>("all");

  // Dialog "Como funciona"
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);

  // Dialog de configuração da campanha (nome + cadência)
  const [launchDialogOpen, setLaunchDialogOpen] = useState(false);
  const [launchName, setLaunchName] = useState("");
  const [launchBatchSize, setLaunchBatchSize] = useState<number>(3);
  const [launchIntervalMin, setLaunchIntervalMin] = useState<number>(180);


  // Expansão de detalhes do cancelado (motivo completo + tickets últimos 12m)
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [ticketsCache, setTicketsCache] = useState<Record<string, { loading: boolean; tickets: any[]; error?: string }>>({});

  // Dialog "Negociou e não fechou" — captura motivo antes de encerrar
  const [naoFechouDialog, setNaoFechouDialog] = useState<{ campaign: CampaignRow | null; motivo: string; saving: boolean }>({ campaign: null, motivo: "", saving: false });

  // Filtros pós-busca (perfil e motivo) — pré-selecionáveis junto com o período
  const [profileFilter, setProfileFilter] = useState<Set<string>>(new Set());
  const [reasonFilter, setReasonFilter] = useState<Set<string>>(new Set());
  // Opções salvas no banco (de buscas anteriores), para já listar antes mesmo de pesquisar
  const [savedProfileOptions, setSavedProfileOptions] = useState<{ key: string; name: string; color: string | null }[]>([]);
  const [savedReasonOptions, setSavedReasonOptions] = useState<{ key: string; label: string }[]>([]);

  const isInadimplenciaItem = (item: ChurnItem) => {
    if (item.cancellation_category === "I") return true;
    const txt = (item.cancellation_reason ?? "").toLowerCase();
    return /inadimpl|atras|d[eé]bito|n[aã]o\s*pag/i.test(txt);
  };

  const toggleExpand = async (item: ChurnItem) => {
    const key = item.contract_id;
    if (expandedId === key) {
      setExpandedId(null);
      return;
    }
    setExpandedId(key);
    if (ticketsCache[item.client_id]) return; // já carregado

    setTicketsCache((prev) => ({ ...prev, [item.client_id]: { loading: true, tickets: [] } }));
    const { data, error } = await supabase.functions.invoke("ixc-query", {
      body: { action: "get_tickets", client_id: item.client_id, limit: 50 },
    });
    if (error || !(data as any)?.ok) {
      setTicketsCache((prev) => ({
        ...prev,
        [item.client_id]: { loading: false, tickets: [], error: error?.message || (data as any)?.error || "Falha" },
      }));
      return;
    }
    const all = ((data as any).tickets ?? []) as any[];
    // Backend já filtra últimos 12 meses + apenas técnicos. Mantemos defesa em profundidade.
    const cutoff = Date.now() - 365 * 86400000;
    const last12m = all.filter((t) => {
      const raw = t.data_abertura ?? t.data;
      if (!raw) return true; // se sem data, mantém (já veio filtrado do backend)
      const ts = new Date(raw).getTime();
      return isNaN(ts) || ts >= cutoff;
    });
    setTicketsCache((prev) => ({ ...prev, [item.client_id]: { loading: false, tickets: last12m } }));
  };

  const loadCampaigns = async () => {
    // Carrega todas as campanhas paginando em blocos de 1000 (limite padrão do PostgREST)
    // para que os contadores ("Mensagens disparadas", "Acionados", "Encerradas", etc.)
    // reflitam o volume real e não fiquem travados em 1000.
    const PAGE = 1000;
    const MAX = 20000;
    const cols = "id,client_name,phone,city,old_plan_name,old_plan_value,cancellation_date,tenure_days,status,conversation_id,sent_at,scheduled_send_at,responded_at,detected_sentiment,handoff_briefing,handoff_sent_at,suggested_plan,offer_used,status_winback,total_tentativas,ultimo_contato_em,responsavel_id,recuperado_em,recuperado_origem,campaign_label,campaign_lifecycle,current_provider,winback_note,ixc_contract_id,scheduled_callback_at,scheduled_callback_note,created_at";
    const all: CampaignRow[] = [];
    for (let from = 0; from < MAX; from += PAGE) {
      const { data, error } = await supabase
        .from("churn_campaigns")
        .select(cols)
        .order("created_at", { ascending: false })
        .range(from, from + PAGE - 1);
      if (error || !data || data.length === 0) break;
      all.push(...(data as unknown as CampaignRow[]));
      if (data.length < PAGE) break;
    }
    setCampaigns(all);
  };

  useEffect(() => { loadCampaigns(); }, []);

  // Realtime: atualiza cards automaticamente quando o cliente interage
  // (qualquer INSERT/UPDATE em churn_campaigns dispara um reload com debounce).
  useEffect(() => {
    let t: any = null;
    const debounced = () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => loadCampaigns(), 600);
    };
    const channel = supabase
      .channel("churn_campaigns_admin_rt", { config: { private: true } })
      .on(
        "postgres_changes" as any,
        { event: "*", schema: "public", table: "churn_campaigns" },
        () => debounced(),
      )
      .subscribe();
    return () => {
      if (t) clearTimeout(t);
      supabase.removeChannel(channel);
    };
  }, []);

  // Lista FIXA e oficial dos 25 motivos reais do IXC.
  // O filtro de "motivo" deve exibir SOMENTE estes itens, independentemente
  // do que vier do banco/IXC.
  const OFFICIAL_IXC_REASONS = useMemo(
    () => [
      "Alteração de contrato - Financeiro",
      "Cancelamento prazo de sete dias",
      "Contratou outro Provedor com combo",
      "Contratou outro Provedor com melhor custo",
      "Desligamento (25)",
      "Desligamento (26)",
      "Desligamento (27)",
      "Inadimplência - Pré-Pago",
      "Inadimplência - Problemas Financeiros",
      "Inadimplência - Sumiu",
      "Insatisfação - Custos Atuais",
      "Insatisfação - Processos ADM's ou Atendimento",
      "Insatisfação - Qualidade do serviço",
      "Insatisfação - Reajuste",
      "Insatisfação com falta de acesso",
      "Insatisfação com IPTV ou Streaming",
      "Insatisfação com jogos online",
      "Insatisfação com velocidade",
      "Limpeza da base",
      "Mudança de endereço - Não atendemos",
      "Mudança de endereço - Não temos cobertura",
      "Problemas Financeiros",
      "Problemas Pessoais",
      "Titular faleceu",
      "Troca de Titularidade",
    ],
    [],
  );

  // Motivo sintético usado APENAS no frontend para agrupar cancelamentos cujo
  // `cancellation_reason` não casa com nenhum dos 25 motivos oficiais.
  const OTHER_REASON_LABEL = "Outros motivos / Não classificado";

  // Carrega opções salvas de perfil do banco (motivos são FIXOS, vide acima).
  useEffect(() => {
    setSavedReasonOptions([
      ...OFFICIAL_IXC_REASONS.map((label) => ({ key: label, label })),
      { key: OTHER_REASON_LABEL, label: OTHER_REASON_LABEL },
    ]);
    (async () => {
      const { data } = await supabase
        .from("ixc_churn_filter_options" as any)
        .select("kind,key,label,color,sort_order")
        .eq("kind", "profile")
        .order("sort_order", { ascending: true })
        .order("label", { ascending: true });
      if (!data) return;
      const profs: { key: string; name: string; color: string | null }[] = [];
      (data as any[]).forEach((r) => {
        profs.push({ key: r.key, name: r.label, color: r.color ?? null });
      });
      setSavedProfileOptions(profs);
    })();
  }, [OFFICIAL_IXC_REASONS]);

  // Persiste no banco apenas as opções de PERFIL descobertas em uma busca.
  // Motivos são fixos (lista oficial do IXC) e não são auto-adicionados aqui.
  const persistFilterOptions = async (churn: ChurnItem[]) => {
    const profMap = new Map<string, { name: string; color: string | null }>();
    churn.forEach((i) => {
      const pKey = i.profile_name ?? "__none__";
      if (!profMap.has(pKey)) {
        profMap.set(pKey, {
          name: pKey === "__none__" ? "(sem perfil)" : pKey,
          color: i.profile_color ?? null,
        });
      }
    });
    const rows = Array.from(profMap.entries()).map(([key, v]) => ({
      kind: "profile", key, label: v.name, color: v.color, last_seen_at: new Date().toISOString(),
    }));
    if (rows.length === 0) return;
    await supabase.from("ixc_churn_filter_options" as any).upsert(rows, { onConflict: "kind,key" });
    setSavedProfileOptions((prev) => {
      const merged = new Map(prev.map((p) => [p.key, p]));
      profMap.forEach((v, k) => merged.set(k, { key: k, name: v.name, color: v.color }));
      return Array.from(merged.values()).sort((a, b) => {
        if (a.key === "__none__") return 1;
        if (b.key === "__none__") return -1;
        return a.name.localeCompare(b.name, "pt-BR");
      });
    });
  };

  const fetchChurn = async () => {
    if (!dateRange?.from || !dateRange?.to) {
      toast({ title: "Selecione o período", description: "Escolha data inicial e final no calendário", variant: "destructive" });
      return;
    }
    setLoading(true);
    setItems([]);
    setSelected(new Set());
    // Mantém profileFilter / reasonFilter — usuário pode pré-selecionar antes da busca
    const { data, error } = await supabase.functions.invoke("ixc-query", {
      body: {
        action: "list_churn",
        date_from: format(dateRange.from, "yyyy-MM-dd"),
        date_to: format(dateRange.to, "yyyy-MM-dd"),
        exclude_inadimplencia: excludeInad,
        rp: 200,
        // sem `page` → backend pagina automaticamente até buscar todos os cancelados
      },
    });
    setLoading(false);
    if (error || !(data as any)?.ok) {
      toast({
        title: "Erro ao buscar cancelados",
        description: error?.message || (data as any)?.error || "Tente novamente",
        variant: "destructive",
      });
      return;
    }
    const churn = ((data as any).churn ?? []) as ChurnItem[];
    const returnedExcluded = Number((data as any).returned_to_base_excluded ?? 0);
    setItems(churn);
    persistFilterOptions(churn);
    const withPhone = churn.filter((c) => c.phone && c.phone.replace(/\D/g, "").length >= 8).length;
    const extras = [
      `${withPhone} com telefone válido`,
      excludeInad ? "inadimplência excluída ✅" : null,
      returnedExcluded > 0 ? `${returnedExcluded} já voltaram à base (ocultados) 🔁` : null,
    ].filter(Boolean).join(" · ");
    toast({
      title: `${churn.length} cancelados encontrados`,
      description: extras,
    });
  };

  const openLaunchDialog = () => {
    if (selected.size === 0) {
      toast({ title: "Selecione ao menos 1 cliente", variant: "destructive" });
      return;
    }
    setLaunchName(`Campanha ${format(new Date(), "dd/MM/yy HH:mm", { locale: ptBR })}`);
    setLaunchBatchSize(3);
    setLaunchIntervalMin(180);
    setLaunchDialogOpen(true);
  };

  const launchCampaign = async () => {
    const defaultName = `Campanha ${format(new Date(), "dd/MM/yy HH:mm", { locale: ptBR })}`;
    const campaignLabel = (launchName.trim() || defaultName).slice(0, 80);
    const batchSize = Math.max(1, Math.min(Number(launchBatchSize) || 1, 100));
    const intervalMinutes = Math.max(1, Math.min(Number(launchIntervalMin) || 1, 720));

    const payloadItems = filteredItems
      .filter((i) => selected.has(i.contract_id))
      .map((i) => ({ ...i, old_value: normalizeIxcMonthlyValue(i.old_value) }));
    setLaunchDialogOpen(false);
    setSending(true);
    const { data, error } = await supabase.functions.invoke("churn-campaign-launch", {
      body: {
        items: payloadItems,
        message_template: template,
        campaign_label: campaignLabel,
        batch_size: batchSize,
        interval_minutes: intervalMinutes,
      },
    });
    setSending(false);
    if (error || !(data as any)?.ok) {
      toast({
        title: "Falha no disparo",
        description: error?.message || (data as any)?.error,
        variant: "destructive",
      });
      return;
    }
    const r = data as any;
    if (Array.isArray(r.campaign_ids) && r.campaign_ids.length > 0) {
      await supabase
        .from("churn_campaigns")
        .update({ campaign_label: campaignLabel, campaign_lifecycle: "ativa" })
        .in("id", r.campaign_ids)
        .is("campaign_label", null);
    } else {
      const phones = payloadItems.map((p) => p.phone);
      await supabase
        .from("churn_campaigns")
        .update({ campaign_label: campaignLabel, campaign_lifecycle: "ativa" })
        .in("phone", phones)
        .is("campaign_label", null);
    }
    const scheduled = (r.scheduled ?? r.success) as number;
    const totalBatches = Math.ceil(scheduled / batchSize);
    const minutos = Math.max(0, (totalBatches - 1) * intervalMinutes);
    toast({
      title: `Campanha "${campaignLabel}" agendada 🚀`,
      description: `${scheduled} cliente(s) · ${batchSize} por lote a cada ${intervalMinutes} min · término previsto em ~${minutos} min`,
    });
    setSelected(new Set());
    loadCampaigns();
  };

  const toggle = (id: string) => {
    const next = new Set(selected);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelected(next);
  };
  // Defesa em profundidade: aplica novamente o filtro de inadimplência client-side,
  // pois algumas finalidades vêm vazias do IXC e podem furar o filtro do backend.
  const baseItems = useMemo(
    () => (excludeInad ? items.filter((i) => !isInadimplenciaItem(i)) : items),
    [items, excludeInad],
  );

  console.log('>>> baseItems cancellation_reasons:', baseItems.map(i => i.cancellation_reason));

  const profileOptions = useMemo(() => {
    const map = new Map<string, { name: string; color: string | null; count: number }>();
    // Mescla opções salvas (count 0) para aparecerem mesmo antes de buscar
    savedProfileOptions.forEach((p) => {
      map.set(p.key, { name: p.name, color: p.color, count: 0 });
    });
    baseItems.forEach((i) => {
      const key = i.profile_name ?? "__none__";
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
        if (!existing.color && i.profile_color) existing.color = i.profile_color;
      } else {
        map.set(key, {
          name: key === "__none__" ? "(sem perfil)" : key,
          color: i.profile_color ?? null,
          count: 1,
        });
      }
    });
    return Array.from(map.entries())
      .map(([key, v]) => ({ key, ...v }))
      .sort((a, b) => {
        if (a.key === "__none__") return 1;
        if (b.key === "__none__") return -1;
        return a.name.localeCompare(b.name, "pt-BR");
      });
  }, [baseItems, savedProfileOptions]);

  // Lista FIXA de motivos oficiais do IXC (não auto-adiciona motivos vindos da busca).
  // O motivo real vindo do IXC pode chegar em variações de caixa, acento, hífen,
  // pontuação, erro de digitação e até com sufixos. A normalização abaixo deixa
  // raw e labels oficiais na mesma base textual antes do casamento.
  const normalizeReason = (text: string | null | undefined): string =>
    (text ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/\s*[-–—]\s*/g, " ")
      .replace(/[’']/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  const officialKeyFor = useMemo(() => {
    const m = new Map<string, string>(); // filter key (label) → normalized
    OFFICIAL_IXC_REASONS.forEach((label) => m.set(label, normalizeReason(label)));
    return m;
  }, [OFFICIAL_IXC_REASONS]);

  // Encontra a label oficial que case com o motivo bruto do item (ou null).
  // Estratégia: normaliza raw/oficial, tenta regras explícitas conhecidas do IXC
  // e depois aplica match genérico bidirecional, escolhendo o casamento mais longo.
  const matchOfficialLabel = (raw: string | null | undefined): string | null => {
    const normalizedRaw = normalizeReason(raw);
    if (!normalizedRaw) return null;

    if (/^motivo\s+#?\s*\d+$/i.test(raw ?? "") || /^motivo\s+\d+$/.test(normalizedRaw)) {
      // TODO: futuramente tentar fallback via `obs_cancelamento` ou cache de `motivo_cancela` do IXC.
      return null;
    }

    if (normalizedRaw.includes("qualidade") && normalizedRaw.includes("servico")) {
      return "Insatisfação - Qualidade do serviço";
    }
    if (
      normalizedRaw.includes("combo") ||
      (normalizedRaw.includes("tv") && normalizedRaw.includes("internet movel"))
    ) {
      return "Contratou outro Provedor com combo";
    }
    if (normalizedRaw.includes("processos adm")) {
      return "Insatisfação - Processos ADM's ou Atendimento";
    }
    if (normalizedRaw.startsWith("mudanca de endereco nao atendemos")) {
      return "Mudança de endereço - Não atendemos";
    }
    if (normalizedRaw.startsWith("mudanca de endereco nao temos cobertura")) {
      return "Mudança de endereço - Não temos cobertura";
    }
    if (normalizedRaw.startsWith("mudanca de endereco")) {
      // Fallback temporário: motivo genérico de mudança de endereço vai para a opção oficial mais próxima.
      return "Mudança de endereço - Não atendemos";
    }
    if (normalizedRaw.includes("problemas pessoais") || normalizedRaw.includes("probelmas pessoais")) {
      return "Problemas Pessoais";
    }

    let best: { label: string; score: number } | null = null;
    for (const [label, oKey] of officialKeyFor) {
      if (!oKey) continue;
      let score = 0;
      if (normalizedRaw === oKey) score = oKey.length + 1000;
      else if (normalizedRaw.startsWith(oKey)) score = oKey.length + 500;
      else if (oKey.startsWith(normalizedRaw)) score = normalizedRaw.length + 250;
      else if (normalizedRaw.includes(oKey)) score = oKey.length + 100;
      else if (oKey.includes(normalizedRaw)) score = normalizedRaw.length + 50;
      if (score > 0 && (!best || score > best.score)) best = { label, score };
    }
    return best?.label ?? null;
  };

  const reasonOptions = useMemo(() => {
    const counts = new Map<string, number>();
    let matchedCount = 0;
    let noMatchCount = 0;
    baseItems.forEach((i) => {
      const matchedLabel = matchOfficialLabel(i.cancellation_reason);
      const labelToUse = matchedLabel !== null ? matchedLabel : OTHER_REASON_LABEL;
      if (matchedLabel !== null) matchedCount++;
      else noMatchCount++;
      counts.set(labelToUse, (counts.get(labelToUse) ?? 0) + 1);
    });
    if (typeof window !== "undefined" && baseItems.length > 0) {
      // eslint-disable-next-line no-console
      console.log(
        "[reasonOptions] base=", baseItems.length,
        "casados=", matchedCount,
        "sem_match_oficial=", noMatchCount,
      );
    }
    return savedReasonOptions
      .map((r) => ({ key: r.key, label: r.label, count: counts.get(r.label) ?? 0 }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "pt-BR"));
  }, [baseItems, savedReasonOptions, officialKeyFor]);

  // Quantos cancelados não bateram com nenhum motivo oficial — exibido na UI.
  const unmatchedReasonCount = useMemo(() => {
    let n = 0;
    baseItems.forEach((i) => {
      if (i.cancellation_reason && !matchOfficialLabel(i.cancellation_reason)) n++;
    });
    return n;
  }, [baseItems, officialKeyFor]);

  const filteredItems = useMemo(() => {
    const selectedLabels = new Set(
      Array.from(reasonFilter)
        .map((k) => savedReasonOptions.find((r) => r.key === k)?.label)
        .filter(Boolean) as string[]
    );
    return baseItems.filter((i) => {
      if (profileFilter.size > 0 && !profileFilter.has(i.profile_name ?? "__none__")) return false;
      if (selectedLabels.size > 0) {
        const matched = matchOfficialLabel(i.cancellation_reason);
        const labelToCheck = matched !== null ? matched : OTHER_REASON_LABEL;
        if (!selectedLabels.has(labelToCheck)) return false;
      }
      return true;
    });
  }, [baseItems, profileFilter, reasonFilter, savedReasonOptions, officialKeyFor]);

  const eligible = useMemo(
    () => filteredItems.filter((i) => i.phone && i.phone.replace(/\D/g, "").length >= 8),
    [filteredItems],
  );
  const sortedItems = useMemo(() => {
    const arr = [...filteredItems];
    const dir = sortDir === "asc" ? 1 : -1;
    arr.sort((a, b) => {
      if (sortKey === "tenure") return ((a.tenure_days ?? -1) - (b.tenure_days ?? -1)) * dir;
      if (sortKey === "cancel_date") {
        return (new Date(a.cancellation_date).getTime() - new Date(b.cancellation_date).getTime()) * dir;
      }
      if (sortKey === "profile") {
        const an = a.profile_name ?? "";
        const bn = b.profile_name ?? "";
        if (!an && !bn) return 0;
        if (!an) return 1;
        if (!bn) return -1;
        return an.localeCompare(bn, "pt-BR") * dir;
      }
      return (a.cancellation_reason ?? "").localeCompare(b.cancellation_reason ?? "", "pt-BR") * dir;
    });
    return arr;
  }, [filteredItems, sortKey, sortDir]);
  const toggleAll = () => {
    if (selected.size === eligible.length) setSelected(new Set());
    else setSelected(new Set(eligible.map((i) => i.contract_id)));
  };

  const toggleFilterValue = (set: Set<string>, value: string, setter: (s: Set<string>) => void) => {
    const next = new Set(set);
    next.has(value) ? next.delete(value) : next.add(value);
    setter(next);
  };

  // KPIs do funil de winback (Fase 1) — derivados de churn_campaigns.
  const stats = useMemo(() => {
    const total = campaigns.length;
    const acionados = campaigns.filter((c) => c.status_winback !== "nao_acionado").length;
    const responderam = campaigns.filter((c) =>
      ["respondeu", "interesse", "em_negociacao", "recuperado"].includes(c.status_winback),
    ).length;
    const recuperados = campaigns.filter((c) => c.status_winback === "recuperado").length;
    const recuperadosManual = campaigns.filter((c) => c.status_winback === "recuperado" && c.recuperado_origem === "manual").length;
    const recuperadosIxc = campaigns.filter((c) => c.status_winback === "recuperado" && c.recuperado_origem === "ixc_verificado").length;
    const recuperadosOutros = recuperados - recuperadosManual - recuperadosIxc;
    const naoAcionados = total - acionados;
    const precisaReacionar = campaigns.filter(isPrecisaReacionar).length;
    const analisados = baseItems.length || total;
    const taxaResposta = acionados > 0 ? Math.round((responderam / acionados) * 100) : 0;
    const taxaRecuperados = analisados > 0 ? Math.round((recuperados / analisados) * 100) : 0;
    return { total, acionados, responderam, recuperados, recuperadosManual, recuperadosIxc, recuperadosOutros, naoAcionados, precisaReacionar, analisados, taxaResposta, taxaRecuperados };
  }, [campaigns, baseItems]);

  const [verifyingIxc, setVerifyingIxc] = useState(false);
  const verifyIxcRecovered = async () => {
    setVerifyingIxc(true);
    const { data, error } = await supabase.functions.invoke("winback-verify-recovered", { body: { limit: 500 } });
    setVerifyingIxc(false);
    if (error || !(data as any)?.ok) {
      toast({ title: "Erro ao verificar IXC", description: error?.message || (data as any)?.error || "Tente novamente", variant: "destructive" });
      return;
    }
    const recovered = (data as any).recovered ?? 0;
    const checked = (data as any).checked ?? 0;
    toast({ title: `Verificação IXC concluída`, description: `${checked} verificados · ${recovered} novos recuperados detectados` });
    loadCampaigns();
  };


  const readyForSales = useMemo(
    () => campaigns.filter(
      (c) =>
        (
          c.status === "ready_for_sales"
          // Fallback: lead foi classificado como interesse/em_negociacao pela IA
          // mas o status legado ainda está "sent". Trazemos pro funil mesmo
          // assim para o comercial não perder oportunidades quentes.
          || c.status_winback === "interesse"
          || c.status_winback === "em_negociacao"
        )
        && c.status_winback !== "pendencia_financeira"
        && c.status_winback !== "resolvido_financeiro"
        && c.status_winback !== "atendimento"
        && c.status_winback !== "nao_fechou"
        && c.status_winback !== "recuperado"
        && (c.campaign_lifecycle ?? "ativa") !== "encerrada",
    ),
    [campaigns],
  );


  const financePending = useMemo(
    () => campaigns.filter(
      (c) =>
        c.status_winback === "pendencia_financeira"
        && (c.campaign_lifecycle ?? "ativa") !== "encerrada",
    ),
    [campaigns],
  );

  // Mapa para alertar quando um cliente já está em campanha ativa ou foi acionado nos últimos 29 dias
  const recentCampaignByPhone = useMemo(() => {
    const map = new Map<string, { activeAlive: boolean; lastDate: Date | null; label: string | null }>();
    const cutoff = Date.now() - 29 * 86400000;
    const norm = (p: string) => (p || "").replace(/\D/g, "");
    campaigns.forEach((c) => {
      const key = norm(c.phone);
      if (!key) return;
      const ref = c.sent_at ? new Date(c.sent_at) : null;
      const isAlive = (c.campaign_lifecycle ?? "ativa") !== "encerrada"
        && !["recuperado", "sem_interesse", "sem_resposta"].includes(c.status_winback);
      const within29 = ref ? ref.getTime() >= cutoff : false;
      if (!isAlive && !within29) return;
      const prev = map.get(key);
      const candidate = { activeAlive: isAlive, lastDate: ref, label: c.campaign_label };
      if (!prev) map.set(key, candidate);
      else {
        map.set(key, {
          activeAlive: prev.activeAlive || isAlive,
          lastDate: (prev.lastDate && ref) ? (prev.lastDate > ref ? prev.lastDate : ref) : (prev.lastDate ?? ref),
          label: prev.label ?? candidate.label,
        });
      }
    });
    return map;
  }, [campaigns]);

  const offerLabel = (key: string | null) => {
    switch (key) {
      case "instalacao_gratis": return "Instalação grátis";
      case "desconto_50_3meses_instalacao_gratis": return "50% off 3 meses + instalação grátis";
      case "nenhuma": return "Sem oferta";
      default: return key ?? "—";
    }
  };

  const copyBriefing = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: "Briefing copiado ✅" });
    } catch {
      toast({ title: "Não consegui copiar", variant: "destructive" });
    }
  };

  const markAsConverted = async (id: string) => {
    const nowIso = new Date().toISOString();
    const { error } = await supabase
      .from("churn_campaigns")
      .update({
        status: "converted",
        converted_at: nowIso,
        // Funil de winback (Fase 1): conversão manual = recuperado
        status_winback: "recuperado",
        recuperado_em: nowIso,
        recuperado_origem: "manual",
      })
      .eq("id", id);
    if (error) {
      toast({ title: "Erro ao marcar conversão", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Marcado como recuperado 🎉" });
    loadCampaigns();
  };

  const handleFinanceResolved = async (id: string, currentNote: string | null) => {
    const stamp = format(new Date(), "dd/MM HH:mm", { locale: ptBR });
    const newNote = `${currentNote ? `${currentNote}\n` : ""}[Financeiro] Marcado como atendido em ${stamp} — fluxo encerrado`;
    const { error } = await supabase
      .from("churn_campaigns")
      .update({
        status_winback: "resolvido_financeiro",
        campaign_lifecycle: "encerrada",
        winback_note: newNote,
      })
      .eq("id", id);
    if (error) {
      toast({ title: "Erro ao marcar como atendido", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Cliente atendido pelo financeiro — fluxo encerrado ✅" });
    loadCampaigns();
  };

  // Demanda operacional (ex.: retirada de equipamento). Sai do funil comercial
  // e cria um registro em crm_master_notifications para a equipe de atendimento.
  const handleSendToSupport = async (c: CampaignRow) => {
    const stamp = format(new Date(), "dd/MM HH:mm", { locale: ptBR });
    const note = `${c.winback_note ? `${c.winback_note}\n` : ""}[Atendimento] Encaminhado ao time de atendimento em ${stamp}`;
    const { error } = await supabase
      .from("churn_campaigns")
      .update({
        status_winback: "atendimento",
        status: "support_handoff",
        campaign_lifecycle: "encerrada",
        winback_note: note,
      })
      .eq("id", c.id);
    if (error) {
      toast({ title: "Erro ao encaminhar", description: error.message, variant: "destructive" });
      return;
    }
    // Registro/notificação para a equipe de suporte (lida em crm_master_notifications)
    const { error: notifErr } = await supabase.from("crm_master_notifications").insert({
      kind: "support_handoff",
      client_name: c.client_name,
      phone: c.phone,
      conversation_id: c.conversation_id ?? null,
      payload: {
        campaign_id: c.id,
        ixc_contract_id: c.ixc_contract_id,
        city: c.city,
        origem: "winback_admin",
        motivo: "Demanda operacional identificada na interação (não comercial)",
        encaminhado_em: new Date().toISOString(),
      },
      sent_ok: null,
    });
    if (notifErr) {
      console.warn("Falha ao registrar notificação de suporte:", notifErr);
      toast({ title: "Encaminhado, mas notificação falhou", description: notifErr.message, variant: "destructive" });
    } else {
      toast({ title: "Encaminhado para o atendimento ✅", description: "Equipe de suporte notificada." });
    }
    loadCampaigns();
  };

  // Cliente negociou com o comercial, mas não fechou. Abre dialog para registrar motivo.
  const handleNaoFechou = (c: CampaignRow) => {
    setNaoFechouDialog({ campaign: c, motivo: "", saving: false });
  };

  const confirmNaoFechou = async () => {
    const c = naoFechouDialog.campaign;
    if (!c) return;
    const motivo = naoFechouDialog.motivo.trim();
    if (!motivo) {
      toast({ title: "Informe o motivo", description: "Descreva por que o cliente não fechou.", variant: "destructive" });
      return;
    }
    setNaoFechouDialog((s) => ({ ...s, saving: true }));
    const stamp = format(new Date(), "dd/MM HH:mm", { locale: ptBR });
    const note = `${c.winback_note ? `${c.winback_note}\n` : ""}[Comercial] Negociou e não fechou em ${stamp} — Motivo: ${motivo}`;
    const { error } = await supabase
      .from("churn_campaigns")
      .update({
        status_winback: "nao_fechou",
        status: "not_closed",
        campaign_lifecycle: "encerrada",
        winback_note: note,
      })
      .eq("id", c.id);
    if (error) {
      toast({ title: "Erro ao marcar", description: error.message, variant: "destructive" });
      setNaoFechouDialog((s) => ({ ...s, saving: false }));
      return;
    }
    toast({ title: "Marcado como 'Negociou e não fechou' 📌", description: "Card disponível na campanha." });
    setNaoFechouDialog({ campaign: null, motivo: "", saving: false });
    loadCampaigns();
  };




  return (
    <div className="space-y-6">
      {/* Header com botão "Como funciona" */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-xl font-semibold text-slate-100">Winback</h2>
          <p className="text-xs text-slate-400">Recuperação de ex-clientes via IA conversacional</p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setHowItWorksOpen(true)}
          className="border-white/15 bg-slate-900/60 text-slate-200 hover:bg-white/5 hover:border-k2-cyan/40 hover:text-k2-cyan"
        >
          <HelpCircle className="w-4 h-4 mr-2" />
          Como funciona
        </Button>
      </div>

      {/* Dialog: Como funciona */}
      <Dialog open={howItWorksOpen} onOpenChange={setHowItWorksOpen}>
        <DialogContent className="sm:max-w-2xl bg-slate-900 border-white/10 text-slate-100 max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-slate-100 flex items-center gap-2">
              <HelpCircle className="w-5 h-5 text-k2-cyan" />
              Como funciona o Winback
            </DialogTitle>
            <DialogDescription className="text-slate-400">
              Entenda o ciclo da campanha, os status do funil e os indicadores de performance.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 text-sm text-slate-200">
            <section className="rounded-lg border border-white/10 bg-slate-950/60 p-4 space-y-2">
              <h4 className="font-semibold text-k2-cyan flex items-center gap-2">
                <Send className="w-4 h-4" /> Como a Elis trabalha o Winback
              </h4>
              <ul className="list-disc pl-5 space-y-1 text-xs text-slate-300">
                <li>A Elis identifica clientes cancelados com potencial de retorno e coloca em campanhas de Winback.</li>
                <li>As mensagens não são enviadas em tempo real: cada campanha entra numa <strong className="text-slate-100">fila controlada</strong> para proteger o número da Meta.</li>
                <li>
                  Por padrão, a Elis dispara até <strong className="text-slate-100">20 clientes por minuto</strong>, respeitando:
                  <ul className="list-[circle] pl-5 mt-1 space-y-0.5">
                    <li>fila já existente,</li>
                    <li>horário comercial (segunda a sábado, 9h–20h, horário de São Paulo),</li>
                    <li>limite diário de envios.</li>
                  </ul>
                </li>
              </ul>
              <p className="text-[11px] text-slate-400 leading-relaxed mt-2">
                Quando o cliente demonstra interesse, ele vira uma <strong className="text-amber-300">oportunidade comercial</strong> aqui no CRM.
                Quando pede ajuda com boletos/débitos, vira uma <strong className="text-amber-200">pendência financeira</strong>.
              </p>
            </section>

            <section className="rounded-lg border border-white/10 bg-slate-950/60 p-4 space-y-2">
              <h4 className="font-semibold text-k2-cyan flex items-center gap-2">
                <HelpCircle className="w-4 h-4" /> Por que minha campanha ainda não começou?
              </h4>
              <p className="text-xs text-slate-300">
                Quando você inicia uma campanha, o sistema apenas <strong className="text-slate-100">agenda</strong> cada cliente com um horário de envio (<code className="text-violet-300">scheduled_send_at</code>):
              </p>
              <ul className="list-disc pl-5 space-y-1 text-xs text-slate-300">
                <li>As novas campanhas começam <strong>depois</strong> de tudo que já está agendado.</li>
                <li>Os envios são feitos em <strong>lotes de até 20 clientes por minuto</strong>.</li>
                <li>Se o horário calculado cair fora do horário comercial, o disparo é automaticamente empurrado para a <strong>próxima janela útil (9h do próximo dia útil)</strong>.</li>
                <li>Se o limite diário de envios for atingido, o restante é movido para o <strong>próximo dia útil às 9h</strong>.</li>
              </ul>
              <p className="text-[11px] text-slate-400 leading-relaxed mt-2">
                Um processo executor roda em segundo plano, olhando os horários que "venceram" e disparando as mensagens com o template aprovado na Meta.
              </p>
            </section>

            <section className="rounded-lg border border-white/10 bg-slate-950/60 p-4 space-y-2">
              <h4 className="font-semibold text-k2-cyan flex items-center gap-2">
                <MessageSquare className="w-4 h-4" /> Como funciona o botão "Interagir"
              </h4>
              <ul className="list-disc pl-5 space-y-1 text-xs text-slate-300">
                <li>O botão <strong className="text-slate-100">Interagir</strong> abre a conversa completa entre o cliente e a Elis, em ordem cronológica.</li>
                <li>Ali você vê tudo o que já foi dito pela IA e pelo cliente, e pode <strong>continuar o papo direto</strong>, sem sair do CRM.</li>
                <li>Quando você escreve e clica em <strong>Enviar</strong>, a mensagem vai via <strong className="text-k2-cyan">API oficial da Meta</strong> e entra no mesmo histórico.</li>
                <li>Cada mensagem enviada pelo operador é registrada com o seu <strong>login do sistema</strong> (ex.: <code className="text-violet-300">JOAO_SILVA_CRM</code>), para que fique claro quem falou o quê.</li>
              </ul>
              <p className="text-[11px] text-slate-400 leading-relaxed mt-2">
                Assim, o time humano consegue assumir o atendimento com contexto total e rastreabilidade, sem precisar abrir o WhatsApp manualmente.
              </p>
            </section>

            <section className="rounded-lg border border-white/10 bg-slate-950/60 p-4 space-y-2">
              <h4 className="font-semibold text-k2-cyan flex items-center gap-2">
                <MessageSquare className="w-4 h-4" /> Status do funil
              </h4>
              <div className="flex flex-wrap gap-1.5">
                {(["nao_acionado","acionado","respondeu","interesse","em_negociacao","agendado","sem_interesse","sem_resposta","recuperado"] as StatusWinback[]).map((s) => (
                  <Badge key={s} className={cn("font-medium border text-[10px]", WINBACK_STATUS_META[s].cls)}>
                    {WINBACK_STATUS_META[s].label}
                  </Badge>
                ))}
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed mt-2">
                Sequência típica: <strong>Não acionado → Acionado → Respondeu → Interesse → Em negociação → Sem interesse / Sem resposta → Recuperado</strong>.
                <br />
                <strong className="text-violet-300">Agendado</strong>: cliente pediu retorno em data futura — o bot já gravou o horário do callback.
              </p>
            </section>

            <section className="rounded-lg border border-white/10 bg-slate-950/60 p-4 space-y-2">
              <h4 className="font-semibold text-k2-cyan flex items-center gap-2">
                <Trophy className="w-4 h-4" /> Performance da campanha
              </h4>
              <ul className="list-disc pl-5 space-y-1 text-xs text-slate-300">
                <li><strong className="text-slate-100">Contatos disparados:</strong> receberam ao menos 1 mensagem.</li>
                <li><strong className="text-slate-100">Taxa de resposta:</strong> % que interagiu com o bot.</li>
                <li><strong className="text-slate-100">Prontos para comercial:</strong> status "interesse" ou "em_negociacao".</li>
                <li><strong className="text-slate-100">Agendados:</strong> <code className="text-violet-300">scheduled_callback_at</code> preenchido.</li>
                <li><strong className="text-slate-100">Recuperados:</strong> voltaram para a base (status "recuperado").</li>
                <li><strong className="text-slate-100">Handoff:</strong> transferidos para a equipe humana.</li>
              </ul>
            </section>

            <section className="rounded-lg border border-white/10 bg-slate-950/60 p-4 space-y-2">
              <h4 className="font-semibold text-k2-cyan flex items-center gap-2">
                <XCircle className="w-4 h-4" /> Quando uma campanha é encerrada?
              </h4>
              <ul className="list-disc pl-5 space-y-1 text-xs text-slate-300">
                <li>Todos os clientes da fila foram acionados (1º disparo).</li>
                <li>As tentativas de 2º disparo foram concluídas.</li>
                <li>Não existem mais contatos em status "Não acionado" ou "Acionado".</li>
                <li>Pendências financeiras foram marcadas como "Resolvidas" ou a campanha foi encerrada manualmente.</li>
              </ul>
              <p className="text-[11px] text-slate-400 leading-relaxed mt-2">
                Cada card de campanha mostra <strong>"Previsto encerrar em"</strong> (estimativa: data do último disparo agendado + 1 dia)
                ou <strong>"Encerrada em"</strong> (data do último registro encerrado).
              </p>
            </section>
          </div>
        </DialogContent>
      </Dialog>

      {/* Prontos para o comercial */}
      {readyForSales.length > 0 && (
        <Card className="p-6 border-k2-cyan/30 bg-k2-cyan/5">
          <div className="flex items-center gap-2 mb-4">
            <Briefcase className="w-5 h-5 text-k2-cyan" />
            <h3 className="text-lg font-semibold">Prontos para o comercial ({readyForSales.length})</h3>
            <Badge variant="outline" className="ml-2 text-[10px] border-k2-cyan/30 text-k2-cyan">
              briefing enviado por WhatsApp
            </Badge>
          </div>
          <div className="space-y-3">
            {readyForSales.map((c) => (
              <div key={c.id} className="border border-k2-cyan/30 rounded-xl p-4 bg-slate-900/60 hover:border-k2-cyan/50 transition-all duration-200 animate-fade-in">
                <div className="flex items-start justify-between gap-3 flex-wrap mb-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-slate-100">{c.client_name}</span>
                      <span className="font-mono text-xs text-slate-400">{c.phone}</span>
                      {c.detected_sentiment && (
                        <Badge variant="outline" className="text-[10px] border-white/15 text-slate-300">{c.detected_sentiment}</Badge>
                      )}
                    </div>
                    <div className="text-xs text-slate-400 mt-1">
                      {c.city ? `${c.city} · ` : ""}
                      Plano antigo: {c.old_plan_name ?? "—"}
                      {c.old_plan_value ? ` · R$ ${Number(c.old_plan_value).toFixed(2)}` : ""}
                      {c.tenure_days ? ` · ${Math.round(c.tenure_days / 30)} meses de casa` : ""}
                    </div>
                  </div>
                  {c.handoff_sent_at && (
                    <span className="text-[10px] text-slate-400 whitespace-nowrap">
                      repassado {format(new Date(c.handoff_sent_at), "dd/MM HH:mm", { locale: ptBR })}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mb-3 text-xs">
                  <div className="bg-slate-900/80 border border-white/10 rounded-lg p-2.5">
                    <div className="text-slate-400">Plano sugerido</div>
                    <div className="font-medium text-slate-100">{c.suggested_plan ?? "a definir"}</div>
                  </div>
                  <div className="bg-slate-900/80 border border-white/10 rounded-lg p-2.5">
                    <div className="text-slate-400">Condição oferecida</div>
                    <div className="font-medium text-slate-100">{offerLabel(c.offer_used)}</div>
                  </div>
                </div>

                {c.handoff_briefing && (
                  <div className="relative">
                    <pre className="text-xs bg-slate-950/60 border border-white/10 text-slate-200 rounded-lg p-3 whitespace-pre-wrap font-sans max-h-60 overflow-y-auto">
                      {c.handoff_briefing}
                    </pre>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="absolute top-2 right-2 h-7 px-2 text-slate-300 hover:text-k2-cyan hover:bg-k2-cyan/10"
                      onClick={() => copyBriefing(c.handoff_briefing!)}
                    >
                      <Copy className="w-3 h-3 mr-1" /> Copiar
                    </Button>
                  </div>
                )}

                <div className="flex gap-2 mt-3 flex-wrap">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setInteractionClient({ phone: c.phone, client_name: c.client_name })}
                    className="border-white/15 bg-slate-900/60 text-slate-200 hover:bg-white/5 hover:border-k2-cyan/30 hover:text-k2-cyan"
                  >
                    <MessageCircle className="w-3 h-3 mr-1" /> Interagir
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => markAsConverted(c.id)}
                    className="bg-gradient-to-r from-k2-cyan to-cyan-600 hover:from-cyan-400 hover:to-cyan-500 text-slate-900 font-medium shadow-[0_0_18px_rgba(0,217,163,0.25)]"
                  >
                    <CheckCircle2 className="w-3 h-3 mr-1" /> Marcar como convertido
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleNaoFechou(c)}
                    title="Negociou mas não fechou"
                    className="border-orange-500/40 text-orange-300 hover:bg-orange-500/10 hover:text-orange-200"
                  >
                    <XCircle className="w-3 h-3 mr-1" /> Negociou e não fechou
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleSendToSupport(c)}
                    title="Encaminhar para o time de atendimento (não é venda)"
                    className="border-sky-500/40 text-sky-300 hover:bg-sky-500/10 hover:text-sky-200"
                  >
                    <LifeBuoy className="w-3 h-3 mr-1" /> Encaminhar p/ atendimento
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Pendências financeiras */}
      {financePending.length > 0 && (
        <Card className="p-6 border-amber-500/40 bg-amber-500/5">
          <div className="flex items-center gap-2 mb-4">
            <AlertCircle className="w-5 h-5 text-amber-300" />
            <h3 className="text-lg font-semibold">Pendências financeiras ({financePending.length})</h3>
            <Badge variant="outline" className="ml-2 text-[10px] border-amber-400/40 text-amber-200">
              ação do time financeiro
            </Badge>
          </div>
          <div className="space-y-3">
            {financePending.map((c) => (
              <div key={c.id} className="border border-amber-500/40 rounded-xl p-4 bg-slate-900/60 hover:border-amber-400/60 transition-all duration-200 animate-fade-in">
                <div className="flex items-start justify-between gap-3 flex-wrap mb-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-slate-100">{c.client_name}</span>
                      <span className="font-mono text-xs text-slate-400">{c.phone}</span>
                      <Badge variant="outline" className="text-[10px] border-amber-400/40 text-amber-200">
                        Pendência financeira
                      </Badge>
                    </div>
                    <div className="text-xs text-slate-400 mt-1">
                      {c.city ? `${c.city} · ` : ""}
                      Plano: {c.old_plan_name ?? "—"}
                      {c.ixc_contract_id ? ` · Contrato ${c.ixc_contract_id}` : ""}
                    </div>
                  </div>
                </div>
                {c.handoff_briefing && (
                  <pre className="text-xs bg-slate-950/60 border border-white/10 text-slate-200 rounded-lg p-3 whitespace-pre-wrap font-sans max-h-60 overflow-y-auto">
                    {c.handoff_briefing}
                  </pre>
                )}
                {c.winback_note && (
                  <div className="text-[11px] text-slate-400 mt-2 whitespace-pre-wrap">{c.winback_note}</div>
                )}
                <div className="flex gap-2 mt-3 flex-wrap">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setInteractionClient({ phone: c.phone, client_name: c.client_name })}
                    className="border-white/15 bg-slate-900/60 text-slate-200 hover:bg-white/5 hover:border-amber-400/40 hover:text-amber-200"
                  >
                    <MessageCircle className="w-3 h-3 mr-1" /> Interagir
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleFinanceResolved(c.id, c.winback_note)}
                    title="Marcar pendência financeira como resolvida"
                    className="border-amber-500/50 text-amber-200 hover:bg-amber-500/10"
                  >
                    <CheckCircle2 className="w-3 h-3 mr-1" /> Resolver pendência
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Busca de cancelados */}
      <Card className="bg-slate-900/60 border-white/10 backdrop-blur p-6 space-y-4">
        <div className="flex items-center gap-2">
          <UserMinus className="w-5 h-5 text-destructive" />
          <h3 className="text-lg font-semibold text-slate-100">Buscar cancelados no IXC</h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div className="flex flex-col gap-2">
            <Label className="text-slate-200">Período de cancelamento</Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  className={cn(
                    "justify-start text-left font-normal bg-slate-900/80 border-white/10 text-slate-200 hover:bg-white/5 hover:border-k2-cyan/30 hover:text-k2-cyan",
                    !dateRange && "text-slate-400"
                  )}
                >
                  <CalendarIcon className="mr-2 h-4 w-4" />
                  {dateRange?.from ? (
                    dateRange.to ? (
                      <>
                        {format(dateRange.from, "dd/MM/yy", { locale: ptBR })} —{" "}
                        {format(dateRange.to, "dd/MM/yy", { locale: ptBR })}
                      </>
                    ) : (
                      format(dateRange.from, "dd/MM/yy", { locale: ptBR })
                    )
                  ) : (
                    <span>Selecione o período</span>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0 bg-slate-900 border-white/10 text-slate-100" align="start">
                <Calendar
                  mode="range"
                  selected={dateRange}
                  onSelect={setDateRange}
                  numberOfMonths={2}
                  locale={ptBR}
                  disabled={(date) => date > new Date()}
                  initialFocus
                  className={cn("p-3 pointer-events-auto bg-slate-900 text-slate-100 rounded-md")}
                  classNames={{
                    caption_label: "text-sm font-medium text-slate-100 capitalize",
                    nav_button: "h-7 w-7 bg-slate-800 border border-white/10 text-slate-200 hover:bg-slate-700 hover:text-k2-cyan rounded-md inline-flex items-center justify-center opacity-100",
                    head_cell: "text-slate-400 rounded-md w-9 font-normal text-[0.75rem] uppercase",
                    cell: "h-9 w-9 text-center text-sm p-0 relative [&:has([aria-selected].day-range-end)]:rounded-r-md [&:has([aria-selected].day-outside)]:bg-k2-cyan/10 [&:has([aria-selected])]:bg-k2-cyan/15 first:[&:has([aria-selected])]:rounded-l-md last:[&:has([aria-selected])]:rounded-r-md focus-within:relative focus-within:z-20",
                    day: "h-9 w-9 p-0 font-normal text-slate-200 hover:bg-white/10 hover:text-k2-cyan rounded-md inline-flex items-center justify-center aria-selected:opacity-100",
                    day_selected: "bg-k2-cyan text-slate-900 hover:bg-k2-cyan hover:text-slate-900 focus:bg-k2-cyan focus:text-slate-900 font-semibold",
                    day_today: "bg-white/10 text-k2-cyan font-semibold",
                    day_outside: "day-outside text-slate-600 opacity-60 aria-selected:bg-k2-cyan/10 aria-selected:text-slate-400",
                    day_disabled: "text-slate-700 opacity-40",
                    day_range_middle: "aria-selected:bg-k2-cyan/20 aria-selected:text-slate-100 rounded-none",
                    day_range_start: "day-range-start aria-selected:bg-k2-cyan aria-selected:text-slate-900 rounded-l-md",
                    day_range_end: "day-range-end aria-selected:bg-k2-cyan aria-selected:text-slate-900 rounded-r-md",
                  }}
                />
              </PopoverContent>
            </Popover>
          </div>
          <div className="flex items-center gap-2 pb-2">
            <Switch checked={excludeInad} onCheckedChange={setExcludeInad} id="excl-inad" />
            <Label htmlFor="excl-inad" className="cursor-pointer text-slate-200">
              Excluir cancelamentos por inadimplência
            </Label>
          </div>
          <Button
            onClick={fetchChurn}
            disabled={loading}
            className="bg-gradient-to-r from-k2-cyan to-cyan-600 hover:from-cyan-400 hover:to-cyan-500 text-slate-900 font-medium shadow-[0_0_18px_rgba(0,217,163,0.25)]"
          >
            {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-2" />}
            Buscar
          </Button>
        </div>

        {excludeInad && (
          <div className="flex items-start gap-2 text-xs text-slate-300 bg-slate-900/80 border border-white/10 rounded-lg p-3">
            <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0 text-k2-cyan" />
            <span>
              Filtro ativo: <strong className="text-slate-100">status I/N</strong> + <strong className="text-slate-100">acesso desativado D</strong> + cancelados no período selecionado.
              Inadimplência (motivo "I" ou texto contendo "inadimpl/atras/débito") será removida automaticamente.
            </span>
          </div>
        )}

        <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-white/5">
          <span className="text-[11px] uppercase tracking-wide text-slate-400 mr-1">
            Pré-filtros (perfil/motivo){items.length === 0 && profileOptions.length > 0 && " · de buscas anteriores"}:
          </span>
            {/* Filtro de Perfil */}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className={cn(
                    "border-white/15 bg-slate-900/60 text-slate-200 hover:bg-white/5 hover:border-k2-cyan/30 hover:text-k2-cyan",
                    profileFilter.size > 0 && "border-k2-cyan/50 text-k2-cyan",
                  )}
                >
                  <Filter className="w-3 h-3 mr-1.5" />
                  Perfil {profileFilter.size > 0 && `(${profileFilter.size})`}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-72 p-2 bg-slate-900 border-white/10 text-slate-100 max-h-96 overflow-y-auto z-50" align="start">
                <div className="flex items-center justify-between mb-2 px-1">
                  <span className="text-xs text-slate-400">Filtrar por perfil ({profileOptions.length})</span>
                  {profileFilter.size > 0 && (
                    <Button variant="ghost" size="sm" className="h-6 px-1.5 text-xs text-slate-400 hover:text-k2-cyan" onClick={() => setProfileFilter(new Set())}>
                      <X className="w-3 h-3 mr-1" /> Limpar
                    </Button>
                  )}
                </div>
                <div className="space-y-1">
                  {profileOptions.map((opt) => {
                    const checked = profileFilter.has(opt.key);
                    return (
                      <label key={opt.key} className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-white/5 cursor-pointer text-sm">
                        <Checkbox checked={checked} onCheckedChange={() => toggleFilterValue(profileFilter, opt.key, setProfileFilter)} />
                        {opt.color ? (
                          <span className="inline-block w-3 h-3 rounded-full border border-white/20 flex-shrink-0" style={{ backgroundColor: opt.color }} />
                        ) : (
                          <span className="inline-block w-3 h-3 rounded-full border border-dashed border-slate-500 flex-shrink-0" />
                        )}
                        <span className="flex-1 truncate" title={opt.name}>{opt.name}</span>
                        <span className="text-[10px] text-slate-400 tabular-nums">{opt.count}</span>
                      </label>
                    );
                  })}
                </div>
              </PopoverContent>
            </Popover>

            {/* Filtro de Motivo */}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className={cn(
                    "border-white/15 bg-slate-900/60 text-slate-200 hover:bg-white/5 hover:border-k2-cyan/30 hover:text-k2-cyan",
                    reasonFilter.size > 0 && "border-k2-cyan/50 text-k2-cyan",
                  )}
                >
                  <Filter className="w-3 h-3 mr-1.5" />
                  Motivo {reasonFilter.size > 0 && `(${reasonFilter.size})`}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-96 p-2 bg-slate-900 border-white/10 text-slate-100 max-h-96 overflow-y-auto z-50" align="start">
                <div className="flex items-center justify-between mb-2 px-1">
                  <span className="text-xs text-slate-400">
                    Filtrar por motivo ({reasonOptions.length})
                    {unmatchedReasonCount > 0 && (
                      <span className="ml-2 text-[10px] text-amber-400" title="Motivos do IXC que não bateram com nenhum dos 25 oficiais">
                        · {unmatchedReasonCount} sem match
                      </span>
                    )}
                  </span>
                  {reasonFilter.size > 0 && (
                    <Button variant="ghost" size="sm" className="h-6 px-1.5 text-xs text-slate-400 hover:text-k2-cyan" onClick={() => setReasonFilter(new Set())}>
                      <X className="w-3 h-3 mr-1" /> Limpar
                    </Button>
                  )}
                </div>
                <div className="space-y-1">
                  {reasonOptions.map((opt) => {
                    const checked = reasonFilter.has(opt.key);
                    return (
                      <label key={opt.key} className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-white/5 cursor-pointer text-sm">
                        <Checkbox checked={checked} onCheckedChange={() => toggleFilterValue(reasonFilter, opt.key, setReasonFilter)} />
                        <span className="flex-1 truncate" title={opt.label}>{opt.label}</span>
                        <span className="text-[10px] text-slate-400 tabular-nums">{opt.count}</span>
                      </label>
                    );
                  })}
                </div>
              </PopoverContent>
            </Popover>

            {(profileFilter.size > 0 || reasonFilter.size > 0) && (
              <span className="text-xs text-k2-cyan ml-1">filtros ativos</span>
            )}
        </div>

      </Card>

      {/* Lista de cancelados */}
      {items.length > 0 && (
        <Card className="bg-slate-900/60 border-white/10 backdrop-blur p-6 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <h3 className="text-lg font-semibold">
              {filteredItems.length} de {baseItems.length} cancelados · {selected.size} selecionados
            </h3>
            <Button variant="outline" size="sm" onClick={toggleAll}>
              {selected.size === eligible.length && eligible.length > 0 ? "Desmarcar todos" : "Selecionar todos"}
            </Button>
          </div>

          <div className="border border-border rounded-lg overflow-hidden max-h-[480px] overflow-y-auto">
            <Table>
              <TableHeader className="sticky top-0 bg-slate-900/80 backdrop-blur z-10">
                <TableRow>
                  <TableHead className="w-10"></TableHead>
                  <TableHead className="w-8"></TableHead>
                  <TableHead className="w-16 cursor-pointer select-none" onClick={() => toggleSort("profile")}>
                    Perfil <SortIcon k="profile" />
                  </TableHead>
                  <TableHead>Nome</TableHead>
                  <TableHead>Telefone</TableHead>
                  <TableHead>Plano antigo / valor</TableHead>
                  <TableHead className="cursor-pointer select-none" onClick={() => toggleSort("tenure")}>
                    Tempo de casa <SortIcon k="tenure" />
                  </TableHead>
                  <TableHead className="cursor-pointer select-none" onClick={() => toggleSort("cancel_date")}>
                    Cancelou em <SortIcon k="cancel_date" />
                  </TableHead>
                  <TableHead className="cursor-pointer select-none" onClick={() => toggleSort("reason")}>
                    Motivo <SortIcon k="reason" />
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedItems.map((item) => {
                  const isSel = selected.has(item.contract_id);
                  const months = item.tenure_days ? Math.round(item.tenure_days / 30) : null;
                  const hasPhone = item.phone && item.phone.replace(/\D/g, "").length >= 8;
                  const isExpanded = expandedId === item.contract_id;
                  const ticketsState = ticketsCache[item.client_id];
                  return (
                    <Fragment key={item.contract_id}>
                      <TableRow
                        className={cn(
                          "transition-colors cursor-pointer hover:bg-k2-cyan/[0.04]",
                          isSel && "bg-k2-cyan/[0.06] hover:bg-k2-cyan/[0.08]",
                          !hasPhone && "opacity-60",
                        )}
                        onClick={() => toggleExpand(item)}
                      >
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            checked={isSel}
                            onCheckedChange={() => hasPhone && toggle(item.contract_id)}
                            disabled={!hasPhone}
                          />
                        </TableCell>
                        <TableCell>
                          {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                        </TableCell>
                        <TableCell>
                          {item.profile_color ? (
                            <span
                              className="inline-block w-3.5 h-3.5 rounded-full border border-border/50"
                              style={{ backgroundColor: item.profile_color }}
                              title={item.profile_name ? `Perfil: ${item.profile_name}` : "Perfil do cliente"}
                            />
                          ) : (
                            <span
                              className="inline-block w-3.5 h-3.5 rounded-full border border-dashed border-muted-foreground/40"
                              title="Sem perfil cadastrado"
                            />
                          )}
                        </TableCell>
                        <TableCell className="font-medium">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span>{item.client_name}</span>
                            {(() => {
                              const info = recentCampaignByPhone.get((item.phone || "").replace(/\D/g, ""));
                              if (!info) return null;
                              const days = info.lastDate ? Math.max(0, Math.floor((Date.now() - info.lastDate.getTime()) / 86400000)) : null;
                              const tip = info.activeAlive
                                ? `Já está em campanha ativa${info.label ? ` "${info.label}"` : ""}`
                                : `Já participou de campanha${info.label ? ` "${info.label}"` : ""}${days !== null ? ` há ${days}d` : ""}`;
                              return (
                                <span
                                  title={tip}
                                  className={cn(
                                    "inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-medium",
                                    info.activeAlive
                                      ? "border-amber-400/50 bg-amber-400/10 text-amber-300"
                                      : "border-slate-400/40 bg-slate-500/10 text-slate-300",
                                  )}
                                >
                                  <AlertCircle className="w-2.5 h-2.5" />
                                  {info.activeAlive ? "em campanha ativa" : `campanha recente${days !== null ? ` · ${days}d` : ""}`}
                                </span>
                              );
                            })()}
                          </div>
                        </TableCell>
                        <TableCell className="font-mono text-xs">
                          {hasPhone ? item.phone : (
                            <Badge variant="outline" className="text-[10px]">sem contato</Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          <span>{item.old_plan ?? "—"}</span>
                          {item.old_value ? (
                            <span className="ml-2 text-xs text-muted-foreground">· R$ {formatMonthlyValue(item.old_value)}</span>
                          ) : null}
                        </TableCell>
                        <TableCell>{months ? `${months} meses` : "—"}</TableCell>
                        <TableCell>{format(new Date(item.cancellation_date), "dd/MM/yy", { locale: ptBR })}</TableCell>
                        <TableCell className="max-w-[200px] truncate text-xs text-muted-foreground" title={item.cancellation_reason ?? ""}>
                          {item.cancellation_reason ?? "—"}
                        </TableCell>
                      </TableRow>
                      {isExpanded && (
                        <TableRow className="bg-muted/30 hover:bg-muted/30">
                          <TableCell colSpan={8} className="p-4">
                            <div className="space-y-4">
                              {/* Detalhes do cancelamento */}
                              <div>
                                <div className="flex items-center gap-2 mb-2">
                                  <UserMinus className="w-4 h-4 text-destructive" />
                                  <h4 className="font-semibold text-sm">Detalhes do cancelamento</h4>
                                </div>
                                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                                  <div>
                                    <p className="text-muted-foreground">Cliente IXC</p>
                                    <p className="font-mono">#{item.client_id}</p>
                                  </div>
                                  <div>
                                    <p className="text-muted-foreground">Contrato</p>
                                    <p className="font-mono">#{item.contract_id}</p>
                                  </div>
                                  <div>
                                    <p className="text-muted-foreground">Cidade</p>
                                    <p>{item.city || "—"}</p>
                                  </div>
                                  <div>
                                    <p className="text-muted-foreground">Categoria</p>
                                    <p>
                                      <Badge variant={item.cancellation_category === "I" ? "destructive" : "secondary"} className="text-[10px]">
                                        {item.cancellation_category === "I" ? "Inadimplência" : item.cancellation_category || "—"}
                                      </Badge>
                                    </p>
                                  </div>
                                  <div>
                                    <p className="text-muted-foreground">Ativação</p>
                                    <p>{item.activation_date ? format(new Date(item.activation_date), "dd/MM/yyyy", { locale: ptBR }) : "—"}</p>
                                  </div>
                                  <div>
                                    <p className="text-muted-foreground">Cancelamento</p>
                                    <p>{format(new Date(item.cancellation_date), "dd/MM/yyyy", { locale: ptBR })}</p>
                                  </div>
                                  <div className="col-span-2 md:col-span-4 grid gap-3 md:grid-cols-2">
                                    <div>
                                      <p className="text-muted-foreground">Motivo do cancelamento (IXC)</p>
                                      <p className="bg-slate-900/60 border border-white/10 rounded p-2 mt-1 text-slate-200">
                                        {item.cancellation_reason ?? "Sem motivo registrado"}
                                      </p>
                                    </div>
                                    <div>
                                      <p className="text-muted-foreground">Descrição / Observação do cancelamento</p>
                                      <p className="bg-slate-900/60 border border-white/10 rounded p-2 mt-1 text-slate-200 whitespace-pre-wrap">
                                        {item.cancellation_description ?? item.cancellation_notes ?? "—"}
                                      </p>
                                    </div>
                                  </div>
                                </div>
                              </div>

                              {/* Tickets últimos 12 meses */}
                              <div>
                                <div className="flex items-center gap-2 mb-2">
                                  <Ticket className="w-4 h-4 text-amber-400" />
                                  <h4 className="font-semibold text-sm">
                                    Chamados técnicos (últimos 12 meses)
                                    {ticketsState && !ticketsState.loading && (
                                      <span className="ml-2 text-xs text-muted-foreground font-normal">
                                        ({ticketsState.tickets.length})
                                      </span>
                                    )}
                                  </h4>
                                </div>
                                {!ticketsState || ticketsState.loading ? (
                                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                    <Loader2 className="w-3 h-3 animate-spin" /> Carregando chamados técnicos...
                                  </div>
                                ) : ticketsState.error ? (
                                  <p className="text-xs text-destructive">Erro: {ticketsState.error}</p>
                                ) : ticketsState.tickets.length === 0 ? (
                                  <p className="text-xs text-muted-foreground">Nenhum chamado técnico nos últimos 12 meses ✅</p>
                                ) : (
                                  <div className="space-y-1.5 max-h-[260px] overflow-y-auto">
                                    {ticketsState.tickets.map((t: any) => (
                                      <div key={t.id} className="bg-slate-900/60 border border-white/10 rounded p-2 text-xs text-slate-200">
                                        <div className="flex items-center justify-between gap-2 mb-1">
                                          <span className="font-medium">{t.titulo || t.assunto || `Chamado #${t.id}`}</span>
                                          <div className="flex items-center gap-1.5 flex-shrink-0">
                                            <Badge variant="outline" className="text-[10px]">{t.status || "—"}</Badge>
                                            {t.data_abertura && (
                                              <span className="text-muted-foreground text-[10px]">
                                                {format(new Date(t.data_abertura), "dd/MM/yy", { locale: ptBR })}
                                              </span>
                                            )}
                                          </div>
                                        </div>
                                        {(t.assunto || t.setor) && (
                                          <div className="flex flex-wrap gap-1 mb-1">
                                            {t.assunto && (
                                              <Badge variant="secondary" className="text-[10px]">{t.assunto}</Badge>
                                            )}
                                            {t.setor && (
                                              <Badge variant="outline" className="text-[10px]">{t.setor}</Badge>
                                            )}
                                          </div>
                                        )}
                                        {t.mensagem && (
                                          <p className="text-muted-foreground line-clamp-3">{t.mensagem}</p>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          <div className="space-y-2">
            <Label>Mensagem inicial (variáveis: {"{nome}"}, {"{plano_clausula}"}, {"{plano_antigo}"}, {"{mes_cancelamento}"}, {"{cidade}"})</Label>
            <Textarea
              rows={5}
              value={template}
              onChange={(e) => setTemplate(e.target.value)}
            />
          </div>

          <Button
            size="lg"
            onClick={openLaunchDialog}
            disabled={sending || selected.size === 0}
            className="w-full"
          >
            {sending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Send className="w-4 h-4 mr-2" />}
            Iniciar pesquisa Elis ({selected.size})
          </Button>
        </Card>
      )}

      {/* Dialog de configuração da campanha */}
      <Dialog open={launchDialogOpen} onOpenChange={setLaunchDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Configurar campanha de winback</DialogTitle>
            <DialogDescription>
              Defina o nome e a cadência de envio para evitar bloqueio do número.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="camp-name">Nome da campanha</Label>
              <Input
                id="camp-name"
                value={launchName}
                onChange={(e) => setLaunchName(e.target.value)}
                maxLength={80}
                placeholder="Ex.: Winback maio/26"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="camp-batch">Mensagens por lote</Label>
                <Input
                  id="camp-batch"
                  type="number"
                  min={1}
                  max={100}
                  value={launchBatchSize}
                  onChange={(e) => setLaunchBatchSize(Number(e.target.value))}
                />
                <p className="text-[11px] text-slate-400">Quantos clientes em cada disparo</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="camp-interval">Intervalo (min)</Label>
                <Input
                  id="camp-interval"
                  type="number"
                  min={1}
                  max={720}
                  value={launchIntervalMin}
                  onChange={(e) => setLaunchIntervalMin(Number(e.target.value))}
                />
                <p className="text-[11px] text-slate-400">Tempo entre cada lote (até 720 min)</p>
              </div>
            </div>
            <div className="rounded-md border border-white/10 bg-slate-800/40 p-2.5 text-xs text-slate-300">
              {(() => {
                const total = selected.size;
                const batches = Math.ceil(total / Math.max(1, launchBatchSize || 1));
                const totalMin = Math.max(0, (batches - 1) * Math.max(1, launchIntervalMin || 1));
                return (
                  <>
                    Resumo: <strong>{total}</strong> cliente(s) em <strong>{batches}</strong> lote(s) ·
                    término previsto em ~<strong>{totalMin}</strong> min.
                  </>
                );
              })()}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLaunchDialogOpen(false)}>Cancelar</Button>
            <Button onClick={launchCampaign} disabled={sending}>
              {sending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Send className="w-4 h-4 mr-2" />}
              Disparar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>


      {/* Visão por campanha (lote diário) */}
      {campaigns.length > 0 && (
        <div className="rounded-2xl bg-slate-900/40 border border-white/10 p-3 backdrop-blur">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const q = globalSearch.trim();
              if (!q) return;
              const digits = q.replace(/\D/g, "");
              const norm = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");
              const lower = q.toLowerCase();
              // 1) match exato por contrato IXC ou telefone (digits)
              let found = digits.length >= 4
                ? campaigns.find((c) => c.ixc_contract_id === digits || norm(c.phone).endsWith(digits))
                : null;
              // 2) fallback: nome contém
              if (!found && q.length >= 3) {
                found = campaigns.find((c) => (c.client_name ?? "").toLowerCase().includes(lower)) ?? null;
              }
              if (!found) {
                toast({ title: "Cliente não encontrado", description: `Nenhuma campanha para "${q}"`, variant: "destructive" });
                return;
              }
              const label = found.campaign_label?.trim() || `Campanha ${format(new Date(found.sent_at ?? found.scheduled_send_at ?? found.cancellation_date), "dd/MM/yy", { locale: ptBR })}`;
              const ids = campaigns.filter((c) => (c.campaign_label?.trim() || "") === (found!.campaign_label?.trim() || "")).map((c) => c.id);
              setLastCampaignModal({ label, ids });
              setSelectedCampaign(found);
              setModalOpen(true);
              toast({ title: "Cliente encontrado ✓", description: `${found.client_name} · ${label}` });
            }}
            className="flex items-center gap-2"
          >
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
              <Input
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Buscar cliente em campanhas (nome, telefone ou contrato IXC)…"
                className="pl-9 bg-slate-950/40 border-white/10 text-slate-100 placeholder:text-slate-500"
              />
            </div>
            <Button type="submit" variant="secondary" size="sm">Buscar</Button>
            {globalSearch && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setGlobalSearch("")}>
                <X className="w-4 h-4" />
              </Button>
            )}
          </form>
        </div>
      )}

      {campaigns.length > 0 && (
        <WinbackCampaignSummary
          campaigns={campaigns}
          selectedDay={selectedCampaignDay}
          onSelectDay={setSelectedCampaignDay}
          onChanged={loadCampaigns}
          onOpenClients={(b) => { setModalSearch(""); setCampaignModal(b); }}
          perfFilter={perfFilter}
          onPerfFilterChange={(k) => {
            setPerfFilter(k);
            // Quando o usuário clica em "Agendados", também ativa a aba Agendados
            if (k === "agendados") setStatusFilter("agendado");
            else if (k !== "all") setStatusFilter("todos");
          }}
        />
      )}

      {/* Modal: clientes em funil de uma campanha */}
      <Dialog open={!!campaignModal} onOpenChange={(o) => { if (!o) { setCampaignModal(null); setCampaignStatusFilter("all"); setModalSearch(""); } }}>
        <DialogContent className="sm:max-w-3xl bg-slate-900 border-white/10 text-slate-100 max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-slate-100">{campaignModal?.label}</DialogTitle>
            <DialogDescription className="text-slate-400">
              {campaignModal ? `${campaignModal.ids.length} cliente(s) em funil` : ""}
            </DialogDescription>
          </DialogHeader>

          {/* Resumo atualizado da campanha */}
          {campaignModal && (() => {
            const list = campaigns.filter((c) => campaignModal.ids.includes(c.id));
            const count = (pred: (c: CampaignRow) => boolean) => list.filter(pred).length;
            const respondeuPred = (c: CampaignRow) => ["respondeu","interesse","em_negociacao","recuperado"].includes(c.status_winback);
            const cards: Array<{ key: string; label: string; value: number; cls: string; pred: ((c: CampaignRow) => boolean) | null }> = [
              { key: "all", label: "Total", value: list.length, cls: "text-slate-200", pred: null },
              { key: "acionados", label: "Acionados", value: count(c => c.status_winback !== "nao_acionado"), cls: "text-k2-blue-accent", pred: (c) => c.status_winback !== "nao_acionado" },
              { key: "responderam", label: "Responderam", value: count(respondeuPred), cls: "text-k2-cyan", pred: respondeuPred },
              { key: "provedor_atual", label: "Provedor atual", value: count(c => !!c.current_provider), cls: "text-sky-300", pred: (c) => !!c.current_provider, hint: "Quem informou concorrente" } as any,
              { key: "interesse", label: "Interesse", value: count(c => c.status_winback === "interesse" || c.status_winback === "em_negociacao"), cls: "text-amber-300", pred: (c) => c.status_winback === "interesse" || c.status_winback === "em_negociacao" },
              { key: "sem_interesse", label: "Sem interesse", value: count(c => c.status_winback === "sem_interesse" || c.status_winback === "sem_resposta"), cls: "text-rose-300", pred: (c) => c.status_winback === "sem_interesse" || c.status_winback === "sem_resposta" },
              { key: "recuperados", label: "Recuperados", value: count(c => c.status_winback === "recuperado"), cls: "text-emerald-300", pred: (c) => c.status_winback === "recuperado" },
            ];
            return (
              <div className="grid grid-cols-3 sm:grid-cols-7 gap-2 rounded-lg border border-white/10 bg-slate-950/60 p-3">
                {cards.map((k) => {
                  const active = campaignStatusFilter === k.key;
                  return (
                    <button
                      key={k.key}
                      type="button"
                      title={(k as any).hint ?? undefined}
                      onClick={() => {
                        if (k.key === "provedor_atual") {
                          setShowProviderModal(true);
                          return;
                        }
                        setCampaignStatusFilter(active ? "all" : k.key);
                      }}
                      className={cn(
                        "text-center rounded-md px-1 py-1 transition-all border",
                        active ? "border-k2-cyan/60 bg-k2-cyan/10" : "border-transparent hover:border-white/10 hover:bg-white/5",
                      )}
                    >
                      <div className={cn("text-lg font-semibold tabular-nums", k.cls)}>{k.value}</div>
                      <div className="text-[10px] uppercase tracking-wide text-slate-400">{k.label}</div>
                      {k.key === "provedor_atual" && (
                        <div className="text-[9px] text-slate-500 normal-case mt-0.5">Quem informou concorrente</div>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })()}

          {/* Busca por nome / telefone / contrato dentro da campanha */}
          {campaignModal && (
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
              <Input
                value={modalSearch}
                onChange={(e) => setModalSearch(e.target.value)}
                placeholder="Filtrar por nome, telefone ou contrato IXC…"
                className="pl-9 bg-slate-950/40 border-white/10 text-slate-100 placeholder:text-slate-500"
              />
              {modalSearch && (
                <button
                  type="button"
                  onClick={() => setModalSearch("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200"
                  aria-label="Limpar busca"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          <div className="space-y-2">
            {campaignModal && (() => {
              const cardPredicates: Record<string, (c: CampaignRow) => boolean> = {
                all: () => true,
                acionados: (c) => c.status_winback !== "nao_acionado",
                responderam: (c) => ["respondeu","interesse","em_negociacao","recuperado"].includes(c.status_winback),
                provedor_atual: (c) => !!c.current_provider,
                interesse: (c) => c.status_winback === "interesse" || c.status_winback === "em_negociacao",
                sem_interesse: (c) => c.status_winback === "sem_interesse" || c.status_winback === "sem_resposta",
                recuperados: (c) => c.status_winback === "recuperado",
              };
              const pred = cardPredicates[campaignStatusFilter] ?? (() => true);
              const q = modalSearch.trim().toLowerCase();
              const digits = q.replace(/\D/g, "");
              const matchSearch = (c: CampaignRow) => {
                if (!q) return true;
                if (digits.length >= 3 && ((c.phone ?? "").replace(/\D/g, "").includes(digits) || (c.ixc_contract_id ?? "").includes(digits))) return true;
                return (c.client_name ?? "").toLowerCase().includes(q);
              };
              const filtered = campaigns.filter((c) => campaignModal.ids.includes(c.id) && pred(c) && matchSearch(c));
              if (filtered.length === 0) {
                return <p className="text-sm text-slate-400 text-center py-6">Nenhum cliente encontrado{q ? ` para "${modalSearch}"` : ""}.</p>;
              }
              return filtered
                .map((c) => {
                const wb = WINBACK_STATUS_META[c.status_winback] ?? WINBACK_STATUS_META.nao_acionado;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setLastCampaignModal(campaignModal);
                      setCampaignModal(null);
                      setSelectedCampaign(c);
                      setModalOpen(true);
                    }}
                    className="w-full text-left rounded-lg bg-slate-900/60 border border-white/5 hover:border-k2-cyan/40 hover:bg-slate-900/80 p-3 transition-all"
                  >
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className="font-medium text-slate-100">{c.client_name}</span>
                      <span className="font-mono text-xs text-slate-400">{c.phone}</span>
                      <Badge className={cn("font-medium border text-[10px]", wb.cls)}>{wb.label}</Badge>
                      <ProviderBadge provider={c.current_provider} />
                    </div>
                    <p className="text-xs text-slate-400">
                      {c.old_plan_name ?? "—"} · cancelou em {format(new Date(c.cancellation_date), "dd/MM/yy", { locale: ptBR })}
                      {c.total_tentativas > 0 && ` · ${c.total_tentativas} tentativa(s)`}
                    </p>
                  </button>
                );
              });
            })()}
          </div>
        </DialogContent>
      </Dialog>

      <WinbackProviderBreakdownModal
        open={showProviderModal}
        onClose={() => setShowProviderModal(false)}
        contacts={(campaignModal
          ? campaigns.filter((c) => campaignModal.ids.includes(c.id) && !!c.current_provider)
          : []
        ).map((c) => ({
          id: c.id,
          client_name: c.client_name,
          phone: c.phone,
          ixc_contract_id: c.ixc_contract_id,
          current_provider: c.current_provider,
        }))}
      />

      {/* Lista de clientes em funil de winback */}
      <Card className="bg-slate-900/60 border-white/10 backdrop-blur p-6">
        <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
          <div className="flex items-start gap-2">
            <MessageCircle className="w-5 h-5 text-k2-cyan mt-0.5" />
            <div>
              <h3 className="text-lg font-semibold text-slate-100">Clientes em funil de winback</h3>
              <p className="text-xs text-slate-400">Acompanhe o progresso da Elis na recuperação de ex-clientes</p>
              {selectedCampaignDay && (
                <p className="text-[11px] text-k2-cyan mt-1">
                  Filtrando pela campanha de {format(new Date(selectedCampaignDay), "dd/MM/yy", { locale: ptBR })}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {stats.precisaReacionar > 0 && (
              <Badge className="bg-amber-500/15 border border-amber-500/40 text-amber-300 animate-pulse text-[10px]">
                ⏰ {stats.precisaReacionar} para reacionar
              </Badge>
            )}
            <Button variant="ghost" size="sm" onClick={loadCampaigns} className="text-emerald-300 hover:text-emerald-200 hover:bg-emerald-500/10">
              <RefreshCw className="w-4 h-4 mr-2" />
              Atualizar
            </Button>
          </div>
        </div>

        {/* Filtros (Fase 2 + 3) */}
        {campaigns.length > 0 && (
          <div className="mb-4 space-y-3">
            <Input
              placeholder="Buscar por nome ou telefone..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="bg-slate-950/60 border-white/10 text-slate-100 placeholder:text-slate-500 text-sm"
            />

            {/* Visões rápidas — combinações pré-definidas usadas pelo time */}
            {(() => {
              const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
              const todayMs = todayStart.getTime();
              const isToday = (iso: string | null) => !!iso && new Date(iso).getTime() >= todayMs;
              const hasProvider = (c: CampaignRow) => !!(c.current_provider && c.current_provider.trim());
              const isOportHoje = (c: CampaignRow) =>
                (c.status_winback === "interesse" || c.status_winback === "em_negociacao")
                && isToday(c.created_at);
              const isFinProvedor = (c: CampaignRow) =>
                c.status_winback === "pendencia_financeira" && hasProvider(c);
              const quickOpts = [
                { key: "todas" as const, label: "Todas as oportunidades", count: campaigns.length },
                { key: "oport_hoje" as const, label: "Oportunidades comerciais (hoje)", count: campaigns.filter(isOportHoje).length },
                { key: "fin_provedor" as const, label: "Pendências financeiras (com provedor)", count: campaigns.filter(isFinProvedor).length },
              ];
              return (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="uppercase tracking-wide text-[10px] text-slate-400 mr-1">Visões rápidas:</span>
                  {quickOpts.map((opt) => {
                    const active = quickFilter === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setQuickFilter(opt.key)}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-all",
                          active
                            ? "border-k2-cyan/60 bg-k2-cyan/10 text-k2-cyan"
                            : "border-white/10 bg-slate-900/60 text-slate-300 hover:border-white/20 hover:text-slate-100",
                        )}
                      >
                        {opt.label}
                        <span className="text-[10px] text-slate-400 tabular-nums">{opt.count}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })()}

            <div className="flex flex-wrap gap-1.5">
              {([
                { key: "todos", label: "Todos", count: campaigns.length },
                { key: "reacionar", label: "⏰ Reacionar", count: campaigns.filter(isPrecisaReacionar).length },
                { key: "nao_acionado", label: "Não acionado", count: campaigns.filter(c => c.status_winback === "nao_acionado").length },
                { key: "acionado", label: "Acionado", count: campaigns.filter(c => c.status_winback === "acionado").length },
                { key: "respondeu", label: "Respondeu", count: campaigns.filter(c => c.status_winback === "respondeu").length },
                { key: "interesse", label: "Interesse", count: campaigns.filter(c => c.status_winback === "interesse").length },
                { key: "em_negociacao", label: "Em negociação", count: campaigns.filter(c => c.status_winback === "em_negociacao").length },
                { key: "agendado", label: "📅 Agendados", count: campaigns.filter(c => c.status_winback === "agendado" || !!c.scheduled_callback_at).length },
                { key: "sem_interesse", label: "Sem interesse", count: campaigns.filter(c => c.status_winback === "sem_interesse").length },
                { key: "sem_resposta", label: "Sem resposta", count: campaigns.filter(c => c.status_winback === "sem_resposta").length },
                { key: "recuperado", label: "Recuperados", count: campaigns.filter(c => c.status_winback === "recuperado").length },
              ] as const).map((opt) => {
                const active = statusFilter === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setStatusFilter(opt.key as any)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-all",
                      active
                        ? "border-k2-cyan/60 bg-k2-cyan/10 text-k2-cyan"
                        : "border-white/10 bg-slate-900/60 text-slate-300 hover:border-white/20 hover:text-slate-100",
                    )}
                  >
                    {opt.label}
                    <span className="text-[10px] text-slate-400 tabular-nums">{opt.count}</span>
                  </button>
                );
              })}
            </div>

            {/* Filtros avançados (Fase 3) */}
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 pt-1">
              <div className="flex items-center gap-1.5">
                <span className="uppercase tracking-wide text-[10px]">Cancelado:</span>
                {([
                  { k: "todos", l: "Todos" },
                  { k: "7d", l: "≤ 7d" },
                  { k: "30d", l: "≤ 30d" },
                  { k: "90d", l: "≤ 90d" },
                ] as const).map((opt) => (
                  <button
                    key={opt.k}
                    type="button"
                    onClick={() => setPeriodFilter(opt.k)}
                    className={cn(
                      "rounded-md px-2 py-0.5 border transition-all",
                      periodFilter === opt.k
                        ? "border-k2-cyan/50 bg-k2-cyan/10 text-k2-cyan"
                        : "border-white/10 bg-slate-900/60 hover:border-white/20",
                    )}
                  >{opt.l}</button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <span className="uppercase tracking-wide text-[10px]">Tentativas:</span>
                {([
                  { k: "todos", l: "Todas" },
                  { k: "0", l: "0" },
                  { k: "1", l: "1" },
                  { k: "2+", l: "2+" },
                  { k: "3+", l: "3+" },
                ] as const).map((opt) => (
                  <button
                    key={opt.k}
                    type="button"
                    onClick={() => setTentativasFilter(opt.k)}
                    className={cn(
                      "rounded-md px-2 py-0.5 border transition-all",
                      tentativasFilter === opt.k
                        ? "border-k2-cyan/50 bg-k2-cyan/10 text-k2-cyan"
                        : "border-white/10 bg-slate-900/60 hover:border-white/20",
                    )}
                  >{opt.l}</button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <span className="uppercase tracking-wide text-[10px]">Ordenar:</span>
                {([
                  { k: "recentes", l: "Mais recentes" },
                  { k: "antigos", l: "Mais antigos" },
                  { k: "tentativas", l: "Tentativas" },
                  { k: "ultimo_contato", l: "Último contato" },
                ] as const).map((opt) => (
                  <button
                    key={opt.k}
                    type="button"
                    onClick={() => setCampaignSort(opt.k)}
                    className={cn(
                      "rounded-md px-2 py-0.5 border transition-all",
                      campaignSort === opt.k
                        ? "border-k2-cyan/50 bg-k2-cyan/10 text-k2-cyan"
                        : "border-white/10 bg-slate-900/60 hover:border-white/20",
                    )}
                  >{opt.l}</button>
                ))}
              </div>
            </div>

            {/* Filtro por campanha (label) */}
            {(() => {
              const labels = Array.from(
                new Set(campaigns.map((c) => c.campaign_label).filter((l): l is string => !!l && !!l.trim())),
              ).sort((a, b) => b.localeCompare(a));
              const semRotuloCount = campaigns.filter((c) => !c.campaign_label || !c.campaign_label.trim()).length;
              if (labels.length === 0 && semRotuloCount === 0) return null;
              return (
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                  <span className="uppercase tracking-wide text-[10px]">Campanha:</span>
                  <button
                    type="button"
                    onClick={() => setCampaignLabelFilter("todas")}
                    className={cn(
                      "rounded-md px-2 py-0.5 border transition-all",
                      campaignLabelFilter === "todas"
                        ? "border-k2-cyan/50 bg-k2-cyan/10 text-k2-cyan"
                        : "border-white/10 bg-slate-900/60 hover:border-white/20",
                    )}
                  >Todas</button>
                  {labels.map((lbl) => {
                    const count = campaigns.filter((c) => c.campaign_label === lbl).length;
                    return (
                      <button
                        key={lbl}
                        type="button"
                        onClick={() => setCampaignLabelFilter(lbl)}
                        className={cn(
                          "rounded-md px-2 py-0.5 border transition-all inline-flex items-center gap-1",
                          campaignLabelFilter === lbl
                            ? "border-k2-cyan/50 bg-k2-cyan/10 text-k2-cyan"
                            : "border-white/10 bg-slate-900/60 hover:border-white/20",
                        )}
                      >
                        <Megaphone className="w-3 h-3" />
                        {lbl}
                        <span className="text-[10px] text-slate-400 tabular-nums">({count})</span>
                      </button>
                    );
                  })}
                  {semRotuloCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setCampaignLabelFilter("__sem_rotulo__")}
                      className={cn(
                        "rounded-md px-2 py-0.5 border transition-all inline-flex items-center gap-1",
                        campaignLabelFilter === "__sem_rotulo__"
                          ? "border-k2-cyan/50 bg-k2-cyan/10 text-k2-cyan"
                          : "border-white/10 bg-slate-900/60 hover:border-white/20",
                      )}
                    >
                      Sem rótulo
                      <span className="text-[10px] text-slate-400 tabular-nums">({semRotuloCount})</span>
                    </button>
                  )}
                </div>
              );
            })()}
          </div>
        )}

        {(() => {
          let filtered = campaigns.filter((c) => {
            if (statusFilter === "reacionar" && !isPrecisaReacionar(c)) return false;
            if (statusFilter === "agendado") {
              if (c.status_winback !== "agendado" && !c.scheduled_callback_at) return false;
            } else if (statusFilter !== "todos" && statusFilter !== "reacionar" && c.status_winback !== statusFilter) {
              return false;
            }
            // Filtro de performance (cards do WinbackCampaignSummary)
            if (perfFilter !== "all") {
              const perfPred: Record<Exclude<PerfFilter, "all">, (x: CampaignRow) => boolean> = {
                disparados: (x) => !!x.sent_at,
                responderam: (x) => ["respondeu","interesse","em_negociacao","sem_interesse","recuperado"].includes(x.status_winback),
                pediram_proposta: (x) => !!x.offer_used,
                prontos: (x) => x.status_winback === "interesse" || x.status_winback === "em_negociacao",
                agendados: (x) => !!x.scheduled_callback_at && x.status_winback !== "recuperado",
                recuperados: (x) => x.status_winback === "recuperado",
                handoff: (x) => !!x.handoff_sent_at,
                financeiro: (x) => x.status_winback === "pendencia_financeira",
                nao_fechou: (x) => x.status_winback === "nao_fechou",
              };
              if (!perfPred[perfFilter](c)) return false;
            }
            if (searchQuery.trim()) {
              const q = searchQuery.toLowerCase();
              if (!c.client_name.toLowerCase().includes(q) && !c.phone.toLowerCase().includes(q)) return false;
            }
            // Filtro de período de cancelamento
            if (periodFilter !== "todos") {
              const days = periodFilter === "7d" ? 7 : periodFilter === "30d" ? 30 : 90;
              const ms = Date.now() - new Date(c.cancellation_date).getTime();
              if (ms > days * 86400000) return false;
            }
            // Filtro de tentativas
            const t = c.total_tentativas ?? 0;
            if (tentativasFilter === "0" && t !== 0) return false;
            if (tentativasFilter === "1" && t !== 1) return false;
            if (tentativasFilter === "2+" && t < 2) return false;
            if (tentativasFilter === "3+" && t < 3) return false;
            // Filtro por lote (campanha = dia)
            if (selectedCampaignDay) {
              const ref = c.sent_at ?? c.cancellation_date;
              if (!ref) return false;
              if (format(new Date(ref), "yyyy-MM-dd") !== selectedCampaignDay) return false;
            }
            // Filtro por label de campanha
            if (campaignLabelFilter === "__sem_rotulo__") {
              if (c.campaign_label && c.campaign_label.trim()) return false;
            } else if (campaignLabelFilter !== "todas" && c.campaign_label !== campaignLabelFilter) return false;
            // Visões rápidas (Quick Filters)
            if (quickFilter === "oport_hoje") {
              const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
              const isInteresse = c.status_winback === "interesse" || c.status_winback === "em_negociacao";
              const created = c.created_at ? new Date(c.created_at).getTime() : 0;
              if (!isInteresse || created < todayStart.getTime()) return false;
            } else if (quickFilter === "fin_provedor") {
              if (c.status_winback !== "pendencia_financeira") return false;
              if (!c.current_provider || !c.current_provider.trim()) return false;
            }
            return true;
          });

          // Ordenação — quando filtrando agendados, prioriza data do callback (mais próximo primeiro)
          const isAgendadosView = statusFilter === "agendado" || perfFilter === "agendados";
          filtered = [...filtered].sort((a, b) => {
            if (isAgendadosView) {
              const ta = a.scheduled_callback_at ? new Date(a.scheduled_callback_at).getTime() : Infinity;
              const tb = b.scheduled_callback_at ? new Date(b.scheduled_callback_at).getTime() : Infinity;
              return ta - tb;
            }
            if (campaignSort === "antigos") {
              return new Date(a.cancellation_date).getTime() - new Date(b.cancellation_date).getTime();
            }
            if (campaignSort === "recentes") {
              return new Date(b.cancellation_date).getTime() - new Date(a.cancellation_date).getTime();
            }
            if (campaignSort === "tentativas") {
              return (b.total_tentativas ?? 0) - (a.total_tentativas ?? 0);
            }
            // ultimo_contato
            const ta = a.ultimo_contato_em ? new Date(a.ultimo_contato_em).getTime() : 0;
            const tb = b.ultimo_contato_em ? new Date(b.ultimo_contato_em).getTime() : 0;
            return tb - ta;
          });

          if (campaigns.length === 0) {
            return (
              <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-8 text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-800/60 border border-white/10">
                  <MessageCircle className="h-6 w-6 text-slate-500" />
                </div>
                <p className="text-sm text-slate-300 font-medium">Nenhuma campanha ainda</p>
                <p className="text-xs text-slate-500 mt-1">
                  Busque cancelados acima e dispare a primeira pesquisa.
                </p>
              </div>
            );
          }

          if (filtered.length === 0) {
            return (
              <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] p-6 text-center">
                <p className="text-xs text-slate-500">Nenhuma campanha bate com os filtros atuais.</p>
              </div>
            );
          }

          // Ações em lote
          const selectableIds = filtered
            .filter((c) => c.status_winback !== "recuperado" && c.status_winback !== "sem_interesse")
            .map((c) => c.id);
          const allSelected = selectableIds.length > 0 && selectableIds.every((id) => selectedCampaigns.has(id));
          const toggleAllSelection = () => {
            if (allSelected) setSelectedCampaigns(new Set());
            else setSelectedCampaigns(new Set(selectableIds));
          };
          const toggleOne = (id: string) => {
            const next = new Set(selectedCampaigns);
            next.has(id) ? next.delete(id) : next.add(id);
            setSelectedCampaigns(next);
          };
          const reacionarLote = async () => {
            if (selectedCampaigns.size === 0) return;
            setBatchSending(true);
            const { data, error } = await supabase.functions.invoke("winback-reactivate", {
              body: { campaign_ids: Array.from(selectedCampaigns) },
            });
            setBatchSending(false);
            if (error || !(data as any)?.ok) {
              toast({ title: "Falha no reacionamento", description: error?.message || (data as any)?.error, variant: "destructive" });
              return;
            }
            const r = data as any;
            toast({ title: `Reacionamento enviado 🔁`, description: `${r.success} ok · ${r.failed} falharam` });
            setSelectedCampaigns(new Set());
            loadCampaigns();
          };

          return (
            <div className="space-y-3">
              {/* Barra de seleção em lote */}
              <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                <div className="flex items-center gap-2">
                  <Checkbox checked={allSelected} onCheckedChange={toggleAllSelection} />
                  <span className="text-slate-400">
                    {selectedCampaigns.size > 0
                      ? `${selectedCampaigns.size} selecionada${selectedCampaigns.size > 1 ? "s" : ""}`
                      : `${filtered.length} de ${campaigns.length} campanha${campaigns.length > 1 ? "s" : ""}`}
                  </span>
                </div>
                {selectedCampaigns.size > 0 && (
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setSelectedCampaigns(new Set())}
                      className="h-7 text-xs border-white/15 bg-slate-900/60 text-slate-300 hover:bg-white/5"
                    >
                      Limpar
                    </Button>
                    <Button
                      size="sm"
                      onClick={reacionarLote}
                      disabled={batchSending}
                      className="h-7 text-xs bg-amber-500/20 border border-amber-500/40 text-amber-200 hover:bg-amber-500/30"
                    >
                      {batchSending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Send className="w-3 h-3 mr-1" />}
                      Reacionar selecionadas ({selectedCampaigns.size})
                    </Button>
                  </div>
                )}
              </div>

              <div className="space-y-2 max-h-[480px] overflow-y-auto pr-1">
                {filtered.map((c, idx) => {
                  const wb = WINBACK_STATUS_META[c.status_winback] ?? WINBACK_STATUS_META.nao_acionado;
                  const reacionar = isPrecisaReacionar(c);
                  const isSelected = selectedCampaigns.has(c.id);
                  const isSelectable = c.status_winback !== "recuperado" && c.status_winback !== "sem_interesse";
                  return (
                    <div
                      key={c.id}
                      className={cn(
                        "flex items-center justify-between rounded-xl bg-slate-900/40 border border-white/5 p-3 text-sm transition-all duration-200 hover:bg-slate-900/60 hover:border-k2-cyan/30 animate-fade-in gap-3 flex-wrap",
                        reacionar && "border-amber-500/30",
                        isSelected && "border-k2-cyan/40 bg-k2-cyan/[0.04]",
                      )}
                      style={{ animationDelay: `${Math.min(idx * 0.03, 0.3)}s` }}
                    >
                      {isSelectable && (
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={() => toggleOne(c.id)}
                          onClick={(e) => e.stopPropagation()}
                          className="flex-shrink-0"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => { setSelectedCampaign(c); setModalOpen(true); }}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2 mb-1 flex-wrap">
                          <span className="font-medium text-slate-100">{c.client_name}</span>
                          <span className="font-mono text-xs text-slate-400">{c.phone}</span>
                          <Badge className={cn("font-medium border text-[10px]", wb.cls)}>
                            {c.status_winback === "recuperado" && "✓ "}{wb.label}
                          </Badge>
                          {c.current_provider && (
                            <span
                              className="inline-flex items-center gap-1 rounded-md border border-k2-cyan/50 bg-k2-cyan/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-k2-cyan shadow-[0_0_10px_rgba(0,217,163,0.35)]"
                              title="Provedor informado pelo cliente"
                            >
                              📡 {c.current_provider}
                            </span>
                          )}
                          {reacionar && (
                            <Badge className="border text-[10px] bg-amber-500/15 border-amber-500/40 text-amber-300 animate-pulse">
                              ⏰ reacionar
                            </Badge>
                          )}
                          {c.detected_sentiment && (
                            <Badge className="bg-slate-800/60 border border-white/10 text-slate-300 text-[10px]">
                              {c.detected_sentiment}
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-slate-400">
                          Plano antigo: {c.old_plan_name ?? "—"} · cancelou em {format(new Date(c.cancellation_date), "dd/MM/yy", { locale: ptBR })}
                        </p>
                        {/* Info extra quando filtrando agendados */}
                        {(statusFilter === "agendado" || perfFilter === "agendados") && c.scheduled_callback_at && (() => {
                          const when = new Date(c.scheduled_callback_at);
                          const diffMs = when.getTime() - Date.now();
                          const isLate = diffMs < 0;
                          const isSoon = !isLate && diffMs < 2 * 60 * 60 * 1000;
                          const cls = isLate
                            ? "bg-rose-500/15 border-rose-500/40 text-rose-300"
                            : isSoon
                              ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
                              : "bg-slate-700/40 border-slate-500/30 text-slate-300";
                          const tagLabel = isLate ? "Atrasado" : isSoon ? "Em breve" : "Agendado";
                          return (
                            <div className="mt-1.5 flex items-center gap-2 flex-wrap text-[11px]">
                              <Badge className={cn("border font-medium", cls)}>
                                <CalendarClock className="w-3 h-3 mr-1 inline" />
                                {tagLabel} · {format(when, "dd/MM HH:mm", { locale: ptBR })}
                              </Badge>
                              <span className="text-slate-400 italic truncate max-w-[28ch]" title={c.scheduled_callback_note ?? ""}>
                                {c.scheduled_callback_note ?? "—"}
                              </span>
                            </div>
                          );
                        })()}
                      </button>
                      <div className="flex flex-col items-end gap-0.5 text-xs text-slate-400 whitespace-nowrap">
                        {c.total_tentativas > 0 && (
                          <span className="text-slate-300">
                            {c.total_tentativas} {c.total_tentativas === 1 ? "tentativa" : "tentativas"}
                          </span>
                        )}
                        {c.ultimo_contato_em && (
                          <span className="text-slate-500">
                            último contato {format(new Date(c.ultimo_contato_em), "dd/MM HH:mm", { locale: ptBR })}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </Card>

      {/* Modal de timeline (Fase 2) */}
      <WinbackTimelineModal
        campaign={selectedCampaign}
        open={modalOpen}
        onOpenChange={setModalOpen}
        onUpdated={loadCampaigns}
        onBack={lastCampaignModal ? () => {
          const back = lastCampaignModal;
          setLastCampaignModal(null);
          setCampaignModal(back);
        } : undefined}
      />

      <WinbackClientInteractionModal
        open={!!interactionClient}
        onClose={() => setInteractionClient(null)}
        client={interactionClient}
      />

      {/* Dialog: capturar motivo do "Negociou e não fechou" */}
      <Dialog
        open={!!naoFechouDialog.campaign}
        onOpenChange={(o) => { if (!o && !naoFechouDialog.saving) setNaoFechouDialog({ campaign: null, motivo: "", saving: false }); }}
      >
        <DialogContent className="bg-slate-900 border-white/10 text-slate-100 max-w-md">
          <DialogHeader>
            <DialogTitle className="text-orange-300 flex items-center gap-2">
              <XCircle className="w-4 h-4" /> Negociou e não fechou
            </DialogTitle>
            <DialogDescription className="text-slate-400">
              {naoFechouDialog.campaign?.client_name} — registre o motivo da não conversão. Vai aparecer como card "Não fechou" na campanha.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label className="text-xs text-slate-300">Motivo</Label>
            <Textarea
              value={naoFechouDialog.motivo}
              onChange={(e) => setNaoFechouDialog((s) => ({ ...s, motivo: e.target.value }))}
              placeholder="Ex.: cliente achou caro, já contratou outra operadora, prefere internet móvel…"
              rows={4}
              disabled={naoFechouDialog.saving}
              className="bg-slate-950/60 border-white/10 text-slate-100"
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setNaoFechouDialog({ campaign: null, motivo: "", saving: false })}
              disabled={naoFechouDialog.saving}
              className="border-white/15 bg-slate-900/60 text-slate-200 hover:bg-white/5"
            >
              Cancelar
            </Button>
            <Button
              onClick={confirmNaoFechou}
              disabled={naoFechouDialog.saving || !naoFechouDialog.motivo.trim()}
              className="bg-orange-500 hover:bg-orange-400 text-slate-900 font-medium"
            >
              {naoFechouDialog.saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <XCircle className="w-4 h-4 mr-2" />}
              Confirmar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

