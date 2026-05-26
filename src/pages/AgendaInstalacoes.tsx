import { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarRange,
  CheckCircle2,
  AlertCircle,
  Search,
  UserCog,
  RefreshCw,
  Loader2,
  CalendarIcon,
  X,
  HelpCircle,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import {
  glassCardClass,
  cardLabelClass,
  cardDescClass,
  sectionTitleClass,
  filterInputClass,
} from "@/lib/theme";
import { useAgendaInstalacoes, type InstallationContact } from "@/hooks/useAgendaInstalacoes";
import { ProgressCircleBar, type StageKey } from "@/components/ProgressCircleBar";
import InstalacaoDetalheModal from "@/components/agenda/InstalacaoDetalheModal";
import PeriodoChart from "@/components/agenda/PeriodoChart";
import InstaladoresRanking from "@/components/agenda/InstaladoresRanking";
import { NapDetailSheet } from "@/components/dev/NapDetailSheet";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const PRESETS = [
  { id: "1", label: "Hoje", days: 1 },
  { id: "tomorrow", label: "Amanhã", days: 2 },
  { id: "7", label: "7 dias", days: 7 },
  { id: "15", label: "15 dias", days: 15 },
  { id: "30", label: "30 dias", days: 30 },
];

function mapStatusToStage(row: InstallationContact): StageKey {
  const sc = (row.status_contato ?? "") as string;
  const sx = (row.status_ixc ?? "") as string;

  if (sx === "F" || sc === "finalizada" || sc === "concluida") return "finished";
  if (sc === "reagendar") return "reschedule_requested";
  if (sc === "tecnico_ciente" || sc === "ciente" || sc === "tecnico_a_caminho") return "tech_ack";
  if (sc === "tecnico_enviado") return "tech_sent";
  if (sc === "confirmado") return "confirmation_confirmed";
  if (
    sc === "confirmacao_enviada" ||
    sc === "enviado" ||
    sc === "aguardando"
  ) return "confirmation_sent";
  if (sc === "boas_vindas_confirmada" || sc === "pre_confirmado") return "welcome_confirmed";
  if (sc === "boas_vindas_enviada" || sc === "pre_enviado") return "welcome_sent";
  return "none";
}

type StatusFilter = "all" | "confirmed" | "pending" | "reschedule" | "rescheduled_done" | "execucao" | "finished";

export default function AgendaInstalacoes() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [preset, setPreset] = useState("1");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailRow, setDetailRow] = useState<InstallationContact | null>(null);
  const [napOpen, setNapOpen] = useState(false);
  const [napSelected, setNapSelected] = useState<string | null>(null);
  const [dateRange, setDateRange] = useState<{ from?: Date; to?: Date } | undefined>(undefined);
  const [calendarOpen, setCalendarOpen] = useState(false);

  const presetDays = PRESETS.find((p) => p.id === preset)?.days ?? 7;
  const days = useMemo(() => {
    const ref = dateRange?.to ?? dateRange?.from;
    if (!ref) return presetDays;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diff = Math.ceil((ref.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    return Math.max(1, diff);
  }, [dateRange, presetDays]);
  const { data, isLoading, syncFromIxc, isSending } = useAgendaInstalacoes(days);
  const [lastSyncAt, setLastSyncAt] = useState<Date | null>(null);
  const syncRef = useRef(syncFromIxc);
  syncRef.current = syncFromIxc;

  // Sincronização automática com o IXC: ao abrir, ao trocar período e a cada 5 min
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        await syncRef.current({ silent: true });
      } finally {
        if (!cancelled) setLastSyncAt(new Date());
      }
    };
    run();
    const id = setInterval(run, 5 * 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState === "visible") run();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [days]);

  // Espelha o card "Instalações do dia" do Comercial: usa data_ativacao = hoje
  // para saber exatamente quais clientes foram instalados hoje.
  const todayStrSP = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const instalacoesDoDiaQuery = useQuery<{ count: number; clientIds: Set<string>; rows: InstallationContact[] }>({
    queryKey: ["agenda-finalizadas-comercial", todayStrSP],
    staleTime: 2 * 60 * 1000,
    refetchInterval: 5 * 60 * 1000,
    retry: 1,
    queryFn: async () => {
      const { data: agg, error } = await supabase.functions.invoke("ixc-query", {
        body: { action: "count_instalacoes_dia", date_from: todayStrSP },
      });
      if (error) throw error;
      return {
        count: Number((agg as any)?.count ?? 0),
        clientIds: new Set(((agg as any)?.client_ids ?? []).map((id: unknown) => String(id))),
        rows: Array.isArray((agg as any)?.instalacoes) ? (agg as any).instalacoes : [],
      };
    },
  });

  const agendaRows = useMemo(() => {
    const map = new Map<string, InstallationContact>();
    for (const row of data) map.set(`${row.client_id}:${(row.scheduled_at ?? "").slice(0, 10)}`, row);
    for (const row of instalacoesDoDiaQuery.data?.rows ?? []) {
      const key = `${row.client_id}:${(row.scheduled_at ?? "").slice(0, 10)}`;
      const existing = map.get(key);
      map.set(key, {
        ...existing,
        ...row,
        // Preserva o periodo do banco se o ixc-query retornar null
        periodo: row.periodo ?? existing?.periodo ?? null,
        tecnico_name: row.tecnico_name ?? existing?.tecnico_name ?? null,
        tecnico_id: row.tecnico_id ?? existing?.tecnico_id ?? null,
      });
    }
    return Array.from(map.values());
  }, [data, instalacoesDoDiaQuery.data?.rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let base = agendaRows.filter(
      (i) =>
        !q ||
        i.client_name.toLowerCase().includes(q) ||
        i.phone.toLowerCase().includes(q) ||
        (i.city ?? "").toLowerCase().includes(q),
    );
    const toYmd = (d: Date) => {
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const dd = String(d.getDate()).padStart(2, "0");
      return `${yyyy}-${mm}-${dd}`;
    };
    // Usa o mesmo recorte de data que é exibido na tabela (parte YYYY-MM-DD do
    // ISO bruto), evitando que conversão para o fuso local jogue agendamentos
    // de amanhã para "hoje" e vice-versa.
    const localYmd = (iso: string) => (iso ?? "").slice(0, 10);
    const todayYmd = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    const isActivatedToday = (i: InstallationContact) =>
      Boolean(instalacoesDoDiaQuery.data?.clientIds.has(String(i.client_id)));
    if (dateRange?.from) {
      const fromYmd = toYmd(dateRange.from);
      const toYmdStr = toYmd(dateRange.to ?? dateRange.from);
      const rangeIncludesToday = fromYmd <= todayYmd && todayYmd <= toYmdStr;
      base = base.filter((i) => {
        const d = i.scheduled_at ? localYmd(i.scheduled_at) : "";
        return (d >= fromYmd && d <= toYmdStr) || (rangeIncludesToday && isActivatedToday(i));
      });
    } else if (preset === "1") {
      base = base.filter(
        (i) => (i.scheduled_at && localYmd(i.scheduled_at) === todayYmd) || isActivatedToday(i),
      );
    } else if (preset === "tomorrow") {
      const t = new Date();
      t.setDate(t.getDate() + 1);
      const ymd = toYmd(t);
      base = base.filter((i) => i.scheduled_at && localYmd(i.scheduled_at) === ymd);
    } else if (preset === "7" || preset === "15" || preset === "30") {
      const days = preset === "7" ? 7 : preset === "15" ? 15 : 30;
      const end = new Date();
      end.setDate(end.getDate() + days);
      const endYmd = toYmd(end);
      base = base.filter((i) => {
        if (!i.scheduled_at) return false;
        const d = localYmd(i.scheduled_at);
        // Apenas agendamentos dentro da janela [hoje, hoje+N]; não inclui
        // instalações de datas anteriores mesmo que tenham sido ativadas hoje.
        return d >= todayYmd && d <= endYmd;
      });
    }
    return base;
  }, [agendaRows, search, preset, dateRange, instalacoesDoDiaQuery.data]);

  const isFinished = (i: InstallationContact) =>
    (i.status_contato as string) === "finalizada" ||
    (i.status_contato as string) === "concluida" ||
    String(i.status_ixc ?? "").toUpperCase() === "F";

  const isFinishedTodayByActivation = (i: InstallationContact) =>
    Boolean(instalacoesDoDiaQuery.data?.clientIds.has(String(i.client_id)));

  const isExecucao = (i: InstallationContact) =>
    String(i.status_ixc ?? "").toUpperCase() === "EX";

  const isPending = (i: InstallationContact) =>
    !isFinished(i) &&
    !isExecucao(i) &&
    i.status_contato !== "confirmado" &&
    (i.status_contato === "aguardando" ||
      i.status_contato === "nao_contatado" ||
      !i.status_contato);

  const total = filtered.length;
  // "tecnico_a_caminho" é um sub-estado de confirmada (cliente já confirmou e
  // o técnico foi despachado). Sem isso, essas OS sumiam de todos os contadores
  // quando o IXC ainda não tinha movido para EX.
  const confirmadas = filtered.filter(
    (i) => !isFinished(i) && !isExecucao(i) &&
      (i.status_contato === "confirmado" || i.status_contato === "tecnico_a_caminho"),
  ).length;
  const pendentes = filtered.filter(isPending).length;
  const reagendamentos = filtered.filter(
    (i) => !isFinished(i) && i.status_contato === "reagendar",
  ).length;
  const execucao = filtered.filter((i) => !isFinished(i) && isExecucao(i)).length;
  const finalizadasLocal = filtered.filter(isFinished).length;
  const solicitouReagendamento = filtered.filter(
    (i) => !!(i as any).rescheduled_at,
  ).length;


  // Quando o filtro de período cobre o dia atual, exibimos o número canônico
  // do dashboard comercial. Caso contrário, mantemos a contagem local da agenda.
  const scopeIncludesToday = (() => {
    if (dateRange?.from) {
      const toYmd = (d: Date) => {
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        const dd = String(d.getDate()).padStart(2, "0");
        return `${yyyy}-${mm}-${dd}`;
      };
      const fromY = toYmd(dateRange.from);
      const toY = toYmd(dateRange.to ?? dateRange.from);
      return fromY <= todayStrSP && todayStrSP <= toY;
    }
    return preset === "1" || preset === "7" || preset === "15" || preset === "30";
  })();

  const finalizadas = scopeIncludesToday && typeof instalacoesDoDiaQuery.data?.count === "number"
    ? instalacoesDoDiaQuery.data.count
    : finalizadasLocal;
  const risco = filtered.filter(
    (i) =>
      !isFinished(i) &&
      (i.status_contato === "reagendar" || i.status_contato === "aguardando"),
  ).length;

  const displayed = useMemo(() => {
    if (statusFilter === "confirmed")
      return filtered.filter(
        (i) => !isFinished(i) && !isExecucao(i) &&
          (i.status_contato === "confirmado" || i.status_contato === "tecnico_a_caminho"),
      );
    if (statusFilter === "pending")
      return filtered.filter(isPending);
    if (statusFilter === "reschedule")
      return filtered.filter((i) => !isFinished(i) && i.status_contato === "reagendar");
    if (statusFilter === "rescheduled_done")
      return filtered.filter((i) => !!(i as any).rescheduled_at);

    if (statusFilter === "execucao")
      return filtered.filter((i) => !isFinished(i) && isExecucao(i));
    if (statusFilter === "finished")
      return scopeIncludesToday && instalacoesDoDiaQuery.data
        ? filtered.filter(isFinishedTodayByActivation)
        : filtered.filter(isFinished);
    return filtered;
  }, [filtered, statusFilter, scopeIncludesToday, instalacoesDoDiaQuery.data]);

  const PAGE_SIZE = 10;
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [statusFilter, search, preset, dateRange, days]);
  const totalPages = Math.max(1, Math.ceil(displayed.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paginated = useMemo(
    () => displayed.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [displayed, currentPage],
  );

  // NAP status para os prefixos visíveis (ocupação) — atualiza colorimetria das NAPs
  const napPrefixos = useMemo(() => {
    const set = new Set<string>();
    for (const r of paginated) {
      const p = (r as any).prefixo_nap_sugerida;
      if (p) set.add(String(p));
    }
    return Array.from(set);
  }, [paginated]);

  const napOcupacaoQuery = useQuery<Record<string, { ocupacao_pct: number | null; total_ativos: number | null; capacidade: number | null }>>({
    queryKey: ["nap_ocupacao_agenda", napPrefixos.sort().join(",")],
    enabled: napPrefixos.length > 0,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("nap_ocupacao" as never)
        .select("numero_nap,total_ativos,capacidade,ocupacao_pct")
        .in("numero_nap", napPrefixos);
      if (error) throw error;
      const map: Record<string, any> = {};
      for (const r of (data ?? []) as any[]) {
        map[String(r.numero_nap)] = {
          ocupacao_pct: r.ocupacao_pct,
          total_ativos: r.total_ativos,
          capacidade: r.capacidade,
        };
      }
      return map;
    },
  });

  function napStatus(prefixo: string | null | undefined) {
    if (!prefixo) return null;
    const info = napOcupacaoQuery.data?.[String(prefixo)];
    if (!info) return { cor: "cinza" as const, pct: null as number | null };
    const pct = info.ocupacao_pct ?? (info.capacidade && info.capacidade > 0 && info.total_ativos != null ? (info.total_ativos / info.capacidade) * 100 : null);
    if (pct == null) return { cor: "cinza" as const, pct: null };
    if (pct >= 85) return { cor: "vermelho" as const, pct };
    if (pct >= 60) return { cor: "amarelo" as const, pct };
    return { cor: "verde" as const, pct };
  }

  const presetLabel = PRESETS.find((p) => p.id === preset)?.label ?? "";

  return (
    <div className="crm-scope min-h-screen bg-[#02060f] text-slate-100">
      <DashboardHeader onMenuToggle={() => setMobileOpen(true)} />
      <DashboardSidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />

      <main className="md:pl-16 pt-14 relative">
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -top-40 -left-40 h-96 w-96 rounded-full bg-cyan-500/10 blur-3xl" />
          <div className="absolute top-1/3 -right-40 h-96 w-96 rounded-full bg-emerald-500/10 blur-3xl" />
        </div>

        <div className="relative max-w-7xl mx-auto px-3 sm:px-4 md:px-8 py-4 md:py-6 space-y-4 md:space-y-5">
          {/* BLOCO 1 — Cabeçalho/Filtros */}
          <div className={glassCardClass + " !px-4 !py-4 sm:!px-6 sm:!py-5 animate-fade-in"}>
            <div className="flex items-start justify-between flex-wrap gap-3 mb-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 mb-1.5">
                  <div className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl bg-k2-cyan/15 shrink-0">
                    <CalendarRange className="h-4 w-4 text-k2-cyan" />
                  </div>
                  <h1 className={sectionTitleClass + " truncate"}>
                    <span className="sm:hidden">Agenda Inteligente</span>
                    <span className="hidden sm:inline">Agenda Inteligente de Instalações</span>
                  </h1>
                </div>
                <p className={cardDescClass + " hidden sm:block"}>
                  Acompanhe as instalações agendadas, confirme com o cliente pelo WhatsApp e reduza cancelamentos e reagendamentos.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <Dialog>
                  <DialogTrigger asChild>
                    <button
                      title="Como funciona a Agenda Inteligente"
                      className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-white/80 hover:bg-white/[0.08] transition-colors"
                    >
                      <HelpCircle className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Como funciona</span>
                      <span className="sm:hidden">Ajuda</span>
                    </button>
                  </DialogTrigger>
                  <DialogContent className="w-[calc(100vw-1.5rem)] max-w-2xl max-h-[85vh] overflow-y-auto bg-[#0b1220] border-white/10 text-white p-4 sm:p-6">
                    <DialogHeader>
                      <DialogTitle className="flex items-center gap-2">
                        <CalendarRange className="h-5 w-5 text-k2-cyan" />
                        Agenda Inteligente — Como funciona
                      </DialogTitle>
                      <DialogDescription>
                        Fluxo automatizado de confirmação de instalações via WhatsApp.
                      </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-5 text-sm text-white/80 mt-2">
                      <section>
                        <h3 className="font-semibold text-white mb-2">⏰ Sincronização e disparos</h3>
                        <ul className="list-disc pl-5 space-y-1">
                          <li>Disparo principal de boas-vindas: <b>todos os dias às 18h</b> para clientes do dia seguinte (template <code className="text-k2-cyan">k2_cecilia_confirmacao_direta</code>).</li>
                          <li>A cada <b>5 minutos</b>, das 18h às 03h, o sistema verifica novas OS e dispara só para clientes novos.</li>
                          <li>
                            <b>2ª chamada — Reforço de confirmação às 08h</b> do dia da instalação (template <code className="text-k2-cyan">k2_cecilia_confirmacao_reforco</code>):
                            disparada automaticamente pelo job <code className="text-k2-cyan">agenda-instalacoes-auto-dispatch</code> em modo <code className="text-k2-cyan">reforco</code>, agendado via <b>pg_cron às 08h (horário de Brasília)</b>.
                            Critérios de envio: instalação marcada para <b>hoje</b>, status ainda <i>aguardando</i> (laranja), que já recebeu o 1º disparo das 18h e <b>não respondeu</b>, e que ainda não recebeu o template de reforço.
                            A mensagem pede desculpas pela insistência e reforça a importância da confirmação para o técnico se preparar corretamente.
                          </li>
                          <li><b>Hoje</b> só dispara boas-vindas para clientes em laranja (pendente) ou novos que entrarem no dia — para amanhã em diante segue o fluxo completo.</li>
                          <li>Sincronização com IXC roda em background a cada 5 min (botão "Sync" para forçar).</li>
                          <li><b>Refresh de órfãos</b>: OS que somem da janela do IXC (ex: viraram <i>Reagendamento</i>) têm o status atualizado automaticamente via lookup por <code className="text-k2-cyan">os_id</code>.</li>
                        </ul>
                      </section>

                      <section>
                        <h3 className="font-semibold text-white mb-2">📋 Status do cliente</h3>
                        <ul className="list-disc pl-5 space-y-1">
                          <li><b>Boas-vindas enviada</b> (laranja) → mensagem inicial disparada, aguardando resposta.</li>
                          <li><b>Confirmação enviada / Confirmado</b> (verde) → cliente respondeu SIM.</li>
                          <li><b>Reagendar</b> (vermelho pulsante) → cliente pediu mudança ou IXC marcou como <code className="text-k2-cyan">RAG</code>.</li>
                          <li><b>Técnico ciente / a caminho</b> → mensagem de deslocamento enviada.</li>
                          <li><b>Finalizada</b> → instalação concluída no IXC.</li>
                        </ul>
                      </section>

                      <section>
                        <h3 className="font-semibold text-white mb-2">🔁 Mapeamento IXC</h3>
                        <ul className="list-disc pl-5 space-y-1">
                          <li><code className="text-k2-cyan">A</code> = Agendada · <code className="text-k2-cyan">EN</code> = Encaminhada · <code className="text-k2-cyan">AS</code> = Assumida · <code className="text-k2-cyan">DS</code> = Deslocamento · <code className="text-k2-cyan">EX</code> = Em execução · <code className="text-k2-cyan">F</code> = Finalizada · <code className="text-k2-cyan">RAG</code> = Reagendamento · <code className="text-k2-cyan">AG</code> = Aguardando agendamento.</li>
                          <li>OS no setor placeholder (técnico K2 - 107) ficam como <b>AG</b> até serem atribuídas a um técnico real.</li>
                        </ul>
                      </section>

                      <section>
                        <h3 className="font-semibold text-white mb-2">🔄 Reagendamento</h3>
                        <ul className="list-disc pl-5 space-y-1">
                          <li><b>Mesmo dia, outro período</b>: atualiza o período, marca como confirmado e segue o fluxo normal.</li>
                          <li><b>Outro dia</b>: cliente sai da lista do dia atual e entra na nova data já confirmado.</li>
                          <li>A nota de tratativa fica registrada no histórico do cliente.</li>
                        </ul>
                      </section>

                      <section>
                        <h3 className="font-semibold text-white mb-2">🆘 Handoff humano</h3>
                        <p className="mb-2">
                          A IA aciona handoff quando o cliente faz pedido <b>fora do escopo</b> do bot:
                          troca de horário após confirmar, dúvidas técnicas, reclamações, cancelamento,
                          ou qualquer mensagem que o bot não saiba resolver com segurança.
                        </p>
                        <p className="mb-2">Template Meta: <code className="text-k2-cyan">handoff_humano_atendimento</code> (variáveis: nome, telefone, agendamento, resumo IA, última mensagem).</p>
                        <p className="mb-1">Números que recebem o aviso:</p>
                        <ul className="list-disc pl-5 space-y-1">
                          <li><b>(11) 96178-6502</b></li>
                          <li><b>(11) 96181-3037</b></li>
                          <li><b>(11) 97862-5686</b></li>
                        </ul>
                        <p className="mt-2 text-xs text-white/60">
                          Anti-spam: o mesmo cliente não dispara novo handoff por 30 minutos.
                          Resumo do pedido é gerado automaticamente pela IA (Gemini Flash) com base nas últimas 8 mensagens.
                        </p>
                      </section>

                      <section>
                        <h3 className="font-semibold text-white mb-2">⚡ Antecipação de instalações</h3>
                        <p className="mb-2">
                          Todos os dias, de <b>segunda a sábado</b>, às <b>19h</b>, o sistema verifica se ainda existem horários disponíveis na agenda de instalações do <b>dia seguinte</b>.
                        </p>
                        <p className="mb-1"><b>Limites de agenda:</b></p>
                        <ul className="list-disc pl-5 space-y-1 mb-2">
                          <li><b>Segunda a sexta:</b> até <b>31 instalações</b> agendadas.</li>
                          <li><b>Sábado:</b> até <b>25 instalações</b> agendadas.</li>
                          <li><b>Domingo:</b> não realizamos instalações, portanto não há antecipação para domingo.</li>
                        </ul>
                        <p className="mb-2">
                          Se o limite do dia seguinte já estiver completo, nenhuma ação é tomada. Se ainda houver vagas, o sistema procura clientes com instalação marcada para datas <b>depois do dia seguinte</b> (D+2, D+3, etc.) e envia uma mensagem no WhatsApp oferecendo a possibilidade de antecipar para o dia seguinte, usando o template <code className="text-k2-cyan">agenda_antecipacao</code>:
                        </p>
                        <blockquote className="border-l-2 border-k2-cyan/40 pl-3 italic text-white/70 mb-3">
                          "Olá {`{{nome}}`}, vimos que sua instalação na K2 Network está agendada para {`{{data_atual}}`}, mas surgiu uma oportunidade de anteciparmos para {`{{data_nova}}`}. Você gostaria de antecipar sua instalação?"
                        </blockquote>
                        <p className="mb-1"><b>Respostas do cliente:</b></p>
                        <ul className="list-disc pl-5 space-y-2">
                          <li>
                            <b>"Quero antecipar"</b> — um atendimento humano do <b>Comercial</b> é acionado para falar com o cliente; o Comercial ajusta a <b>data e o período da instalação no IXC</b>; após a sincronização com o IXC, o agendamento passa a constar no dia antecipado.
                          </li>
                          <li>
                            <b>"Não, manter agendamento"</b> — o bot agradece a interação, confirma com o cliente a <b>data e o período atuais</b>, e esse cliente deixa de ser convidado novamente para antecipar (também pode ser removido da rotina de lembretes de véspera).
                          </li>
                        </ul>
                        <p className="mt-2 text-xs text-white/60">
                          Objetivo: aproveitar ao máximo os horários livres do dia seguinte e melhorar a experiência do cliente, oferecendo instalações mais rápidas sempre que possível.
                        </p>
                      </section>

                      <section>
                        <h3 className="font-semibold text-white mb-2">📱 Responsividade (PWA)</h3>
                        <ul className="list-disc pl-5 space-y-1">
                          <li>Desktop/tablet: tabela completa.</li>
                          <li>Mobile: cards otimizados, nome pulsante para reagendamentos e calendário em 1 mês.</li>
                        </ul>
                      </section>

                      <section>
                        <h3 className="font-semibold text-white mb-2">🆕 Últimas atualizações</h3>
                        <ul className="list-disc pl-5 space-y-1">
                          <li>No modal do cliente, o campo <b>Cidade</b> foi substituído por <b>Endereço completo</b> (rua, número, bairro e cidade).</li>
                          <li>O card <b>[DEV] Monitor de Caixa</b> foi removido do modal do cliente.</li>
                          <li><b>Conversa no WhatsApp</b>: perfis <b>NOC</b> e <b>Supervisor</b> agora visualizam o histórico completo da conversa (mensagens do bot e do cliente), antes restrito a admin.</li>
                        </ul>
                      </section>

                      <section>
                        <h3 className="font-semibold text-white mb-2">🎯 Filtros e busca</h3>
                        <ul className="list-disc pl-5 space-y-1">
                          <li>Presets: Hoje, Amanhã, 7/15/30 dias.</li>
                          <li>Intervalo personalizado: <b>De / Até</b> via calendário.</li>
                          <li>Busca por nome, telefone ou cidade.</li>
                        </ul>
                      </section>
                    </div>
                  </DialogContent>
                </Dialog>

                <button
                  onClick={() => syncFromIxc()}
                  disabled={isSending}
                  title="Sincronização automática a cada 5 minutos. Clique para atualizar agora."
                  className="inline-flex items-center gap-2 rounded-lg border border-k2-cyan/30 bg-k2-cyan/10 px-3 py-1.5 text-xs font-medium text-k2-cyan hover:bg-k2-cyan/20 transition-colors disabled:opacity-50"
                >
                  {isSending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  {isSending ? (
                    <span className="hidden sm:inline">Sincronizando…</span>
                  ) : lastSyncAt ? (
                    <>
                      <span className="hidden sm:inline">Sincronizado {lastSyncAt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
                      <span className="sm:hidden">{lastSyncAt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
                    </>
                  ) : (
                    <>
                      <span className="hidden sm:inline">Sincronização automática</span>
                      <span className="sm:hidden">Sync</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex rounded-xl border border-white/10 bg-white/[0.03] p-1">
                {PRESETS.map((p) => {
                  const active = preset === p.id && !dateRange?.from;
                  return (
                    <button
                      key={p.id}
                      onClick={() => {
                        setPreset(p.id);
                        setDateRange(undefined);
                      }}
                      className={`px-3 py-1.5 text-xs rounded-lg transition-colors ${
                        active ? "bg-cyan-500/20 text-cyan-300" : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>

              <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className={cn(
                      "inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs transition-colors",
                      dateRange?.from
                        ? "border-cyan-500/40 bg-cyan-500/15 text-cyan-300"
                        : "border-white/10 bg-white/[0.03] text-slate-300 hover:text-slate-100",
                    )}
                  >
                    <CalendarIcon className="h-3.5 w-3.5" />
                    {dateRange?.from
                      ? `De: ${dateRange.from.toLocaleDateString("pt-BR")} até: ${(dateRange.to ?? dateRange.from).toLocaleDateString("pt-BR")}`
                      : "De: / Até:"}
                    {dateRange?.from && (
                      <X
                        className="h-3 w-3 opacity-70 hover:opacity-100"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDateRange(undefined);
                        }}
                      />
                    )}
                  </button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="range"
                    selected={dateRange as { from: Date; to?: Date } | undefined}
                    onSelect={(r) => {
                      setDateRange(r ? { from: r.from, to: r.to } : undefined);
                      if (r?.from && r?.to) setCalendarOpen(false);
                    }}
                    numberOfMonths={typeof window !== "undefined" && window.innerWidth < 640 ? 1 : 2}
                    initialFocus
                    className={cn("p-3 pointer-events-auto")}
                  />
                </PopoverContent>
              </Popover>

              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar por cliente, telefone ou cidade"
                  className={filterInputClass + " pl-8 w-full"}
                />
              </div>
            </div>
          </div>

          {/* BLOCO 2 — KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-4 [&>div]:!px-3 [&>div]:!py-3 sm:[&>div]:!px-6 sm:[&>div]:!py-5">
            <div className={glassCardClass + " animate-fade-in"}>
              <div className="flex items-center justify-between mb-2 sm:mb-3 gap-2">
                <span className={cardLabelClass + " text-[10px] sm:text-xs leading-tight"}>
                  <span className="sm:hidden">Agendadas</span>
                  <span className="hidden sm:inline">Instalações agendadas</span>
                </span>
                <div className="hidden sm:flex h-9 w-9 items-center justify-center rounded-xl bg-k2-cyan/15 shrink-0">
                  <CalendarRange className="h-4 w-4 text-k2-cyan" />
                </div>
              </div>
              {isLoading ? (
                <div className="skeleton-shimmer h-8 w-16 rounded-md" />
              ) : (
                <div className="text-2xl sm:text-3xl font-semibold text-k2-cyan leading-tight">{total}</div>
              )}
              <p className={cardDescClass + " hidden sm:block"}>próximos {presetLabel.toLowerCase()}</p>
            </div>

            <div className={glassCardClass + " animate-fade-in"}>
              <div className="flex items-center justify-between mb-2 sm:mb-3 gap-2">
                <span className={cardLabelClass + " text-[10px] sm:text-xs leading-tight"}>
                  <span className="sm:hidden">Confirmadas</span>
                  <span className="hidden sm:inline">Instalações confirmadas</span>
                </span>
                <div className="hidden sm:flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/10 shrink-0">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                </div>
              </div>
              {isLoading ? (
                <div className="skeleton-shimmer h-8 w-16 rounded-md" />
              ) : (
                <div className="text-2xl sm:text-3xl font-semibold text-emerald-400 leading-tight">{confirmadas}</div>
              )}
              <p className={cardDescClass + " hidden sm:block"}>clientes que confirmaram via WhatsApp</p>
            </div>

            <div className={glassCardClass + " animate-fade-in"}>
              <div className="flex items-center justify-between mb-2 sm:mb-3 gap-2">
                <span className={cardLabelClass + " text-[10px] sm:text-xs leading-tight"}>
                  <span className="sm:hidden">Risco</span>
                  <span className="hidden sm:inline">Risco de furo</span>
                </span>
                <div className="hidden sm:flex h-9 w-9 items-center justify-center rounded-xl bg-k2-orange/15 shrink-0">
                  <AlertCircle className="h-4 w-4 text-k2-orange" />
                </div>
              </div>
              {isLoading ? (
                <div className="skeleton-shimmer h-8 w-16 rounded-md" />
              ) : (
                <div className="text-2xl sm:text-3xl font-semibold text-k2-orange leading-tight">{risco}</div>
              )}
              <p className={cardDescClass + " hidden sm:block"}>clientes sem resposta ou que pediram reagendamento</p>
            </div>

            <button
              type="button"
              onClick={() => setStatusFilter("rescheduled_done")}
              className={glassCardClass + " animate-fade-in text-left hover:bg-white/[0.06] transition"}
            >
              <div className="flex items-center justify-between mb-2 sm:mb-3 gap-2">
                <span className={cardLabelClass + " text-[10px] sm:text-xs leading-tight"}>
                  <span className="sm:hidden">Reagendado</span>
                  <span className="hidden sm:inline">Solicitou reagendamento</span>
                </span>
                <div className="hidden sm:flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/15 shrink-0">
                  <CalendarRange className="h-4 w-4 text-violet-300" />
                </div>
              </div>
              {isLoading ? (
                <div className="skeleton-shimmer h-8 w-16 rounded-md" />
              ) : (
                <div className="text-2xl sm:text-3xl font-semibold text-violet-300 leading-tight">{solicitouReagendamento}</div>
              )}
              <p className={cardDescClass + " hidden sm:block"}>backoffice efetuou reagendamento para nova data</p>
            </button>
          </div>


          {/* BLOCO 2.5 — Gráfico carga por período */}
          <PeriodoChart rows={filtered} />

          {/* BLOCO 3 — Lista */}
          <div className={glassCardClass + " !px-3 !py-4 sm:!px-6 sm:!py-5 animate-fade-in"}>
            <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-k2-cyan/15">
                  <CalendarRange className="h-4 w-4 text-k2-cyan" />
                </div>
                <h2 className={sectionTitleClass}>Instalações agendadas</h2>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setStatusFilter("all")}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                    statusFilter === "all"
                      ? "bg-k2-cyan/20 border-k2-cyan/60 text-k2-cyan shadow-[0_0_0_1px_rgba(34,211,238,0.25)]"
                      : "bg-white/5 border-white/10 text-slate-300 hover:bg-white/10"
                  }`}
                >
                  Todas <span className="ml-1 opacity-80">{total}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter("confirmed")}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                    statusFilter === "confirmed"
                      ? "bg-emerald-500/20 border-emerald-400/60 text-emerald-300 shadow-[0_0_0_1px_rgba(52,211,153,0.25)]"
                      : "bg-white/5 border-white/10 text-emerald-300/80 hover:bg-emerald-500/10"
                  }`}
                >
                  Confirmadas <span className="ml-1 opacity-80">{confirmadas}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter("pending")}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                    statusFilter === "pending"
                      ? "bg-k2-orange/20 border-k2-orange/60 text-k2-orange shadow-[0_0_0_1px_rgba(251,146,60,0.25)]"
                      : "bg-white/5 border-white/10 text-k2-orange/80 hover:bg-k2-orange/10"
                  }`}
                >
                  Pendentes <span className="ml-1 opacity-80">{pendentes}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter("reschedule")}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold border transition animate-pulse ${
                    statusFilter === "reschedule"
                      ? "bg-red-500/25 border-red-500/70 text-red-500 shadow-[0_0_0_1px_rgba(239,68,68,0.35)]"
                      : "bg-red-500/10 border-red-500/40 text-red-500 hover:bg-red-500/20"
                  }`}
                >
                  Reagendamento <span className="ml-1 opacity-90">{reagendamentos}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter("rescheduled_done")}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                    statusFilter === "rescheduled_done"
                      ? "bg-violet-500/20 border-violet-400/60 text-violet-300 shadow-[0_0_0_1px_rgba(167,139,250,0.25)]"
                      : "bg-white/5 border-white/10 text-violet-300/80 hover:bg-violet-500/10"
                  }`}
                >
                  Reagendado <span className="ml-1 opacity-90">{solicitouReagendamento}</span>
                </button>


                <button
                  type="button"
                  onClick={() => setStatusFilter("execucao")}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                    statusFilter === "execucao"
                      ? "bg-fuchsia-500/20 border-fuchsia-400/60 text-fuchsia-300 shadow-[0_0_0_1px_rgba(232,121,249,0.25)]"
                      : "bg-white/5 border-white/10 text-fuchsia-300/80 hover:bg-fuchsia-500/10"
                  }`}
                >
                  Execução <span className="ml-1 opacity-80">{execucao}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter("finished")}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                    statusFilter === "finished"
                      ? "bg-teal-500/20 border-teal-400/60 text-teal-300 shadow-[0_0_0_1px_rgba(45,212,191,0.25)]"
                      : "bg-white/5 border-white/10 text-teal-300/80 hover:bg-teal-500/10"
                  }`}
                >
                  Finalizadas <span className="ml-1 opacity-80">{finalizadas}</span>
                </button>
              </div>
            </div>

            <div className="hidden md:block overflow-hidden rounded-xl border border-white/10 bg-slate-900/60">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-center text-xs uppercase tracking-wider text-slate-400 border-b border-white/10">
                      <th className="px-4 py-3 font-medium text-center">Data / Período</th>
                      <th className="px-4 py-3 font-medium text-center">Cliente</th>
                      <th className="px-4 py-3 font-medium text-center">Telefone</th>
                      <th className="px-4 py-3 font-medium text-center">NAP</th>
                      <th className="px-4 py-3 font-medium text-center">Status IXC</th>
                      <th className="px-4 py-3 font-medium text-center">Técnico</th>
                      <th className="px-4 py-3 font-medium min-w-[280px] text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {isLoading && (
                      Array.from({ length: 4 }).map((_, idx) => (
                        <tr key={idx} className="border-b border-white/5 last:border-b-0">
                          <td colSpan={7} className="px-4 py-3">
                            <div className="skeleton-shimmer h-6 w-full rounded-md" />
                          </td>
                        </tr>
                      ))
                    )}
                    {!isLoading && displayed.length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-4 py-10 text-center text-slate-500 text-sm">
                          Nenhuma instalação encontrada para o filtro selecionado.
                        </td>
                      </tr>
                    )}
                    {!isLoading && paginated.map((i) => {
                      return (
                        <tr key={i.id} className="border-b border-white/5 last:border-b-0 hover:bg-white/5 transition-colors text-center">
                          <td className="px-4 py-3 text-slate-100 whitespace-nowrap text-center">
                            {(() => {
                              const s = i.scheduled_at;
                              const data = s && s.length >= 10
                                ? s.slice(0, 10).split("-").reverse().join("/")
                                : "";
                              const periodo = (i as any).periodo as string | null;
                              const periodoLabel = periodo === "Qualquer" ? "Livre" : (periodo || "A confirmar");
                              return (
                                <div className="flex flex-col items-center">
                                  <span>{data}</span>
                                  <span className="text-xs text-slate-400">{periodoLabel}</span>
                                </div>
                              );
                            })()}
                          </td>
                          <td className="px-4 py-3 text-slate-100 text-center">
                            <button
                              type="button"
                              onClick={() => {
                                setDetailRow(i);
                                setDetailOpen(true);
                              }}
                              className={cn(
                                "hover:underline transition-colors cursor-pointer",
                                i.status_contato === "reagendar"
                                  ? "text-red-500 font-bold animate-pulse hover:text-red-400"
                                  : "hover:text-k2-cyan",
                              )}
                              title={
                                i.status_contato === "reagendar"
                                  ? "Cliente solicitou reagendamento — entrar em contato"
                                  : undefined
                              }
                            >
                              {i.client_name}
                            </button>
                            {((i as any).anticipation_status === "invited" ||
                              (i as any).anticipation_status === "wants_anticipate") && (
                              <span
                                className={cn(
                                  "ml-2 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold animate-pulse align-middle",
                                  (i as any).anticipation_status === "wants_anticipate"
                                    ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                                    : "border-cyan-500/40 bg-cyan-500/15 text-cyan-300",
                                )}
                                title={
                                  (i as any).anticipation_status === "wants_anticipate"
                                    ? `Cliente quer antecipar para ${(i as any).anticipation_target_date} — atualizar OS no IXC`
                                    : `Convidado a antecipar para ${(i as any).anticipation_target_date}`
                                }
                              >
                                {(i as any).anticipation_status === "wants_anticipate" ? "⚡ Quer antecipar" : "⏱ Antecipação?"}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-slate-300 whitespace-nowrap text-center">{i.phone}</td>
                          <td className="px-4 py-3 text-center">
                            {(() => {
                              const prefixo = (i as any).prefixo_nap_sugerida as string | null;
                              if (!prefixo) {
                                return <span className="text-slate-500 italic text-xs">—</span>;
                              }
                              const st = napStatus(prefixo);
                              const color = st?.cor ?? "cinza";
                              const colorCls: Record<string, string> = {
                                verde: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
                                amarelo: "bg-amber-500/15 text-amber-300 border-amber-500/40",
                                vermelho: "bg-red-500/15 text-red-300 border-red-500/50",
                                cinza: "bg-white/5 text-slate-300 border-white/10",
                              };
                              const pulse = color === "vermelho" || color === "amarelo" ? "animate-pulse" : "";
                              const pct = st?.pct;
                              const title = pct != null
                                ? `NAP ${prefixo} — ${pct.toFixed(1)}% de ocupação`
                                : `NAP ${prefixo}`;
                              return (
                                <button
                                  type="button"
                                  title={title}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setNapSelected(String(prefixo));
                                    setNapOpen(true);
                                  }}
                                  className={cn(
                                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition hover:brightness-110",
                                    colorCls[color],
                                    pulse,
                                  )}
                                >
                                  <span
                                    className={cn(
                                      "h-1.5 w-1.5 rounded-full",
                                      color === "verde" && "bg-emerald-400",
                                      color === "amarelo" && "bg-amber-400",
                                      color === "vermelho" && "bg-red-500",
                                      color === "cinza" && "bg-slate-400",
                                    )}
                                  />
                                  {prefixo}
                                </button>
                              );
                            })()}
                          </td>
                          <td className="px-4 py-3 text-center">
                            {(() => {
                              let code = (i.status_ixc ?? "").toUpperCase();
                              const periodoVal = (i as any).periodo as string | null;
                              const hasSchedule = !!i.scheduled_at && !!periodoVal && periodoVal !== "A confirmar";
                              if (code === "AG" && hasSchedule) code = "A";
                              const map: Record<string, { label: string; cls: string }> = {
                                AB: { label: "Aberta", cls: "bg-slate-500/15 text-slate-300 border-slate-500/30" },
                                AN: { label: "Análise", cls: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
                                EN: { label: "Encaminhada", cls: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30" },
                                AS: { label: "Assumida", cls: "bg-violet-500/15 text-violet-300 border-violet-500/30" },
                                A:  { label: "Agendada", cls: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30" },
                                DS: { label: "Deslocamento", cls: "bg-blue-500/15 text-blue-300 border-blue-500/30" },
                                EX: { label: "Execução", cls: "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30" },
                                F:  { label: "Finalizada", cls: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40" },
                                AG: { label: "Aguardando agend.", cls: "bg-orange-500/15 text-orange-300 border-orange-500/30" },
                                RAG:{ label: "Reagendar", cls: "bg-red-500/15 text-red-300 border-red-500/30" },
                                C:  { label: "Cancelada", cls: "bg-rose-500/15 text-rose-300 border-rose-500/30" },
                              };
                              const info = map[code] ?? { label: code || "—", cls: "bg-white/5 text-slate-400 border-white/10" };
                              return (
                                <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-semibold ${info.cls}`}>
                                  {info.label}
                                </span>
                              );
                            })()}
                          </td>
                          <td className="px-4 py-3 text-slate-300 text-center">
                            {i.tecnico_name ? (
                              <span className="inline-flex items-center gap-1.5 justify-center">
                                <UserCog className="h-3.5 w-3.5 text-slate-400" />
                                {i.tecnico_name}
                              </span>
                            ) : (
                              <span className="text-slate-500 italic text-xs">não associado</span>
                            )}
                          </td>
                          <td className="px-4 py-3 min-w-[280px]">
                            <ProgressCircleBar currentStage={mapStatusToStage(i)} anticipationStatus={(i as any).anticipation_status} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Cards — mobile */}
            <div className="md:hidden space-y-2">
              {isLoading && Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="skeleton-shimmer h-24 w-full rounded-xl border border-white/10 bg-slate-900/60" />
              ))}
              {!isLoading && displayed.length === 0 && (
                <div className="rounded-xl border border-white/10 bg-slate-900/60 px-4 py-8 text-center text-slate-500 text-sm">
                  Nenhuma instalação encontrada para o filtro selecionado.
                </div>
              )}
              {!isLoading && paginated.map((i) => {
                const s = i.scheduled_at;
                const data = s && s.length >= 10 ? s.slice(0, 10).split("-").reverse().join("/") : "";
                const periodo = (i as any).periodo as string | null;
                let code = (i.status_ixc ?? "").toUpperCase();
                const hasSchedule = !!i.scheduled_at && !!periodo && periodo !== "A confirmar";
                if (code === "AG" && hasSchedule) code = "A";
                const ixcMap: Record<string, { label: string; cls: string }> = {
                  AB: { label: "Aberta", cls: "bg-slate-500/15 text-slate-300 border-slate-500/30" },
                  AN: { label: "Análise", cls: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
                  EN: { label: "Encaminhada", cls: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30" },
                  AS: { label: "Assumida", cls: "bg-violet-500/15 text-violet-300 border-violet-500/30" },
                  A:  { label: "Agendada", cls: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30" },
                  DS: { label: "Deslocamento", cls: "bg-blue-500/15 text-blue-300 border-blue-500/30" },
                  EX: { label: "Execução", cls: "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30" },
                  F:  { label: "Finalizada", cls: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40" },
                  AG: { label: "Aguardando", cls: "bg-orange-500/15 text-orange-300 border-orange-500/30" },
                  RAG:{ label: "Reagendar", cls: "bg-red-500/15 text-red-300 border-red-500/30" },
                  C:  { label: "Cancelada", cls: "bg-rose-500/15 text-rose-300 border-rose-500/30" },
                };
                const info = ixcMap[code] ?? { label: code || "—", cls: "bg-white/5 text-slate-400 border-white/10" };
                const isResched = i.status_contato === "reagendar";
                return (
                  <button
                    key={i.id}
                    type="button"
                    onClick={() => { setDetailRow(i); setDetailOpen(true); }}
                    className={cn(
                      "w-full text-left rounded-xl border bg-slate-900/60 p-3 transition-colors active:scale-[0.99]",
                      isResched ? "border-red-500/50 animate-pulse" : "border-white/10 hover:bg-white/[0.04]",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="min-w-0 flex-1">
                        <div className={cn("font-semibold truncate", isResched ? "text-red-400" : "text-slate-100")}>
                          {i.client_name}
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">{i.phone}</div>
                      </div>
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-semibold whitespace-nowrap ${info.cls}`}>
                        {info.label}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 text-slate-300 min-w-0">
                        <CalendarIcon className="h-3 w-3 text-slate-500 shrink-0" />
                        <span>{data}</span>
                        <span className="text-slate-500">·</span>
                        <span className="text-slate-400 truncate">{periodo === "Qualquer" ? "Livre" : (periodo || "A confirmar")}</span>
                      </div>
                      {i.tecnico_name && (
                        <div className="flex items-center gap-1 text-slate-400 truncate max-w-[45%]">
                          <UserCog className="h-3 w-3 shrink-0" />
                          <span className="truncate">{i.tecnico_name}</span>
                        </div>
                      )}
                    </div>
                    {(i as any).prefixo_nap_sugerida && (() => {
                      const prefixo = String((i as any).prefixo_nap_sugerida);
                      const st = napStatus(prefixo);
                      const color = st?.cor ?? "cinza";
                      const colorCls: Record<string, string> = {
                        verde: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
                        amarelo: "bg-amber-500/15 text-amber-300 border-amber-500/40",
                        vermelho: "bg-red-500/15 text-red-300 border-red-500/50",
                        cinza: "bg-white/5 text-slate-300 border-white/10",
                      };
                      const pulse = color === "vermelho" || color === "amarelo" ? "animate-pulse" : "";
                      return (
                        <div className="mt-2 flex items-center gap-2 text-xs">
                          <span className="text-slate-500">NAP:</span>
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={(e) => {
                              e.stopPropagation();
                              setNapSelected(prefixo);
                              setNapOpen(true);
                            }}
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                              colorCls[color],
                              pulse,
                            )}
                          >
                            <span
                              className={cn(
                                "h-1.5 w-1.5 rounded-full",
                                color === "verde" && "bg-emerald-400",
                                color === "amarelo" && "bg-amber-400",
                                color === "vermelho" && "bg-red-500",
                                color === "cinza" && "bg-slate-400",
                              )}
                            />
                            {prefixo}
                            {st?.pct != null && <span className="opacity-80">· {st.pct.toFixed(0)}%</span>}
                          </span>
                        </div>
                      );
                    })()}
                    <div className="mt-3 pt-3 border-t border-white/5 overflow-x-auto">
                      <ProgressCircleBar currentStage={mapStatusToStage(i)} anticipationStatus={(i as any).anticipation_status} />
                    </div>
                  </button>
                );
              })}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between gap-3 mt-4 pt-3 border-t border-white/5 flex-wrap">
                <span className="text-xs text-slate-400">
                  Mostrando {(currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, displayed.length)} de {displayed.length}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                    className="px-2.5 py-1 text-xs rounded-lg border border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Anterior
                  </button>
                  {Array.from({ length: totalPages }).map((_, idx) => {
                    const n = idx + 1;
                    if (totalPages > 7 && Math.abs(n - currentPage) > 2 && n !== 1 && n !== totalPages) {
                      if (n === 2 || n === totalPages - 1) return <span key={n} className="text-slate-500 text-xs px-1">…</span>;
                      return null;
                    }
                    return (
                      <button
                        key={n}
                        onClick={() => setPage(n)}
                        className={`min-w-[28px] px-2 py-1 text-xs rounded-lg border transition ${
                          n === currentPage
                            ? "bg-cyan-500/20 border-cyan-500/60 text-cyan-300"
                            : "border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10"
                        }`}
                      >
                        {n}
                      </button>
                    );
                  })}
                  <button
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={currentPage === totalPages}
                    className="px-2.5 py-1 text-xs rounded-lg border border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Próxima
                  </button>
                </div>
              </div>
            )}
          </div>

          <InstaladoresRanking />
        </div>
      </main>

      <InstalacaoDetalheModal
        open={detailOpen}
        onOpenChange={setDetailOpen}
        row={detailRow}
      />

      <NapDetailSheet
        napNumero={napSelected}
        open={napOpen}
        onOpenChange={(o) => {
          setNapOpen(o);
          if (!o) setNapSelected(null);
        }}
      />
    </div>
  );
}
