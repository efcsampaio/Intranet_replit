import { useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { Megaphone, TrendingUp, Trophy, PauseCircle, PlayCircle, XCircle, Loader2, Clock, CalendarClock, Check, CheckCheck, Send, RefreshCw, MessageCircle, UserCheck, Headphones, HandHeart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";

import type { StatusWinback } from "./AdminChurnCampaign";

export type CampaignLifecycle = "ativa" | "pausada" | "encerrada";

interface CampaignLite {
  id: string;
  client_name?: string | null;
  phone?: string | null;
  status?: string | null;
  sent_at: string | null;
  scheduled_send_at?: string | null;
  cancellation_date: string;
  status_winback: StatusWinback;
  campaign_label?: string | null;
  campaign_lifecycle?: CampaignLifecycle | null;
  conversation_id?: string | null;
  total_tentativas?: number | null;
  responded_at?: string | null;
  scheduled_callback_at?: string | null;
  handoff_sent_at?: string | null;
  offer_used?: string | null;
}

export type WinbackPerfFilter =
  | "all"
  | "disparados"
  | "responderam"
  | "pediram_proposta"
  | "prontos"
  | "agendados"
  | "recuperados"
  | "handoff"
  | "financeiro"
  | "nao_fechou";

interface Props {
  campaigns: CampaignLite[];
  selectedDay: string | null;
  onSelectDay: (day: string | null) => void;
  onChanged?: () => void;
  onOpenClients?: (bucket: { label: string; ids: string[] }) => void;
  perfFilter?: WinbackPerfFilter;
  onPerfFilterChange?: (key: WinbackPerfFilter) => void;
}

interface Bucket {
  key: string;
  groupKey: string; // yyyy-MM-dd da data mais recente (para retrocompat com filtro por dia)
  label: string;
  date: Date; // referência (mais recente)
  startDate: Date | null;
  endDate: Date | null;
  lifecycle: CampaignLifecycle;
  ids: string[];
  total: number;
  counts: Record<StatusWinback, number>;
  pending: CampaignLite[]; // aguardando disparo (status=pending com schedule)
  // Acompanhamento da 2ª chamada (Copa do Mundo)
  secondShot: {
    sent: number;       // total_tentativas >= 2
    waiting: number;    // recebeu 2º e ainda está acionado/sem resposta
    responded: number;  // recebeu 2º e respondeu
    noInterest: number; // recebeu 2º e foi para sem_interesse/sem_resposta
    eligible: number;   // 1ª tentativa, sem resposta — vai receber 2º automaticamente
  };
}

const STATUS_COLORS: Record<StatusWinback, string> = {
  nao_acionado: "bg-slate-500/70",
  acionado: "bg-k2-blue-accent/80",
  respondeu: "bg-k2-cyan/80",
  interesse: "bg-amber-400/80",
  em_negociacao: "bg-violet-400/80",
  agendado: "bg-violet-400/80",
  sem_interesse: "bg-rose-400/80",
  sem_resposta: "bg-slate-400/60",
  recuperado: "bg-emerald-400/90",
  pendencia_financeira: "bg-amber-500/80",
  resolvido_financeiro: "bg-slate-400/70",
  atendimento: "bg-sky-400/80",
  nao_fechou: "bg-orange-400/80",
};

const STATUS_LABELS: Record<StatusWinback, string> = {
  nao_acionado: "Não acionado",
  acionado: "Acionado",
  respondeu: "Respondeu",
  interesse: "Interesse",
  em_negociacao: "Em negociação",
  agendado: "Agendado",
  sem_interesse: "Sem interesse",
  sem_resposta: "Sem resposta",
  recuperado: "Recuperado",
  pendencia_financeira: "Pendência financeira",
  resolvido_financeiro: "Pendência resolvida",
  atendimento: "Atendimento",
  nao_fechou: "Não fechou",
};

const ALL_STATUSES: StatusWinback[] = [
  "nao_acionado", "acionado", "respondeu", "interesse", "em_negociacao", "agendado", "atendimento", "nao_fechou", "sem_interesse", "sem_resposta", "recuperado", "pendencia_financeira", "resolvido_financeiro",
];

const LIFECYCLE_META: Record<CampaignLifecycle, { label: string; cls: string; dot: string }> = {
  ativa: { label: "Ativa", cls: "border-emerald-400/40 bg-emerald-400/10 text-emerald-300", dot: "bg-emerald-400" },
  pausada: { label: "Pausada", cls: "border-amber-400/40 bg-amber-400/10 text-amber-300", dot: "bg-amber-400" },
  encerrada: { label: "Encerrada", cls: "border-slate-400/30 bg-slate-500/10 text-slate-300", dot: "bg-slate-400" },
};

export function WinbackCampaignSummary({ campaigns, selectedDay, onSelectDay, onChanged, onOpenClients, perfFilter = "all", onPerfFilterChange }: Props) {
  const [lifecycleFilter, setLifecycleFilter] = useState<"todas" | CampaignLifecycle>("ativa");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingBucket, setPendingBucket] = useState<Bucket | null>(null);

  const buckets = useMemo<Bucket[]>(() => {
    const map = new Map<string, Bucket>();
    campaigns.forEach((c) => {
      const ref = c.sent_at ?? c.scheduled_send_at ?? c.cancellation_date;
      if (!ref) return;
      const d = new Date(ref);
      if (isNaN(d.getTime())) return;
      const label = (c.campaign_label && c.campaign_label.trim()) || `Campanha ${format(d, "dd/MM/yy", { locale: ptBR })}`;
      // 1 card por campanha (agrupa só por label)
      const key = label;
      let b = map.get(key);
      if (!b) {
        b = {
          key,
          groupKey: format(d, "yyyy-MM-dd"),
          label,
          date: d,
          startDate: d,
          endDate: d,
          lifecycle: (c.campaign_lifecycle as CampaignLifecycle) ?? "ativa",
          ids: [],
          total: 0,
          counts: { nao_acionado: 0, acionado: 0, respondeu: 0, interesse: 0, em_negociacao: 0, agendado: 0, sem_interesse: 0, sem_resposta: 0, recuperado: 0, pendencia_financeira: 0, resolvido_financeiro: 0, atendimento: 0, nao_fechou: 0 },
          pending: [],
          secondShot: { sent: 0, waiting: 0, responded: 0, noInterest: 0, eligible: 0 },
        };
        map.set(key, b);
      }
      b.total += 1;
      b.ids.push(c.id);
      b.counts[c.status_winback] = (b.counts[c.status_winback] ?? 0) + 1;
      // Tracking 2ª chamada (Copa do Mundo)
      const tentativas = c.total_tentativas ?? 0;
      if (tentativas >= 2) {
        b.secondShot.sent += 1;
        if (["respondeu", "interesse", "em_negociacao", "recuperado"].includes(c.status_winback)) {
          b.secondShot.responded += 1;
        } else if (["sem_interesse", "sem_resposta"].includes(c.status_winback)) {
          b.secondShot.noInterest += 1;
        } else {
          b.secondShot.waiting += 1;
        }
      } else if (tentativas === 1 && c.status_winback === "acionado" && !c.responded_at) {
        b.secondShot.eligible += 1;
      }
      if (b.startDate && d < b.startDate) b.startDate = d;
      if (b.endDate && d > b.endDate) { b.endDate = d; b.date = d; b.groupKey = format(d, "yyyy-MM-dd"); }
      // pendentes: status='pending' (na fila de disparo)
      if (c.status === "pending" && c.status_winback === "nao_acionado") {
        b.pending.push(c);
      }
      const lc = (c.campaign_lifecycle as CampaignLifecycle) ?? "ativa";
      // lifecycle do bucket = mais "viva" entre os registros (ativa > pausada > encerrada).
      // Assim, 1 registro encerrado isolado não esconde a campanha inteira.
      if (lc === "ativa") b.lifecycle = "ativa";
      else if (lc === "pausada" && b.lifecycle === "encerrada") b.lifecycle = "pausada";
    });
    // ordena pendentes por horário previsto
    map.forEach((b) => {
      b.pending.sort((a, z) => {
        const at = a.scheduled_send_at ? new Date(a.scheduled_send_at).getTime() : Infinity;
        const zt = z.scheduled_send_at ? new Date(z.scheduled_send_at).getTime() : Infinity;
        return at - zt;
      });
    });
    return Array.from(map.values()).sort((a, b) => b.date.getTime() - a.date.getTime());
  }, [campaigns]);

  const filteredBuckets = useMemo(
    () => (lifecycleFilter === "todas" ? buckets : buckets.filter((b) => b.lifecycle === lifecycleFilter)),
    [buckets, lifecycleFilter],
  );

  const lifecycleCounts = useMemo(() => {
    const c = { ativa: 0, pausada: 0, encerrada: 0 };
    buckets.forEach((b) => { c[b.lifecycle] += 1; });
    return c;
  }, [buckets]);

  // Stats de entrega/leitura por conversation_id (mensagens da assistente)
  const [convStats, setConvStats] = useState<Record<string, { sent: boolean; delivered: boolean; read: boolean; failed: boolean }>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [verifyingIxc, setVerifyingIxc] = useState(false);

  const verifyIxcRecovered = async () => {
    if (verifyingIxc) return;
    setVerifyingIxc(true);
    try {
      const { data, error } = await supabase.functions.invoke("winback-verify-recovered", {
        body: { limit: 500 },
      });
      if (error) throw error;
      const recovered = (data as any)?.recovered ?? 0;
      const checked = (data as any)?.checked ?? 0;
      toast({
        title: recovered > 0 ? `${recovered} cliente(s) recuperado(s) ✓` : "Nenhum novo recuperado",
        description: `Verificados ${checked} contato(s) na base do IXC.`,
      });
      await Promise.resolve(onChanged?.());
      setRefreshTick((n) => n + 1);
    } catch (e: any) {
      toast({
        title: "Falha ao verificar IXC",
        description: e?.message ?? "Tente novamente em instantes.",
        variant: "destructive",
      });
    } finally {
      setVerifyingIxc(false);
    }
  };

  const refreshNow = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.resolve(onChanged?.());
      setRefreshTick((n) => n + 1);
      toast({ title: "Status atualizado ✓" });
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    const convIds = Array.from(new Set(
      campaigns.map((c) => c.conversation_id).filter((v): v is string => !!v)
    ));
    if (convIds.length === 0) { setConvStats({}); return; }
    let cancelled = false;
    (async () => {
      // chunk para evitar URL gigante
      const chunks: string[][] = [];
      for (let i = 0; i < convIds.length; i += 200) chunks.push(convIds.slice(i, i + 200));
      const acc: Record<string, { sent: boolean; delivered: boolean; read: boolean; failed: boolean }> = {};
      for (const ch of chunks) {
        const { data } = await supabase
          .from("whatsapp_messages")
          .select("conversation_id,status,delivered_at,read_at,failed_at,wa_message_id,role")
          .in("conversation_id", ch)
          .eq("role", "assistant");
        (data ?? []).forEach((m: any) => {
          const id = m.conversation_id as string;
          const cur = acc[id] ?? { sent: false, delivered: false, read: false, failed: false };
          if (m.wa_message_id || m.status) cur.sent = true;
          if (m.delivered_at || m.status === "delivered" || m.status === "read") cur.delivered = true;
          if (m.read_at || m.status === "read") cur.read = true;
          if (m.failed_at || m.status === "failed") cur.failed = true;
          acc[id] = cur;
        });
      }
      if (!cancelled) setConvStats(acc);
    })();
    return () => { cancelled = true; };
  }, [campaigns, refreshTick]);

  const bucketDelivery = (b: Bucket) => {
    let sent = 0, delivered = 0, read = 0, failed = 0;
    b.ids.forEach((id) => {
      const camp = campaigns.find((c) => c.id === id);
      const convId = camp?.conversation_id;
      if (!convId) return;
      const s = convStats[convId];
      if (!s) return;
      if (s.sent) sent++;
      if (s.delivered) delivered++;
      if (s.read) read++;
      if (s.failed) failed++;
    });
    return { sent, delivered, read, failed };
  };


  const updateLifecycle = async (b: Bucket, next: CampaignLifecycle) => {
    setBusyId(b.key);
    const { error } = await supabase
      .from("churn_campaigns")
      .update({ campaign_lifecycle: next })
      .in("id", b.ids);
    setBusyId(null);
    if (error) {
      toast({ title: "Erro ao atualizar campanha", description: error.message, variant: "destructive" });
      return;
    }
    toast({
      title: next === "pausada" ? "Campanha pausada ⏸" : next === "encerrada" ? "Campanha encerrada" : "Campanha reativada ▶",
    });
    onChanged?.();
  };

  if (buckets.length === 0) return null;

  return (
    <div className="rounded-2xl bg-slate-900/60 border border-white/10 p-5 backdrop-blur space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <Megaphone className="w-5 h-5 text-k2-cyan" />
          <div>
            <h3 className="text-base font-semibold text-slate-100">Campanhas</h3>
            <p className="text-xs text-slate-400">
              Cada card representa uma campanha. Clique em "Aguardando disparo" para ver o cronograma individual.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={refreshNow}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-slate-900/60 px-3 py-1 text-[11px] text-emerald-300 hover:bg-emerald-500/10 hover:text-emerald-200 transition-colors disabled:opacity-60"
            title="Atualizar status dos cards"
          >
            <RefreshCw className={cn("w-3 h-3", refreshing && "animate-spin")} />
            {refreshing ? "Atualizando…" : "Atualizar"}
          </button>
          {selectedDay && (
            <button
              type="button"
              onClick={() => onSelectDay(null)}
              className="rounded-full border border-k2-cyan/40 bg-k2-cyan/10 px-3 py-1 text-[11px] text-k2-cyan hover:bg-k2-cyan/20 transition-colors"
            >
              Limpar filtro de campanha
            </button>
          )}
        </div>
      </div>

      {/* Filtros por ciclo de vida */}
      <div className="flex flex-wrap gap-1.5">
        {([
          { k: "todas", l: "Todas", c: buckets.length },
          { k: "ativa", l: "Ativas", c: lifecycleCounts.ativa },
          { k: "pausada", l: "Pausadas", c: lifecycleCounts.pausada },
          { k: "encerrada", l: "Encerradas", c: lifecycleCounts.encerrada },
        ] as const).map((opt) => {
          const active = lifecycleFilter === opt.k;
          return (
            <button
              key={opt.k}
              type="button"
              onClick={() => setLifecycleFilter(opt.k as any)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-all",
                active
                  ? "border-k2-cyan/60 bg-k2-cyan/10 text-k2-cyan"
                  : "border-white/10 bg-slate-900/60 text-slate-300 hover:border-white/20 hover:text-slate-100",
              )}
            >
              {opt.l}
              <span className="text-[10px] text-slate-400 tabular-nums">{opt.c}</span>
            </button>
          );
        })}
      </div>

      {/* Cards de performance — clicáveis, filtram a lista de contatos abaixo */}
      {(() => {
        const cards: Array<{
          key: WinbackPerfFilter;
          label: string;
          legend: string;
          icon: any;
          accent: string;
          pred: (c: CampaignLite) => boolean;
          action?: {
            icon: any;
            title: string;
            busy: boolean;
            onClick: () => void;
          };
        }> = [
          {
            key: "disparados",
            label: "Mensagens disparadas",
            legend: "Clientes já acionados pela Elis",
            icon: Send,
            accent: "text-k2-cyan border-k2-cyan/40 bg-k2-cyan/[0.06] hover:bg-k2-cyan/10",
            pred: (c) => c.sent_at !== null,
          },
          {
            key: "responderam",
            label: "Responderam",
            legend: "Clientes que interagiram com a Elis",
            icon: MessageCircle,
            accent: "text-k2-blue-accent border-k2-blue-accent/40 bg-k2-blue-accent/[0.06] hover:bg-k2-blue-accent/10",
            pred: (c) => c.responded_at != null,
          },
          {
            key: "pediram_proposta",
            label: "Pediram Proposta",
            legend: "Aceitaram explicitamente a oferta (offer_used preenchido)",
            icon: HandHeart,
            accent: "text-amber-200 border-amber-300/40 bg-amber-300/[0.06] hover:bg-amber-300/10",
            pred: (c) => !!c.offer_used,
          },
          {
            key: "prontos",
            label: "Oportunidades comerciais",
            legend: "Clientes prontos para atendimento do time",
            icon: UserCheck,
            accent: "text-amber-300 border-amber-400/40 bg-amber-400/[0.06] hover:bg-amber-400/10",
            pred: (c) => c.status_winback === "interesse" || c.status_winback === "em_negociacao",
            action: {
              icon: RefreshCw,
              title: "Verificar no IXC quem voltou para a base",
              busy: verifyingIxc,
              onClick: verifyIxcRecovered,
            },
          },
          {
            key: "agendados",
            label: "Agendados",
            legend: "Instalações/contatos já agendados",
            icon: CalendarClock,
            accent: "text-violet-300 border-violet-400/40 bg-violet-400/[0.06] hover:bg-violet-400/10",
            pred: (c) => (c as any).scheduled_callback_at != null && c.status_winback !== "recuperado",
          },
          {
            key: "recuperados",
            label: "Recuperados",
            legend: "Clientes que voltaram a ser K2",
            icon: TrendingUp,
            accent: "text-emerald-300 border-emerald-400/40 bg-emerald-400/[0.06] hover:bg-emerald-400/10",
            pred: (c) => c.status_winback === "recuperado",
          },
          {
            key: "handoff",
            label: "Atendimentos humanos",
            legend: "Conversas encaminhadas para a equipe",
            icon: Headphones,
            accent: "text-orange-300 border-orange-400/40 bg-orange-400/[0.06] hover:bg-orange-400/10",
            pred: (c) => (c as any).handoff_sent_at != null,
          },
          {
            key: "financeiro",
            label: "Pendências financeiras",
            legend: "Clientes aguardando retorno do financeiro",
            icon: Headphones,
            accent: "text-amber-200 border-amber-500/40 bg-amber-500/[0.06] hover:bg-amber-500/10",
            pred: (c) => c.status_winback === "pendencia_financeira",
          },
          {
            key: "nao_fechou",
            label: "Não fechou",
            legend: "Negociou mas não retornou",
            icon: XCircle,
            accent: "text-orange-300 border-orange-400/40 bg-orange-400/[0.06] hover:bg-orange-400/10",
            pred: (c) => c.status_winback === "nao_fechou",
          },
        ];
        return (
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
            {cards.map((card) => {
              const Icon = card.icon;
              const matched = campaigns.filter(card.pred);
              const value = matched.length;
              const active = perfFilter === card.key;
              const handleClick = () => {
                // 1) Mantém sincronizado o filtro inline (quando configurado pelo pai)
                onPerfFilterChange?.(active ? "all" : card.key);
                // 2) Abre o modal com a lista de contatos correspondentes
                if (onOpenClients && value > 0) {
                  onOpenClients({ label: card.label, ids: matched.map((c) => c.id) });
                }
              };
              return (
                <div
                  key={card.key}
                  className={cn(
                    "relative group rounded-xl border transition-all bg-slate-950/40",
                    active
                      ? "border-k2-cyan/60 ring-1 ring-k2-cyan/40 shadow-[0_0_18px_rgba(0,217,163,0.18)] bg-k2-cyan/[0.06]"
                      : "border-white/10 hover:border-white/20",
                    value === 0 && !card.action && "opacity-50",
                  )}
                >
                  <button
                    type="button"
                    onClick={handleClick}
                    disabled={value === 0}
                    className={cn(
                      "block w-full p-3 text-left rounded-xl",
                      value === 0 && "cursor-not-allowed",
                    )}
                    title={value > 0 ? `Ver ${value} contato(s): ${card.label}` : `Sem contatos em "${card.label}"`}
                  >
                    <div className={cn("inline-flex items-center justify-center w-8 h-8 rounded-lg border mb-2", card.accent)}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="text-2xl font-semibold text-slate-100 tabular-nums leading-none">{value}</div>
                    <div className="text-[11px] font-medium text-slate-200 mt-1">{card.label}</div>
                    <div className="text-[10px] text-slate-400">{card.legend}</div>
                  </button>
                  {card.action && (() => {
                    const ActionIcon = card.action.icon;
                    return (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); card.action!.onClick(); }}
                        disabled={card.action.busy}
                        title={card.action.title}
                        className={cn(
                          "absolute top-2 right-2 inline-flex items-center justify-center w-7 h-7 rounded-md border border-white/10 bg-slate-900/70 text-slate-300 hover:text-k2-cyan hover:border-k2-cyan/40 transition-colors",
                          card.action.busy && "opacity-70 cursor-wait",
                        )}
                      >
                        <ActionIcon className={cn("w-3.5 h-3.5", card.action.busy && "animate-spin")} />
                      </button>
                    );
                  })()}
                </div>
              );
            })}
          </div>
        );
      })()}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {filteredBuckets.map((b) => {
          const respostas = b.counts.respondeu + b.counts.interesse + b.counts.em_negociacao + b.counts.recuperado;
          const taxaResposta = b.total > 0 ? Math.round((respostas / b.total) * 100) : 0;
          const taxaRecuperados = b.total > 0 ? Math.round((b.counts.recuperado / b.total) * 100) : 0;
          const concluidos = b.counts.sem_interesse + b.counts.sem_resposta + b.counts.recuperado;
          const pctConclusao = b.total > 0 ? Math.round((concluidos / b.total) * 100) : 0;
          const isActive = selectedDay === b.groupKey;
          const lifeMeta = LIFECYCLE_META[b.lifecycle];
          const isBusy = busyId === b.key;
          const pendingCount = b.pending.length;
          const nextPending = b.pending.find((p) => p.scheduled_send_at);
          return (
            <div
              key={b.key}
              className={cn(
                "group rounded-xl border p-3 bg-slate-950/40 transition-all duration-200",
                isActive ? "border-k2-cyan/60 bg-k2-cyan/[0.06] shadow-[0_0_18px_rgba(0,217,163,0.15)]" : "border-white/10 hover:border-k2-cyan/40 hover:bg-slate-900/70",
                b.lifecycle === "encerrada" && "opacity-70",
              )}
            >
              <button
                type="button"
                onClick={() => onOpenClients ? onOpenClients({ label: b.label, ids: b.ids }) : onSelectDay(isActive ? null : b.groupKey)}
                className="w-full text-left"
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={cn("inline-block w-1.5 h-1.5 rounded-full", lifeMeta.dot)} />
                      <span className="text-sm font-semibold text-slate-100 truncate" title={b.label}>{b.label}</span>
                      <span className={cn("inline-flex items-center rounded-full border px-1.5 py-0.5 text-[9px] font-medium", lifeMeta.cls)}>
                        {lifeMeta.label}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {b.startDate && b.endDate && b.startDate.getTime() !== b.endDate.getTime()
                        ? `${format(b.startDate, "dd/MM/yy", { locale: ptBR })} → ${format(b.endDate, "dd/MM/yy", { locale: ptBR })}`
                        : format(b.date, "dd/MM/yy", { locale: ptBR })}
                      {" · "}{b.total} {b.total === 1 ? "cliente" : "clientes"}
                    </div>
                    {(() => {
                      // Previsto encerrar (ativa) = data do último disparo + 1 dia.
                      // Encerrada em = data do último registro do bucket.
                      if (b.lifecycle === "encerrada") {
                        return (
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            Encerrada em <span className="text-slate-300">{format(b.endDate ?? b.date, "dd/MM/yy", { locale: ptBR })}</span>
                          </div>
                        );
                      }
                      if (b.lifecycle === "ativa") {
                        const ref = b.endDate ?? b.date;
                        const est = new Date(ref.getTime() + 24 * 60 * 60 * 1000);
                        return (
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            Previsto encerrar em <span className="text-slate-300">{format(est, "dd/MM/yy", { locale: ptBR })}</span>
                            <span className="text-slate-600"> · estimativa</span>
                          </div>
                        );
                      }
                      return null;
                    })()}
                  </div>
                  <div className="flex flex-col items-end gap-0.5 text-[10px]">
                    <span className="inline-flex items-center gap-1 text-k2-cyan">
                      <TrendingUp className="w-3 h-3" /> {taxaResposta}% resp.
                    </span>
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <Trophy className="w-3 h-3" /> {taxaRecuperados}% rec.
                    </span>
                  </div>
                </div>

                {/* Barra empilhada de status */}
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800/80 flex">
                  {ALL_STATUSES.map((s) => {
                    const v = b.counts[s];
                    if (!v) return null;
                    const pct = (v / b.total) * 100;
                    return (
                      <div
                        key={s}
                        className={cn("h-full", STATUS_COLORS[s])}
                        style={{ width: `${pct}%` }}
                        title={`${STATUS_LABELS[s]}: ${v}`}
                      />
                    );
                  })}
                </div>

                {/* Conclusão */}
                <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400">
                  <span>Conclusão da campanha</span>
                  <span className="text-slate-200 tabular-nums">{pctConclusao}% ({concluidos}/{b.total})</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/60 mt-1">
                  <div
                    className="h-full bg-gradient-to-r from-k2-cyan via-emerald-400 to-emerald-500 transition-all"
                    style={{ width: `${pctConclusao}%` }}
                  />
                </div>

                {/* Métricas WhatsApp: enviadas / entregues / lidas */}
                {(() => {
                  const d = bucketDelivery(b);
                  if (d.sent === 0 && d.delivered === 0 && d.read === 0 && d.failed === 0) return null;
                  return (
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-400">
                      <span className="inline-flex items-center gap-1" title="Mensagens enviadas pelo WhatsApp">
                        <Send className="w-3 h-3 text-slate-400" />
                        <span className="text-slate-200 tabular-nums">{d.sent}</span> enviadas
                      </span>
                      <span className="inline-flex items-center gap-1" title="Entregues no aparelho">
                        <CheckCheck className="w-3 h-3 text-slate-300" />
                        <span className="text-slate-200 tabular-nums">{d.delivered}</span> entregues
                      </span>
                      <span className="inline-flex items-center gap-1" title="Lidas pelo cliente">
                        <CheckCheck className="w-3 h-3 text-k2-cyan" />
                        <span className="text-k2-cyan tabular-nums">{d.read}</span> lidas
                      </span>
                      {d.failed > 0 && (
                        <span className="inline-flex items-center gap-1 text-rose-300" title="Falha no envio">
                          <span className="tabular-nums">{d.failed}</span> falhas
                        </span>
                      )}
                    </div>
                  );
                })()}

                <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] text-slate-400">
                  {ALL_STATUSES.filter((s) => b.counts[s] > 0).map((s) => (
                    <span key={s} className="inline-flex items-center gap-1">
                      <span className={cn("inline-block w-2 h-2 rounded-full", STATUS_COLORS[s])} />
                      {STATUS_LABELS[s]} <span className="text-slate-300 tabular-nums">{b.counts[s]}</span>
                    </span>
                  ))}
                </div>
              </button>

              {/* Sub-card: Aguardando disparo */}
              {pendingCount > 0 && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setPendingBucket(b); }}
                  className="mt-3 w-full text-left rounded-lg border border-amber-400/30 bg-amber-400/[0.06] hover:bg-amber-400/10 hover:border-amber-400/50 transition-colors p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Clock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-amber-200">Aguardando disparo</div>
                        <div className="text-[10px] text-amber-300/70 truncate">
                          {nextPending?.scheduled_send_at
                            ? `Próximo: ${format(new Date(nextPending.scheduled_send_at), "dd/MM 'às' HH:mm", { locale: ptBR })}`
                            : "Cronograma indisponível"}
                        </div>
                      </div>
                    </div>
                    <span className="rounded-md bg-amber-400/20 border border-amber-400/40 px-2 py-0.5 text-xs font-bold text-amber-100 tabular-nums">
                      {pendingCount}
                    </span>
                  </div>
                </button>
              )}

              {/* Sub-card: 2ª chamada (Copa do Mundo) — auto-disparo após 24h sem resposta */}
              {(b.secondShot.sent > 0 || b.secondShot.eligible > 0) && (
                <div className="mt-3 rounded-lg border border-violet-400/30 bg-violet-400/[0.06] p-2.5">
                  <div className="flex items-center gap-2 mb-1.5">
                    <RefreshCw className="w-3.5 h-3.5 text-violet-300 shrink-0" />
                    <div className="text-xs font-semibold text-violet-200">2ª chamada</div>
                    <span className="text-[9px] text-violet-300/70">auto após 24h sem resposta</span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px]">
                    {b.secondShot.eligible > 0 && (
                      <div className="flex items-center justify-between text-amber-300/90">
                        <span>na fila p/ disparo</span>
                        <span className="tabular-nums font-semibold">{b.secondShot.eligible}</span>
                      </div>
                    )}
                    {b.secondShot.sent > 0 && (
                      <>
                        <div className="flex items-center justify-between text-violet-200">
                          <span>2º disparo enviado</span>
                          <span className="tabular-nums font-semibold">{b.secondShot.sent}</span>
                        </div>
                        {b.secondShot.waiting > 0 && (
                          <div className="flex items-center justify-between text-slate-300">
                            <span>aguardando resposta</span>
                            <span className="tabular-nums font-semibold">{b.secondShot.waiting}</span>
                          </div>
                        )}
                        {b.secondShot.responded > 0 && (
                          <div className="flex items-center justify-between text-k2-cyan">
                            <span>responderam</span>
                            <span className="tabular-nums font-semibold">{b.secondShot.responded}</span>
                          </div>
                        )}
                        {b.secondShot.noInterest > 0 && (
                          <div className="flex items-center justify-between text-rose-300">
                            <span>sem interesse</span>
                            <span className="tabular-nums font-semibold">{b.secondShot.noInterest}</span>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Ações ciclo de vida */}
              <div className="mt-3 pt-2 border-t border-white/5 flex items-center gap-1.5 justify-end">
                {b.lifecycle === "ativa" && (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isBusy}
                      onClick={(e) => { e.stopPropagation(); updateLifecycle(b, "pausada"); }}
                      className="h-7 px-2 text-[11px] text-amber-300 hover:bg-amber-500/10 hover:text-amber-200"
                    >
                      {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <PauseCircle className="w-3 h-3 mr-1" />} Pausar
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isBusy}
                      onClick={(e) => { e.stopPropagation(); updateLifecycle(b, "encerrada"); }}
                      className="h-7 px-2 text-[11px] text-rose-300 hover:bg-rose-500/10 hover:text-rose-200"
                    >
                      <XCircle className="w-3 h-3 mr-1" /> Encerrar
                    </Button>
                  </>
                )}
                {b.lifecycle === "pausada" && (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isBusy}
                      onClick={(e) => { e.stopPropagation(); updateLifecycle(b, "ativa"); }}
                      className="h-7 px-2 text-[11px] text-emerald-300 hover:bg-emerald-500/10 hover:text-emerald-200"
                    >
                      {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <PlayCircle className="w-3 h-3 mr-1" />} Reativar
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isBusy}
                      onClick={(e) => { e.stopPropagation(); updateLifecycle(b, "encerrada"); }}
                      className="h-7 px-2 text-[11px] text-rose-300 hover:bg-rose-500/10 hover:text-rose-200"
                    >
                      <XCircle className="w-3 h-3 mr-1" /> Encerrar
                    </Button>
                  </>
                )}
                {b.lifecycle === "encerrada" && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={isBusy}
                    onClick={(e) => { e.stopPropagation(); updateLifecycle(b, "ativa"); }}
                    className="h-7 px-2 text-[11px] text-emerald-300 hover:bg-emerald-500/10 hover:text-emerald-200"
                  >
                    {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <PlayCircle className="w-3 h-3 mr-1" />} Reabrir
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal: cronograma de aguardando disparo */}
      <Dialog open={!!pendingBucket} onOpenChange={(o) => !o && setPendingBucket(null)}>
        <DialogContent className="sm:max-w-2xl bg-slate-900 border-white/10 text-slate-100 max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-slate-100 flex items-center gap-2">
              <CalendarClock className="w-5 h-5 text-amber-300" />
              Cronograma de disparo
            </DialogTitle>
            <DialogDescription className="text-slate-400">
              {pendingBucket?.label} · {pendingBucket?.pending.length} contato(s) na fila
            </DialogDescription>
          </DialogHeader>

          {pendingBucket && (
            <div className="space-y-3">
              <div className="rounded-lg border border-white/10 bg-slate-950/60 p-3 text-xs text-slate-300 leading-relaxed">
                <div className="flex items-center gap-2 mb-1.5 text-amber-300 font-semibold">
                  <Clock className="w-3.5 h-3.5" /> Esquema de acionamentos
                </div>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-400">
                  <li>Disparos apenas em horário comercial: <span className="text-slate-200">seg-sáb, 09h-20h (BRT)</span>.</li>
                  <li>Limite de <span className="text-slate-200">30 mensagens/dia</span> para evitar bloqueio Meta.</li>
                  <li>Lotes de <span className="text-slate-200">3 contatos a cada 3h</span> (configurável no lançamento).</li>
                  <li>Contatos fora do horário deslizam para o próximo slot válido.</li>
                </ul>
              </div>

              <div className="space-y-1.5">
                {pendingBucket.pending.map((p, idx) => {
                  const when = p.scheduled_send_at ? new Date(p.scheduled_send_at) : null;
                  const isPast = when && when.getTime() < Date.now();
                  return (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-white/5 bg-slate-950/40 px-3 py-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-[10px] text-slate-500 tabular-nums w-6 text-right">#{idx + 1}</span>
                        <div className="min-w-0">
                          <div className="text-sm text-slate-100 truncate">{p.client_name ?? "—"}</div>
                          <div className="text-[10px] font-mono text-slate-400">{p.phone ?? ""}</div>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className={cn(
                          "text-xs font-semibold tabular-nums",
                          isPast ? "text-rose-300" : "text-amber-200",
                        )}>
                          {when ? format(when, "dd/MM 'às' HH:mm", { locale: ptBR }) : "Sem horário"}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {isPast ? "atrasado · próximo drain" : when ? "previsto" : "—"}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {pendingBucket.pending.length === 0 && (
                  <div className="text-xs text-slate-400 text-center py-6">Nenhum contato aguardando disparo.</div>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
