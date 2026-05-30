import { useState } from "react";
import { format, startOfMonth, endOfMonth } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Target, TrendingUp, AlertCircle, Trophy, ShoppingCart, CheckCircle, Wrench, Share2, RefreshCw, ChevronDown } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import { useAuth } from "@/contexts/AuthContext";
import { useComercialDashboard, type IxcContrato } from "@/hooks/useComercialDashboard";
import { useComercialDashboardFast } from "@/hooks/useComercialDashboardFast";
import { useUpsertSalesGoal } from "@/hooks/useSalesGoals";
import { MetricSkeleton } from "@/components/Skeletons";
import VendasPeriodoDetalhesModal from "@/components/ComercialDashboard/VendasPeriodoDetalhesModal";
import AtendimentosInstalacaoModal from "@/components/ComercialDashboard/AtendimentosInstalacaoModal";
import InstalacoesPeriodoModal from "@/components/ComercialDashboard/InstalacoesPeriodoModal";
import AgendamentosAguardandoModal from "@/components/ComercialDashboard/AgendamentosAguardandoModal";
import VendasPeriodoModal from "@/components/ComercialDashboard/VendasPeriodoModal";
import VendedorPapModal from "@/components/ComercialDashboard/VendedorPapModal";
import ModalHint from "@/components/ModalHint";
import ModalCloseButton from "@/components/ModalCloseButton";
import { shareKpiPdfWhatsApp } from "@/lib/sharePdf";
import CelebrationMarquee from "@/components/ComercialDashboard/CelebrationMarquee";
import { toast } from "sonner";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell, LabelList } from "recharts";
import { cardClass, inputDateClass, progressTrackClass, progressFillClass, modalPanelClass, primaryButtonClass, secondaryButtonClass, emptyStateClass, tooltipStyle } from "@/lib/theme";

const DashboardComercial = () => {
  const { user } = useAuth();
  const role = user?.role ?? null;
  const currentUserId = user?.ixcFuncionarioId ?? null;

  const [sidebarOpen, setSidebarOpen] = useState(false);

  const today = new Date();
  const [startDate, setStartDate] = useState(format(startOfMonth(today), "yyyy-MM-dd"));
  const [endDate, setEndDate] = useState(format(endOfMonth(today), "yyyy-MM-dd"));

  const [rankingStartDate, setRankingStartDate] = useState(format(startOfMonth(today), "yyyy-MM-dd"));
  const [rankingEndDate, setRankingEndDate] = useState(format(today, "yyyy-MM-dd"));

  const legacyResult = useComercialDashboard({
    startDate,
    endDate,
    rankingStartDate,
    rankingEndDate,
    currentUserId,
    role,
  });
  const fastResult = useComercialDashboardFast(
    {
      startDate,
      endDate,
      rankingStartDate,
      rankingEndDate,
      currentUserId,
      role,
    },
    legacyResult.data as Record<string, unknown> | undefined,
  );
  // Modo rápido sempre ativo: cards/rankings via edge function (cache 2 min);
  // listas detalhadas dos modais continuam vindo do hook legado.
  const data = (fastResult.data ?? legacyResult.data) as typeof legacyResult.data;
  const loading = fastResult.loading && !legacyResult.data;
  const error = !data ? (fastResult.error ?? legacyResult.error) : legacyResult.error;

  const normalizarStatusInstalacao = (value: unknown) => String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  const instaladasAguardandoListaUi = data?.instaladasAguardandoLista ?? [];
  const instaladasExecutadasUi = instaladasAguardandoListaUi.filter((item) => {
    const rec = item as Record<string, unknown>;
    const status = normalizarStatusInstalacao(rec.novo_status ?? rec.status ?? rec.assunto);
    return status.includes("instalada") || status.includes("executada") || status.includes("finalizada") || status === "s" || status === "f";
  }).length;
  const aguardandoPendenteUi = instaladasAguardandoListaUi.filter((item) => {
    const rec = item as Record<string, unknown>;
    const statusOriginal = [rec.os_status_original, rec.os_status_os_original, rec.os_status_cod_original, rec.os_situacao_original, rec.os_novo_status_original].map(normalizarStatusInstalacao).join(" ");
    const statusExibicao = normalizarStatusInstalacao(rec.novo_status ?? rec.status ?? rec.assunto);
    const finalizada = /\b(f|s|osf|osfi)\b/.test(statusOriginal) || statusOriginal.includes("finaliz") || statusOriginal.includes("solucionad") || statusOriginal.includes("encerrad");
    return statusExibicao.includes("aguardando") && !finalizada;
  }).length;
  const instaladasAguardandoCountUi = instaladasAguardandoListaUi.length > 0
    ? instaladasExecutadasUi + aguardandoPendenteUi
    : data?.instaladasAguardandoCount ?? 0;
  const instalacoesPeriodoUi = data?.instalacoesNoPeriodoCount ?? 0;
  const agendamentosDoDiaUi = Number((data as any)?.agendamentosDoDiaCount ?? (data as any)?.agendamentosDiaCount ?? (data as any)?.ordensAgendamentoHojeCount ?? 0);
  const metaMesUi = data?.metaMes ?? 0;
  const percentualMetaUi = metaMesUi > 0
    ? (instalacoesPeriodoUi / metaMesUi) * 100
    : 0;
  const percentualMetaBarUi = Math.min(100, Math.max(0, percentualMetaUi));
  const percentualInstAgUi = metaMesUi > 0
    ? (instaladasAguardandoCountUi / metaMesUi) * 100
    : 0;
  const percentualInstAgBarUi = Math.min(100, Math.max(0, percentualInstAgUi));

  const upsertGoal = useUpsertSalesGoal();

  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [goalInputValue, setGoalInputValue] = useState("");
  const [showVendasDia, setShowVendasDia] = useState(false);
  const [isVendasModalOpen, setIsVendasModalOpen] = useState(false);
  const [isAtendimentosModalOpen, setIsAtendimentosModalOpen] = useState(false);
  const [atendimentosModalSource, setAtendimentosModalSource] = useState<"instaladasAguardando" | "vendasPeriodoNovo">("instaladasAguardando");
  const [showInstAgCharts, setShowInstAgCharts] = useState(false);
  const [isAgendamentosAguardandoModalOpen, setIsAgendamentosAguardandoModalOpen] = useState(false);
  const [showInstAgCondominiosFull, setShowInstAgCondominiosFull] = useState(false);
  const [showInstalacoesPeriodoCharts, setShowInstalacoesPeriodoCharts] = useState(false);
  const [showVendasPeriodoCharts, setShowVendasPeriodoCharts] = useState(false);
  const [papModalSeller, setPapModalSeller] = useState<{ id: string; name: string } | null>(null);

  const queryClient = useQueryClient();
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      // Invalida apenas os dados dos cards/rankings (edge function rápida) + metas.
      // As listas detalhadas dos modais e o gráfico diário continuam usando o cache
      // do hook legado e só recarregam ao abrir o modal/gerar PDF, evitando
      // baixar 5000 contratos do IXC a cada clique em "Atualizar".
      await queryClient.invalidateQueries({
        predicate: (q) => {
          const k = q.queryKey?.[0];
          return k === "comercial-dashboard-fast" || k === "comercial-dashboard-instaladas-aguardando" || k === "sales_goals";
        },
      });
      toast.success("Cards e rankings atualizados.");
    } catch {
      toast.error("Erro ao atualizar dados.");
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleSaveGoal = async () => {
    const value = Number(goalInputValue);
    if (Number.isNaN(value) || value < 0) {
      toast.error("Valor inválido.");
      return;
    }
    try {
      const [year, month] = endDate.split("-").map(Number);
      const savedGoal = await upsertGoal.mutateAsync({
        year,
        month,
        seller_id: null,
        goal_value: value,
      });
      queryClient.setQueryData(["sales_goals", year, month], (current: any[] | undefined) => {
        const list = current ?? [];
        const withoutGlobal = list.filter((goal) => goal.seller_id !== null);
        return [{ ...savedGoal, goal_value: value, seller_id: null, year, month }, ...withoutGlobal];
      });
      // Garante refetch imediato dos cards que usam metaMes
      await queryClient.invalidateQueries({
        predicate: (q) => {
          const k = q.queryKey?.[0];
          return k === "sales_goals" || k === "comercial-dashboard-fast" || k === "comercial-dashboard-instaladas-aguardando";
        },
      });
      await queryClient.refetchQueries({ queryKey: ["sales_goals", year, month] });
      toast.success("Meta atualizada com sucesso!");
      setGoalModalOpen(false);
    } catch {
      toast.error("Erro ao salvar meta.");
    }
  };

  const firstName = user?.name?.split(" ")[0] || "Usuário";

  const roleLabel = role === "admin"
    ? "Supervisor"
    : role === "financeiro" || role === "rh"
      ? "Backoffice"
      : role === "comercial"
        ? "Vendedor"
        : role ?? "";

  return (
    <div className="min-h-screen bg-[#050916] text-slate-50">
      <DashboardHeader onMenuToggle={() => setSidebarOpen(!sidebarOpen)} />
      <DashboardSidebar
        mobileOpen={sidebarOpen}
        onMobileClose={() => setSidebarOpen(false)}
        onNavigate={(url) => window.open(url, "_blank", "noopener,noreferrer")}
      />

      <main className="md:ml-16 pt-14 min-h-screen">
        <CelebrationMarquee
          instalacoes={instalacoesPeriodoUi}
          threshold={700}
          periodo={`${startDate.split("-").reverse().join("/")} a ${endDate.split("-").reverse().join("/")}`}
        />
        <div className="max-w-6xl mx-auto px-4 pb-12 pt-6 space-y-6">


          {/* Header */}
          <header className="mb-2 animate-fade-in">
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div>
                <h1 className="text-[22px] font-semibold tracking-tight text-slate-50">
                  Painel Comercial
                </h1>
                <p className="text-sm text-slate-400 mt-1">
                  Visão geral de metas e vendas — Olá, {firstName}!
                  {roleLabel && (
                    <span className="ml-2 inline-flex items-center rounded-full bg-cyan-500/10 border border-cyan-500/30 px-2 py-0.5 text-[11px] font-medium text-cyan-300">
                      {roleLabel}
                    </span>
                  )}
                </p>
              </div>

              {/* Quick links */}
              <div className="flex gap-2">
                <button
                  onClick={handleRefresh}
                  disabled={isRefreshing || loading}
                  className="flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/40 px-3 py-1.5 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 transition-all duration-200 disabled:opacity-60 disabled:cursor-not-allowed"
                  title="Atualizar dados do painel"
                >
                  <RefreshCw className={`h-3 w-3 ${isRefreshing || loading ? "animate-spin" : ""}`} />
                  Atualizar
                </button>
              </div>
            </div>
          </header>

          {/* Error banner */}
          {error && (
            <div className="flex items-center gap-3 rounded-xl bg-red-500/10 border border-red-500/20 p-4 animate-fade-in">
              <AlertCircle className="h-5 w-5 text-red-400 flex-shrink-0" />
              <div>
                <p className="text-sm font-medium text-red-300">Erro ao carregar dados</p>
                <p className="text-xs text-red-400/80 mt-1">Verifique sua conexão ou tente novamente.</p>
              </div>
            </div>
          )}

          {/* Section 1: Key Performance Metrics */}
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-slate-200">Key Performance Metrics</h2>
              <button
                onClick={async () => {
                  if (loading || !data) {
                    toast.error("Aguarde os dados carregarem.");
                    return;
                  }
                  try {
                    // endDate do PDF: usa a data atual (hoje)
                    const pdfEndDate = format(new Date(), "yyyy-MM-dd");
                    const periodoLegivel = (() => {
                      const fmt = (iso: string) => {
                        const [y, m, d] = iso.substring(0, 10).split("-");
                        return `${d}/${m}/${y}`;
                      };
                      return `De ${fmt(startDate)} a ${fmt(pdfEndDate)}`;
                    })();
                    const metaValor = data.metaMes ?? 0;
                    const instaladasAguardando = instaladasAguardandoCountUi;
                    const instalacoesPeriodo = data.instalacoesNoPeriodoCount ?? 0;
                    const pct = percentualMetaUi;
                    const pctTxt = pct.toFixed(1).replace(".", ",");
                    await shareKpiPdfWhatsApp({
                      title: "Painel Comercial – KPIs",
                      subtitle: `Resultados consolidados • ${firstName}`,
                      periodo: `${startDate} a ${pdfEndDate}`,
                      meta: {
                        metaValor,
                        realizado: instalacoesPeriodo,
                        percentual: pct,
                        unidade: "instalações",
                        label: "Progresso da meta (Instalações no período)",
                      },
                      extraProgress: [
                        {
                          label: "Instaladas + Aguardando no período",
                          realizado: instaladasAguardando,
                          metaValor,
                          percentual: percentualInstAgUi,
                          unidade: "instalações",
                        },
                      ],
                      rows: [
                        { label: "Meta de instalações", value: String(metaValor) },
                        {
                          label: "Instaladas + Aguardando no período",
                          value: `${instaladasAguardando} instalações`,
                        },
                        {
                          label: "Instalações no período",
                          value: `${instalacoesPeriodo} instalações`,
                        },
                        { label: "Vendas do dia", value: `${data.vendasDoDiaCount ?? 0} contratos` },
                        {
                          label: "Instalações do dia",
                          value: `${data.instalacoesDoDiaCount ?? 0} instalações`,
                        },
                        {
                          label: "Vendas no período",
                          value: `${data.vendasPeriodoNovoCount ?? 0} contratos`,
                        },
                      ],
                      highlightCards: [
                        {
                          label: `Total (${instaladasAguardando} vendas)`,
                          value: `R$ ${(data?.instaladasAguardandoTotalValor ?? 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
                          color: [16, 185, 129],
                        },
                        {
                          label: "Ticket Médio",
                          value: `R$ ${(data?.instaladasAguardandoTicketMedio ?? 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
                          color: [6, 182, 212],
                        },
                      ],
                      charts: (() => {
                        const instalacoesLista = (data?.vendasEfetivadas ?? []) as IxcContrato[];
                        const _nowI = new Date();
                        const _yI = _nowI.getFullYear();
                        const _mI = _nowI.getMonth();
                        const _padI = (n: number) => String(n).padStart(2, "0");
                        const hojeStrI = `${_yI}-${_padI(_mI + 1)}-${_padI(_nowI.getDate())}`;
                        const metaMesI = data?.metaMes ?? 0;

                        // === Gráfico diário de instalações no período (com projeção + gap) ===
                        const mapaDia = new Map<string, number>();
                        const sDate = new Date(`${startDate}T00:00:00`);
                        const eDate = new Date(`${endDate}T00:00:00`);
                        for (let dt = new Date(sDate); dt <= eDate; dt.setDate(dt.getDate() + 1)) {
                          const iso = dt.toISOString().substring(0, 10);
                          mapaDia.set(iso, 0);
                        }
                        for (const c of instalacoesLista) {
                          const dataAtiv = String(c.data_ativacao ?? "").substring(0, 10);
                          if (!dataAtiv || dataAtiv === "0000-00-00") continue;
                          if (dataAtiv < startDate || dataAtiv > endDate) continue;
                          mapaDia.set(dataAtiv, (mapaDia.get(dataAtiv) ?? 0) + 1);
                        }
                        const diasOrdI = Array.from(mapaDia.entries()).sort(([a], [b]) => a.localeCompare(b));

                        // Média seg-sáb (apenas dias com instalação até hoje)
                        let totalRealI = 0;
                        let diasAtivosI = 0;
                        for (const [iso, qtd] of diasOrdI) {
                          if (iso > hojeStrI) continue;
                          totalRealI += qtd;
                          const dt = new Date(`${iso}T00:00:00`);
                          if (qtd > 0 && dt.getDay() !== 0) diasAtivosI++;
                        }
                        const mediaI = diasAtivosI > 0 ? totalRealI / diasAtivosI : 0;

                        // Dias úteis futuros (seg-sáb)
                        const diasFuturosUteisI: string[] = [];
                        for (const [iso] of diasOrdI) {
                          if (iso <= hojeStrI) continue;
                          const dt = new Date(`${iso}T00:00:00`);
                          if (dt.getDay() === 0) continue;
                          diasFuturosUteisI.push(iso);
                        }

                        // Projeção
                        const projPorDiaI = new Map<string, number>();
                        let totalProjI = 0;
                        if (mediaI > 0 && diasFuturosUteisI.length > 0) {
                          const projTot = Math.round(mediaI * diasFuturosUteisI.length);
                          const base = Math.floor(projTot / diasFuturosUteisI.length);
                          const resto = projTot - base * diasFuturosUteisI.length;
                          diasFuturosUteisI.forEach((iso, idx) => {
                            const v = base + (idx < resto ? 1 : 0);
                            projPorDiaI.set(iso, v);
                            totalProjI += v;
                          });
                        }

                        // Gap p/ meta
                        const gapTotalI = Math.max(0, metaMesI - (totalRealI + totalProjI));
                        const gapPorDiaI = new Map<string, number>();
                        if (gapTotalI > 0 && diasFuturosUteisI.length > 0) {
                          const base = Math.floor(gapTotalI / diasFuturosUteisI.length);
                          const resto = gapTotalI - base * diasFuturosUteisI.length;
                          diasFuturosUteisI.forEach((iso, idx) => {
                            const fromEnd = diasFuturosUteisI.length - 1 - idx;
                            const v = base + (fromEnd < resto ? 1 : 0);
                            if (v > 0) gapPorDiaI.set(iso, v);
                          });
                        }

                        const diasArr = diasOrdI.map(([iso, qtd]) => {
                          const [, mm, dd] = iso.split("-");
                          const isFuturo = iso > hojeStrI;
                          const real = isFuturo ? 0 : qtd;
                          const proj = projPorDiaI.get(iso) ?? 0;
                          const gap = gapPorDiaI.get(iso) ?? 0;
                          return {
                            label: `${dd}/${mm}`,
                            value: real + proj + gap,
                            segments: [
                              { value: real, color: [16, 185, 129] as [number, number, number] },
                              { value: proj, color: [245, 158, 11] as [number, number, number] },
                              { value: gap, color: [244, 63, 94] as [number, number, number] },
                            ],
                          };
                        });
                        const mediaDiaChart = mediaI;
                        const diasComInstChart = diasAtivosI;
                        const totalInstChart = totalRealI;

                        const chartsArr: Array<{
                          title: string;
                          data: { label: string; value: number; segments?: Array<{ value: number; color: [number, number, number] }> }[];
                          color?: [number, number, number];
                          pageBreakBefore?: boolean;
                          orientation?: "horizontal" | "vertical";
                          subtitle?: string;
                          legend?: Array<{ label: string; color: [number, number, number] }>;
                        }> = [];

                        if (diasArr.some((d) => d.value > 0)) {
                          const subI =
                            `Média ${mediaDiaChart.toFixed(1).replace(".", ",")}/dia · ${totalInstChart} em ${diasComInstChart} dia${diasComInstChart !== 1 ? "s" : ""}` +
                            (metaMesI > 0
                              ? ` · Projetado +${totalProjI}` + (gapTotalI === 0 ? ` · Atinge meta (${metaMesI})` : ` · Gap +${gapTotalI} p/ meta ${metaMesI}`)
                              : "");
                          chartsArr.push({
                            title: "Instalações no período — Volume diário",
                            subtitle: subI,
                            data: diasArr,
                            orientation: "vertical",
                            pageBreakBefore: true,
                            legend: [
                              { label: "Realizado", color: [16, 185, 129] },
                              { label: "Projeção", color: [245, 158, 11] },
                              { label: "Gap p/ meta", color: [244, 63, 94] },
                            ],
                          });
                        }

                        // === Gráfico diário de Vendas no período (mês atual completo) — realizado / projeção / gap ===
                        const vendasLista = (data?.vendasPeriodoNovoLista ?? []) as Array<Record<string, unknown>>;
                        const _now = new Date();
                        const _y = _now.getFullYear();
                        const _m = _now.getMonth();
                        const _pad = (n: number) => String(n).padStart(2, "0");
                        const vStart = `${_y}-${_pad(_m + 1)}-01`;
                        const _lastDate = new Date(_y, _m + 1, 0).getDate();
                        const vEnd = `${_y}-${_pad(_m + 1)}-${_pad(_lastDate)}`;
                        const hojeStr = `${_y}-${_pad(_m + 1)}-${_pad(_now.getDate())}`;

                        const mapaV = new Map<string, number>();
                        const vS = new Date(`${vStart}T00:00:00`);
                        const vE = new Date(`${vEnd}T00:00:00`);
                        for (let dt = new Date(vS); dt <= vE; dt.setDate(dt.getDate() + 1)) {
                          mapaV.set(dt.toISOString().substring(0, 10), 0);
                        }
                        for (const a of vendasLista) {
                          const raw = (a.data_abertura ?? a.criado_em ?? a.data_criacao ?? a.data_cadastro ?? "") as string;
                          const d = String(raw).substring(0, 10);
                          if (!d || d === "0000-00-00") continue;
                          if (d < vStart || d > vEnd) continue;
                          mapaV.set(d, (mapaV.get(d) ?? 0) + 1);
                        }
                        const diasV = Array.from(mapaV.entries()).sort(([a], [b]) => a.localeCompare(b));
                        let totalRealV = 0;
                        let diasAtivosV = 0;
                        for (const [iso, qtd] of diasV) {
                          if (iso > hojeStr) continue;
                          totalRealV += qtd;
                          const dt = new Date(`${iso}T00:00:00`);
                          if (qtd > 0 && dt.getDay() !== 0) diasAtivosV++;
                        }
                        const mediaV = diasAtivosV > 0 ? totalRealV / diasAtivosV : 0;
                        const diasFuturosUteisV: string[] = [];
                        for (const [iso] of diasV) {
                          if (iso <= hojeStr) continue;
                          const dt = new Date(`${iso}T00:00:00`);
                          if (dt.getDay() === 0) continue;
                          diasFuturosUteisV.push(iso);
                        }
                        const projPorDiaV = new Map<string, number>();
                        let totalProjV = 0;
                        if (mediaV > 0 && diasFuturosUteisV.length > 0) {
                          const projTot = Math.round(mediaV * diasFuturosUteisV.length);
                          const base = Math.floor(projTot / diasFuturosUteisV.length);
                          const resto = projTot - base * diasFuturosUteisV.length;
                          diasFuturosUteisV.forEach((iso, idx) => {
                            const v = base + (idx < resto ? 1 : 0);
                            projPorDiaV.set(iso, v);
                            totalProjV += v;
                          });
                        }
                        const metaMes = data?.metaMes ?? 0;
                        const jaContratado = instaladasAguardandoCountUi;
                        const vendasRestantesMeta = Math.max(0, metaMes - jaContratado);
                        const gapTotalV = Math.max(0, vendasRestantesMeta - totalProjV);
                        const gapPorDiaV = new Map<string, number>();
                        if (gapTotalV > 0 && diasFuturosUteisV.length > 0) {
                          const base = Math.floor(gapTotalV / diasFuturosUteisV.length);
                          const resto = gapTotalV - base * diasFuturosUteisV.length;
                          diasFuturosUteisV.forEach((iso, idx) => {
                            const fromEnd = diasFuturosUteisV.length - 1 - idx;
                            const v = base + (fromEnd < resto ? 1 : 0);
                            if (v > 0) gapPorDiaV.set(iso, v);
                          });
                        }

                        const dataV = diasV.map(([iso, qtd]) => {
                          const [, mm, dd] = iso.split("-");
                          const isFuturo = iso > hojeStr;
                          const real = isFuturo ? 0 : qtd;
                          const proj = projPorDiaV.get(iso) ?? 0;
                          const gap = gapPorDiaV.get(iso) ?? 0;
                          return {
                            label: `${dd}/${mm}`,
                            value: real + proj + gap,
                            segments: [
                              { value: real, color: [16, 185, 129] as [number, number, number] },
                              { value: proj, color: [245, 158, 11] as [number, number, number] },
                              { value: gap, color: [244, 63, 94] as [number, number, number] },
                            ],
                          };
                        });

                        if (dataV.some((d) => d.value > 0)) {
                          const subtitle =
                            `Realizado ${totalRealV} · Projetado +${totalProjV} · ` +
                            (gapTotalV === 0
                              ? `Atinge meta (${jaContratado}/${metaMes} já contratado)`
                              : `Gap +${gapTotalV} (Inst+Aguard ${jaContratado}/${metaMes})`);
                          chartsArr.push({
                            title: "Vendas no período — Volume diário",
                            subtitle,
                            data: dataV,
                            orientation: "vertical",
                            // Sem pageBreakBefore: cabe na mesma página do gráfico de Instalações
                            legend: [
                              { label: "Realizado", color: [16, 185, 129] },
                              { label: "Projeção", color: [245, 158, 11] },
                              { label: "Gap p/ meta", color: [244, 63, 94] },
                            ],
                          });
                        }

                        return chartsArr.length > 0 ? chartsArr : undefined;
                      })(),
                      shareNote: `Período: ${periodoLegivel}`,
                    });
                  } catch {
                    toast.error("Erro ao gerar PDF.");
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/40 px-3 py-1.5 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 transition-all duration-200"
                title="Compartilhar KPIs em PDF via WhatsApp"
              >
                <Share2 className="h-3 w-3" />
                Compartilhar PDF no WhatsApp
              </button>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {loading ? (
                <><MetricSkeleton /><MetricSkeleton /></>
              ) : (
                <>
                  {/* Meta do mês */}
                  <button
                    onClick={() => {
                      if (!data?.canEditGoal) {
                        toast.error("Apenas administradores podem editar metas.");
                        return;
                      }
                      setGoalInputValue(String(data?.metaMes ?? ""));
                      setGoalModalOpen(true);
                    }}
                    className={cardClass + " group text-left cursor-pointer animate-fade-in bg-gradient-to-br from-amber-500/5 to-slate-900/60 border-amber-400/20"}
                    style={{ animationDelay: "0s" }}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs font-medium uppercase tracking-[0.14em] text-slate-400">
                        Meta do mês
                      </span>
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/10">
                        <Target className="h-4 w-4 text-amber-400" />
                      </div>
                    </div>
                    <p className="text-3xl font-semibold leading-tight">{data?.metaMes ?? 0}</p>
                    <p className="text-xs text-slate-400 mt-1">
                      {data?.canEditGoal ? "Clique para ajustar" : "Meta global do time"}
                    </p>
                    {data?.canEditGoal && <ModalHint label="ajustar meta" />}
                  </button>

                  {/* % da meta atingida */}
                  <div
                    className={cardClass + " animate-fade-in bg-gradient-to-br from-emerald-500/5 to-slate-900/60 border-emerald-400/20"}
                    style={{ animationDelay: "0.1s" }}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs font-medium uppercase tracking-[0.14em] text-slate-400">
                        % da Meta Atingida
                      </span>
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/10">
                        <TrendingUp className="h-4 w-4 text-emerald-400" />
                      </div>
                    </div>
                    <div className="flex items-baseline gap-2 mb-2">
                      <p className="text-3xl font-semibold leading-tight">
                        {percentualMetaUi ? `${percentualMetaUi.toFixed(1)}%` : "0%"}
                      </p>
                      <span className="text-xs text-slate-400">
                        ({instalacoesPeriodoUi} de {metaMesUi} instalações no período)
                      </span>
                    </div>
                    {data?.metaMes ? (
                      <div className={progressTrackClass}>
                        <div
                          className={`${progressFillClass} from-emerald-400 to-cyan-400 text-emerald-400`}
                          style={{ width: `${percentualMetaBarUi}%` }}
                        />
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400 mt-1">
                        Defina uma meta para acompanhar o progresso.
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {loading ? (
                <><MetricSkeleton /><MetricSkeleton /></>
              ) : (
                <>
                  {/* Vendas do dia */}
                  <button
                    onClick={() => {
                      if ((data?.vendasDoDiaCount ?? 0) === 0) return;
                      setShowVendasDia(true);
                    }}
                    className={cardClass + " group text-left cursor-pointer animate-fade-in bg-gradient-to-br from-orange-500/5 to-slate-900/60 border-orange-400/20"}
                    style={{ animationDelay: "0.2s" }}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs font-medium uppercase tracking-[0.14em] text-slate-400">
                        Vendas do dia
                      </span>
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-500/10">
                        <ShoppingCart className="h-4 w-4 text-orange-400" />
                      </div>
                    </div>
                    <p className="text-3xl font-semibold leading-tight">{data?.vendasDoDiaCount ?? 0}</p>
                    <p className="text-xs text-slate-400 mt-1">Pré-contratos de hoje</p>
                    {(data?.vendasDoDiaCount ?? 0) > 0 && <ModalHint label="Clique para ver detalhes" />}
                  </button>

                  {/* Instalações do dia */}
                  <div
                    className={cardClass + " animate-fade-in bg-gradient-to-br from-teal-500/5 to-slate-900/60 border-teal-400/20"}
                    style={{ animationDelay: "0.3s" }}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs font-medium uppercase tracking-[0.14em] text-slate-400">
                        Instalações do dia
                      </span>
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-500/10">
                        <CheckCircle className="h-4 w-4 text-teal-400" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="border-r border-white/10 pr-4">
                        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-slate-400">Agendamentos</p>
                        <p className="text-3xl font-semibold leading-tight">{agendamentosDoDiaUi}</p>
                      </div>
                      <div className="pl-1 text-right">
                        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-slate-400">Instaladas</p>
                        <p className="text-3xl font-semibold leading-tight">{data?.instalacoesDoDiaCount ?? 0}</p>
                      </div>
                    </div>
                    <p className="text-xs text-slate-400 mt-1">OS agendadas e contratos ativados hoje</p>
                  </div>
                </>
              )}
            </div>
          </section>

          {/* Section 2: Período Analytics */}
          <section className="space-y-4 mt-7">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <h2 className="text-sm font-semibold text-slate-200">Período Analytics</h2>

              <div className="flex items-center gap-2 text-xs flex-wrap">
                <span className="text-slate-400">Período:</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className={inputDateClass}
                />
                <span className="text-slate-400">até</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className={inputDateClass}
                />
                <button
                  onClick={() => {
                    setStartDate(format(startOfMonth(today), "yyyy-MM-dd"));
                    setEndDate(format(endOfMonth(today), "yyyy-MM-dd"));
                  }}
                  className="rounded-full bg-cyan-500/10 border border-cyan-500/40 px-3 py-1 text-[11px] font-medium text-cyan-300 hover:bg-cyan-500/20 transition-colors"
                >
                  Mês atual
                </button>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {loading ? (
                <><MetricSkeleton /><MetricSkeleton /></>
              ) : (
                <>
                  {/* Instaladas + Aguardando no período (compacto, expande gráficos ao clicar) */}
                  <div
                    className={cardClass + (showInstAgCharts ? " md:col-span-2" : "") + " animate-fade-in"}
                    style={{ animationDelay: "0.4s" }}
                  >
                    <button
                      type="button"
                      onClick={() => setShowInstAgCharts((v) => !v)}
                      className="w-full text-left cursor-pointer"
                      aria-expanded={showInstAgCharts}
                    >
                      <div className="flex items-center justify-between mb-3">
                        <div>
                          <span className="text-xs font-medium uppercase tracking-[0.14em] text-slate-400">
                            Instaladas + Aguardando no período
                          </span>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Atendimentos de instalação com data reservada no mês atual
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <ChevronDown
                            className={`h-4 w-4 text-slate-400 transition-transform duration-300 ${showInstAgCharts ? "rotate-180" : ""}`}
                          />
                          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-500/10">
                            <ShoppingCart className="h-4 w-4 text-orange-400" />
                          </div>
                        </div>
                      </div>
                      <p className="text-3xl font-semibold leading-tight">
                        {instaladasAguardandoCountUi}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-1">
                        {(() => {
                          const ref = data?.anoMesReferenciaInstaladas;
                          if (!ref) return "Atendimentos com data reservada no mês atual";
                          const [y, m] = ref.split("-");
                          return `Atendimentos com data reservada em ${m}/${y}`;
                        })()}
                      </p>
                      <div className="mt-2 space-y-0.5">
                        <p className="text-[11px] text-slate-300">
                          <span className="text-slate-500">Total: </span>
                          <span className="font-medium text-emerald-300">
                            R$ {(data?.instaladasAguardandoTotalValor ?? 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-300">
                          <span className="text-slate-500">Ticket Médio: </span>
                          <span className="font-medium text-cyan-300">
                            R$ {(data?.instaladasAguardandoTicketMedio ?? 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </p>
                      </div>
                      {metaMesUi > 0 && (
                        <div className="mt-2">
                          <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1">
                            <span>{percentualInstAgUi.toFixed(1)}% da meta</span>
                            <span>
                              {instaladasAguardandoCountUi} / {metaMesUi}
                            </span>
                          </div>
                          <div className={progressTrackClass}>
                            <div
                              className="h-full rounded-full bg-orange-400 transition-all duration-500"
                              style={{ width: `${percentualInstAgBarUi}%` }}
                            />
                          </div>
                        </div>
                      )}
                      <p className="text-[10px] text-cyan-400/70 mt-1">
                        {showInstAgCharts ? "Clique para recolher" : "Clique para ver gráficos"}
                      </p>
                    </button>

                    {/* Gráficos (apenas quando expandido) */}
                    {showInstAgCharts && (() => {
                      const lista = data?.instaladasAguardandoLista ?? [];
                      const instaladasExecutadas = lista.filter((item) => {
                        const rec = item as Record<string, unknown>;
                        const status = String(rec.novo_status ?? rec.status ?? rec.assunto ?? "")
                          .normalize("NFD")
                          .replace(/[\u0300-\u036f]/g, "")
                          .toLowerCase();
                        return status.includes("instalada") || status.includes("executada") || status.includes("finalizada") || status === "s" || status === "f";
                      }).length;
                      const isAguardandoPendente = (item: unknown) => {
                        const rec = item as Record<string, unknown>;
                        const normalizar = (value: unknown) => String(value ?? "")
                          .normalize("NFD")
                          .replace(/[\u0300-\u036f]/g, "")
                          .toLowerCase()
                          .trim();
                        const statusOriginal = [rec.os_status_original, rec.os_status_os_original, rec.os_status_cod_original, rec.os_situacao_original, rec.os_novo_status_original].map(normalizar).join(" ");
                        const statusExibicao = normalizar(rec.novo_status ?? rec.status ?? rec.assunto);
                        const finalizada = /\b(f|s|osf|osfi)\b/.test(statusOriginal) || statusOriginal.includes("finaliz") || statusOriginal.includes("solucionad") || statusOriginal.includes("encerrad");
                        return statusExibicao.includes("aguardando") && !finalizada;
                      };
                      const instaladasAguardando = lista.filter(isAguardandoPendente).length;
                      const totalPeriodoAjustado = instaladasExecutadas + instaladasAguardando;
                      const COLORS_PLANO = ["#06b6d4", "#22d3ee", "#67e8f9", "#0891b2", "#0e7490", "#155e75", "#164e63"];
                      const COLORS_COND = ["#f59e0b", "#fbbf24", "#fcd34d", "#d97706", "#b45309", "#92400e", "#78350f"];

                      const porPlanoBackend = ((data as any)?.instaladasAguardandoPorPlano ?? []) as Array<{ nome: string; qtd: number }>;
                      const porCondBackend = ((data as any)?.instaladasAguardandoPorCondominio ?? []) as Array<{ nome: string; qtd: number }>;

                      const porPlanoFull = porPlanoBackend.length > 0 ? porPlanoBackend.map((x) => ({ plano: x.nome, qtd: x.qtd })) : (() => {
                        const m = new Map<string, number>();
                        for (const item of lista) {
                          const p = String((item as Record<string, unknown>).plano ?? "Sem plano").trim() || "Sem plano";
                          m.set(p, (m.get(p) ?? 0) + 1);
                        }
                        return Array.from(m.entries())
                          .map(([plano, qtd]) => ({ plano, qtd }))
                          .sort((a, b) => b.qtd - a.qtd);
                      })();
                      const porPlano = porPlanoFull.slice(0, 8);
                      const totalPlano = porPlanoFull.reduce((s, x) => s + x.qtd, 0);
                      const top8Plano = porPlano.reduce((s, x) => s + x.qtd, 0);

                      const porCondominioFull = porCondBackend.length > 0 ? {
                        lista: porCondBackend.map((x) => ({ condominio: x.nome, qtd: x.qtd })),
                        semCond: porCondBackend.find((x) => x.nome === "Não informado")?.qtd ?? 0,
                      } : (() => {
                        const m = new Map<string, number>();
                        let semCond = 0;
                        for (const item of lista) {
                          const rec = item as Record<string, unknown>;
                          // Preferir condominio_real (só preenchido quando há id_condominio real).
                          // Fallback: usar `condominio` se existir e não for "Não informado".
                          const real = String(rec.condominio_real ?? "").trim();
                          const fallback = String(rec.condominio ?? "").trim();
                          const nome = real
                            || (fallback && !/^n[ãa]o\s*informado$/i.test(fallback) && fallback !== "0"
                              ? fallback
                              : "");
                          if (!nome) {
                            semCond++;
                            continue;
                          }
                          m.set(nome, (m.get(nome) ?? 0) + 1);
                        }
                        return {
                          lista: Array.from(m.entries())
                            .map(([condominio, qtd]) => ({ condominio, qtd }))
                            .sort((a, b) => b.qtd - a.qtd),
                          semCond,
                        };
                      })();
                      const porCondominio = porCondominioFull.lista.slice(0, 8);
                      const totalEmCondominio = porCondominioFull.lista.reduce((s, x) => s + x.qtd, 0);
                      const top8Cond = porCondominio.reduce((s, x) => s + x.qtd, 0);
                      const semCondCount = porCondominioFull.semCond;

                      if (lista.length === 0 && porPlanoFull.length === 0 && porCondominioFull.lista.length === 0) {
                        return (
                          <div className={emptyStateClass + " mt-4 py-6"}>
                            <p className="text-sm font-medium text-slate-300">Sem dados para exibir</p>
                            <p className="text-xs text-slate-500 mt-1">Os gráficos aparecerão quando houver registros no período.</p>
                          </div>
                        );
                      }

                      return (
                        <div className="mt-5 space-y-4 animate-fade-in">
                          <div className="grid gap-3 sm:grid-cols-3">
                            <div className="rounded-xl border border-white/5 bg-slate-900/40 p-3">
                              <p className="text-[10px] uppercase tracking-[0.12em] text-slate-400">Total no período</p>
                              <p className="mt-1 text-2xl font-semibold text-slate-100">{totalPeriodoAjustado}</p>
                            </div>
                            <div className="rounded-xl border border-teal-500/20 bg-teal-500/10 p-3">
                              <p className="text-[10px] uppercase tracking-[0.12em] text-teal-300/80">Já executadas</p>
                              <p className="mt-1 text-2xl font-semibold text-teal-300">{instaladasExecutadas}</p>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setIsAgendamentosAguardandoModalOpen(true);
                              }}
                              className="rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-left transition-colors hover:bg-amber-500/15 focus:outline-none focus:ring-1 focus:ring-amber-300/60"
                            >
                              <p className="text-[10px] uppercase tracking-[0.12em] text-amber-300/80">Aguardando</p>
                              <p className="mt-1 text-2xl font-semibold text-amber-300">{instaladasAguardando}</p>
                            </button>
                          </div>

                          <div className="grid gap-4 md:grid-cols-2">
                          {/* Por plano */}
                          <div className="rounded-xl bg-slate-900/40 border border-white/5 p-3">
                             <h4 className="text-xs font-semibold text-slate-200 mb-2 flex items-center justify-between gap-2">
                              <span>Clientes por plano <span className="text-slate-500 font-normal">(Top 8)</span></span>
                              <span className="text-[10px] font-normal text-slate-400">{top8Plano} de {totalPlano}</span>
                            </h4>
                            {porPlano.length > 0 ? (
                              <ResponsiveContainer width="100%" height={220}>
                                <BarChart data={porPlano} layout="vertical" margin={{ left: 10, right: 16, top: 4, bottom: 4 }}>
                                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                                  <XAxis type="number" tick={{ fill: "#94a3b8", fontSize: 10 }} allowDecimals={false} />
                                  <YAxis type="category" dataKey="plano" width={130} tick={{ fill: "#94a3b8", fontSize: 10 }} />
                                  <Tooltip {...tooltipStyle} />
                                  <Bar dataKey="qtd" radius={[0, 6, 6, 0]}>
                                    {porPlano.map((_, i) => (
                                      <Cell key={i} fill={COLORS_PLANO[i % COLORS_PLANO.length]} />
                                    ))}
                                    <LabelList dataKey="qtd" position="right" fill="#e2e8f0" fontSize={11} fontWeight={600} />
                                  </Bar>
                                </BarChart>
                              </ResponsiveContainer>
                            ) : (
                              <p className="text-[11px] text-slate-500 text-center py-8">Sem dados.</p>
                            )}
                          </div>

                          {/* Por condomínio */}
                          <div className="rounded-xl bg-slate-900/40 border border-white/5 p-3">
                             <h4 className="text-xs font-semibold text-slate-200 mb-2 flex items-start justify-between gap-2">
                               <div>
                                 <span>Clientes por condomínio <span className="text-slate-500 font-normal">(Top 8)</span></span>
                                 <div className="text-[10px] font-normal text-slate-400 mt-1">
                                   {top8Cond} de {totalEmCondominio} em condomínios
                                   {semCondCount > 0 ? ` · ${semCondCount} sem cond.` : ""}
                                 </div>
                               </div>
                               {porCondominioFull.lista.length > 8 && (
                                 <button
                                   type="button"
                                   onClick={() => setShowInstAgCondominiosFull((v) => !v)}
                                   className="shrink-0 rounded-md border border-amber-400/30 bg-amber-400/10 px-2 py-1 text-[10px] font-medium text-amber-300 hover:bg-amber-400/20 transition-colors"
                                 >
                                   {showInstAgCondominiosFull ? "Ocultar" : "Expandir gráfico"}
                                 </button>
                               )}
                             </h4>
                            {porCondominio.length > 0 ? (
                              <ResponsiveContainer width="100%" height={220}>
                                <BarChart data={porCondominio} layout="vertical" margin={{ left: 10, right: 16, top: 4, bottom: 4 }}>
                                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                                  <XAxis type="number" tick={{ fill: "#94a3b8", fontSize: 10 }} allowDecimals={false} />
                                  <YAxis type="category" dataKey="condominio" width={130} tick={{ fill: "#94a3b8", fontSize: 10 }} />
                                  <Tooltip {...tooltipStyle} />
                                  <Bar dataKey="qtd" radius={[0, 6, 6, 0]}>
                                    {porCondominio.map((_, i) => (
                                      <Cell key={i} fill={COLORS_COND[i % COLORS_COND.length]} />
                                    ))}
                                    <LabelList dataKey="qtd" position="right" fill="#e2e8f0" fontSize={11} fontWeight={600} />
                                  </Bar>
                                </BarChart>
                              </ResponsiveContainer>
                            ) : (
                              <p className="text-[11px] text-slate-500 text-center py-8">Sem dados.</p>
                            )}

                             {showInstAgCondominiosFull && porCondominioFull.lista.length > 8 && (
                               <div className="mt-4 rounded-lg border border-white/5 bg-slate-950/30 p-3">
                                 <div className="mb-2 text-[11px] text-slate-400">
                                   Lista completa de condomínios ({porCondominioFull.lista.length})
                                 </div>
                                 <ResponsiveContainer width="100%" height={Math.max(320, porCondominioFull.lista.length * 28)}>
                                   <BarChart data={porCondominioFull.lista} layout="vertical" margin={{ left: 10, right: 16, top: 4, bottom: 4 }}>
                                     <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                                     <XAxis type="number" tick={{ fill: "#94a3b8", fontSize: 10 }} allowDecimals={false} />
                                     <YAxis type="category" dataKey="condominio" width={160} tick={{ fill: "#94a3b8", fontSize: 10 }} interval={0} />
                                     <Tooltip {...tooltipStyle} />
                                     <Bar dataKey="qtd" radius={[0, 6, 6, 0]}>
                                       {porCondominioFull.lista.map((_, i) => (
                                         <Cell key={i} fill={COLORS_COND[i % COLORS_COND.length]} />
                                       ))}
                                       <LabelList dataKey="qtd" position="right" fill="#e2e8f0" fontSize={11} fontWeight={600} />
                                     </Bar>
                                   </BarChart>
                                 </ResponsiveContainer>
                               </div>
                             )}
                          </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Instalações no período */}
                  {(() => {
                    const fmtBr = (iso: string) => {
                      const [y, m, d] = iso.substring(0, 10).split("-");
                      return `${d}/${m}/${y}`;
                    };
                    // Média considera apenas dias úteis (seg-sáb) que tiveram instalações registradas
                    const totalInst = data?.instalacoesNoPeriodoCount ?? 0;
                    const diasComInst = (() => {
                      const lista = (data?.vendasEfetivadas ?? []) as IxcContrato[];
                      const set = new Set<string>();
                      for (const c of lista) {
                        const d = String(c.data_ativacao ?? "").substring(0, 10);
                        if (!d || d === "0000-00-00") continue;
                        if (d < startDate || d > endDate) continue;
                        // Exclui domingos (getDay() === 0)
                        const dt = new Date(`${d}T00:00:00`);
                        if (dt.getDay() === 0) continue;
                        set.add(d);
                      }
                      return set.size;
                    })();
                    const mediaDia = diasComInst > 0 ? totalInst / diasComInst : 0;
                    // Projeção: instalações já feitas + (média × dias úteis restantes seg-sáb até endDate, incluindo dias futuros)
                    const hojeStr = format(today, "yyyy-MM-dd");
                    const diasUteisRestantes = (() => {
                      if (endDate <= hojeStr) return 0;
                      const fim = new Date(`${endDate}T00:00:00`);
                      const cursor = new Date(`${hojeStr}T00:00:00`);
                      cursor.setDate(cursor.getDate() + 1);
                      let n = 0;
                      while (cursor <= fim) {
                        if (cursor.getDay() !== 0) n++;
                        cursor.setDate(cursor.getDate() + 1);
                      }
                      return n;
                    })();
                    const projecao = Math.round(totalInst + mediaDia * diasUteisRestantes);
                    const mostrarProjecao = mediaDia > 0 && diasUteisRestantes > 0;
                    return (
                      <div
                        className={cardClass + (showInstalacoesPeriodoCharts ? " md:col-span-2" : "") + " group text-left animate-fade-in"}
                        style={{ animationDelay: "0.5s" }}
                      >
                      <button
                        type="button"
                        onClick={() => setShowInstalacoesPeriodoCharts((v) => !v)}
                        className="w-full text-left cursor-pointer"
                        aria-expanded={showInstalacoesPeriodoCharts}
                      >
                        <div className="flex items-center justify-between mb-3">
                          <div>
                            <span className="text-xs font-medium uppercase tracking-[0.14em] text-slate-400">
                              Instalações no período
                            </span>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              Contratos ativados de {fmtBr(startDate)} a {fmtBr(endDate)}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <ChevronDown
                              className={`h-4 w-4 text-slate-400 transition-transform duration-300 ${showInstalacoesPeriodoCharts ? "rotate-180" : ""}`}
                            />
                            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-500/10">
                              <CheckCircle className="h-4 w-4 text-teal-400" />
                            </div>
                          </div>
                        </div>
                        <p className="text-3xl font-semibold leading-tight">{totalInst}</p>
                        <p className="text-[11px] text-slate-400 mt-1">
                          Média de <span className="font-medium text-teal-300">{mediaDia.toFixed(1).replace(".", ",")}</span> instalações/dia útil (seg-sáb)
                        </p>
                        {mostrarProjecao && (
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            Projeção até {fmtBr(endDate)}: <span className="font-medium text-amber-300">{projecao}</span> instalações
                          </p>
                        )}
                        {(() => {
                          const meta = data?.metaMes ?? 0;
                          if (meta <= 0 || mediaDia <= 0) return null;
                          const realizado = totalInst;
                          const projRestante = Math.max(0, projecao - realizado);
                          const gap = Math.max(0, meta - (realizado + projRestante));
                          return (
                            <div className="mt-2 flex items-center gap-3 flex-wrap text-[11px]">
                              <span className="text-slate-400">
                                Realizado: <span className="font-semibold text-teal-300">{realizado}</span>
                              </span>
                              <span className="text-slate-600">·</span>
                              <span className="text-slate-400">
                                Projetado: <span className="font-semibold text-amber-300">+{projRestante}</span>
                              </span>
                              <span className="text-slate-600">·</span>
                              <span className="text-slate-400">
                                Gap meta ({meta}): <span className={`font-semibold ${gap === 0 ? "text-emerald-300" : "text-rose-300"}`}>{gap === 0 ? "✓ atinge" : `+${gap}`}</span>
                              </span>
                            </div>
                          );
                        })()}
                        <ModalHint label={showInstalacoesPeriodoCharts ? "Clique para recolher" : "Clique para ver gráfico diário"} expanded={showInstalacoesPeriodoCharts} />
                      </button>
                      <InstalacoesPeriodoModal
                        isOpen={showInstalacoesPeriodoCharts}
                        onClose={() => setShowInstalacoesPeriodoCharts(false)}
                        inline
                        startDate={startDate}
                        endDate={endDate}
                        instalacoes={(data?.vendasEfetivadas ?? []) as IxcContrato[]}
                        meta={data?.metaMes ?? 0}
                      />
                    </div>
                    );
                  })()}
                </>
              )}
            </div>

            {/* Vendas no período (NOVO) — Atendimentos de instalação por data de abertura no período */}
            <div className="grid gap-4 md:grid-cols-2">
              {loading ? (
                <MetricSkeleton />
              ) : (() => {
                const fmtBr = (iso: string) => {
                  const [y, m, d] = iso.substring(0, 10).split("-");
                  return `${d}/${m}/${y}`;
                };
                // Card de Vendas no período: SEMPRE do 1º ao último dia do mês atual
                const _now = new Date();
                const _y = _now.getFullYear();
                const _m = _now.getMonth();
                const _pad = (n: number) => String(n).padStart(2, "0");
                const vStart = `${_y}-${_pad(_m + 1)}-01`;
                const _lastDate = new Date(_y, _m + 1, 0).getDate();
                const vEnd = `${_y}-${_pad(_m + 1)}-${_pad(_lastDate)}`;
                const lista = (data?.vendasPeriodoNovoLista ?? []) as Array<Record<string, unknown>>;
                // Filtra a lista para o mês atual completo
                const listaMes = lista.filter((a) => {
                  const raw = (a.data_abertura ?? a.criado_em ?? a.data_criacao ?? a.data_cadastro ?? "") as string;
                  const d = String(raw).substring(0, 10);
                  if (!d || d === "0000-00-00") return false;
                  return d >= vStart && d <= vEnd;
                });
                const totalVendasBackend = Number(data?.vendasPeriodoNovoCount ?? 0) || Number(data?.vendasNoPeriodoCount ?? 0);
                const totalVendas = listaMes.length > 0 ? listaMes.length : totalVendasBackend;
                // Média considera apenas dias úteis (seg-sáb) com vendas registradas
                const diasComVenda = (() => {
                  const set = new Set<string>();
                  for (const a of listaMes) {
                    const raw = (a.data_abertura ?? a.criado_em ?? a.data_criacao ?? a.data_cadastro ?? "") as string;
                    const d = String(raw).substring(0, 10);
                    if (!d || d === "0000-00-00") continue;
                    const dt = new Date(`${d}T00:00:00`);
                    if (dt.getDay() === 0) continue;
                    set.add(d);
                  }
                  if (set.size > 0 || totalVendas === 0) return set.size;
                  const inicio = new Date(`${vStart}T00:00:00`);
                  const fim = new Date(`${format(today, "yyyy-MM-dd")}T00:00:00`);
                  let diasUteis = 0;
                  for (const cursor = new Date(inicio); cursor <= fim; cursor.setDate(cursor.getDate() + 1)) {
                    if (cursor.getDay() !== 0) diasUteis++;
                  }
                  return diasUteis;
                })();
                const mediaDiaVendas = diasComVenda > 0 ? totalVendas / diasComVenda : 0;
                const hojeStr = format(today, "yyyy-MM-dd");
                const diasUteisRestantesV = (() => {
                  if (vEnd <= hojeStr) return 0;
                  const fim = new Date(`${vEnd}T00:00:00`);
                  const cursor = new Date(`${hojeStr}T00:00:00`);
                  cursor.setDate(cursor.getDate() + 1);
                  let n = 0;
                  while (cursor <= fim) {
                    if (cursor.getDay() !== 0) n++;
                    cursor.setDate(cursor.getDate() + 1);
                  }
                  return n;
                })();
                const projecaoVendas = Math.round(totalVendas + mediaDiaVendas * diasUteisRestantesV);
                const mostrarProjecaoVendas = mediaDiaVendas > 0 && diasUteisRestantesV > 0;
                return (
                  <div
                    className={cardClass + (showVendasPeriodoCharts ? " md:col-span-2" : "") + " group text-left animate-fade-in"}
                    style={{ animationDelay: "0.55s" }}
                  >
                  <button
                    type="button"
                    onClick={() => setShowVendasPeriodoCharts((v) => !v)}
                    className="w-full text-left cursor-pointer"
                    aria-expanded={showVendasPeriodoCharts}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <div>
                        <span className="text-xs font-medium uppercase tracking-[0.14em] text-slate-400">
                          Vendas no período
                        </span>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Atendimentos de instalação abertos de {fmtBr(vStart)} a {fmtBr(vEnd)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <ChevronDown
                          className={`h-4 w-4 text-slate-400 transition-transform duration-300 ${showVendasPeriodoCharts ? "rotate-180" : ""}`}
                        />
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/10">
                          <Wrench className="h-4 w-4 text-emerald-400" />
                        </div>
                      </div>
                    </div>
                    <p className="text-3xl font-semibold leading-tight">{totalVendas}</p>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Média de <span className="font-medium text-emerald-300">{mediaDiaVendas.toFixed(1).replace(".", ",")}</span> vendas/dia útil (seg-sáb)
                    </p>
                    {mostrarProjecaoVendas && (
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Projeção até {fmtBr(vEnd)}: <span className="font-medium text-amber-300">{projecaoVendas}</span> vendas
                      </p>
                    )}
                    {(() => {
                      const meta = data?.metaMes ?? 0;
                      if (meta <= 0) return null;
                      const jaContratado = instaladasAguardandoCountUi;
                      const restanteParaMeta = Math.max(0, meta - jaContratado);
                      const projRestante = Math.max(0, projecaoVendas - totalVendas);
                      const gap = Math.max(0, restanteParaMeta - projRestante);
                      return (
                        <div className="mt-2 flex items-center gap-3 flex-wrap text-[11px]">
                          <span className="text-slate-400">
                            Realizado: <span className="font-semibold text-emerald-300">{totalVendas}</span>
                          </span>
                          <span className="text-slate-600">·</span>
                          <span className="text-slate-400">
                            Projetado: <span className="font-semibold text-amber-300">+{projRestante}</span>
                          </span>
                          <span className="text-slate-600">·</span>
                          <span className="text-slate-400">
                            Gap (Inst+Aguard {jaContratado}/{meta}): <span className={`font-semibold ${gap === 0 ? "text-emerald-300" : "text-rose-300"}`}>{gap === 0 ? "✓ atinge" : `+${gap}`}</span>
                          </span>
                        </div>
                      );
                    })()}
                    <ModalHint label={showVendasPeriodoCharts ? "Clique para recolher" : "Clique para ver gráfico diário"} expanded={showVendasPeriodoCharts} />
                  </button>
                  <VendasPeriodoModal
                    isOpen={showVendasPeriodoCharts}
                    onClose={() => setShowVendasPeriodoCharts(false)}
                    inline
                    startDate={vStart}
                    endDate={vEnd}
                    vendas={(data?.vendasPeriodoNovoLista ?? []) as Array<Record<string, unknown>>}
                    meta={data?.metaMes ?? 0}
                    jaContratado={instaladasAguardandoCountUi}
                  />
                </div>
                );
              })()}
            </div>
          </section>

          {/* Section 3: Rankings */}
          <section className="mt-8">
            <div className="flex items-center justify-between mb-3 flex-wrap gap-3">
              <h2 className="text-sm font-semibold text-slate-200 uppercase tracking-[0.16em]">
                Rankings de vendas no período
              </h2>

              <div className="flex items-center gap-2 text-xs flex-wrap">
                <span className="text-slate-400">Período:</span>
                <input
                  type="date"
                  value={rankingStartDate}
                  onChange={(e) => setRankingStartDate(e.target.value)}
                  className={inputDateClass}
                />
                <span className="text-slate-400">até</span>
                <input
                  type="date"
                  value={rankingEndDate}
                  onChange={(e) => setRankingEndDate(e.target.value)}
                  className={inputDateClass}
                />
                <button
                  onClick={() => {
                    const hoje = format(today, "yyyy-MM-dd");
                    setRankingStartDate(hoje);
                    setRankingEndDate(hoje);
                  }}
                  className="rounded-full bg-emerald-500/10 border border-emerald-500/40 px-3 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                >
                  Hoje
                </button>
                <button
                  onClick={() => {
                    const fim = today;
                    const inicio = new Date(today);
                    inicio.setDate(inicio.getDate() - 6);
                    setRankingStartDate(format(inicio, "yyyy-MM-dd"));
                    setRankingEndDate(format(fim, "yyyy-MM-dd"));
                  }}
                  className="rounded-full bg-violet-500/10 border border-violet-500/40 px-3 py-1 text-[11px] font-medium text-violet-300 hover:bg-violet-500/20 transition-colors"
                >
                  Últimos 7 dias
                </button>
                <button
                  onClick={() => {
                    setRankingStartDate(format(startOfMonth(today), "yyyy-MM-dd"));
                    setRankingEndDate(format(today, "yyyy-MM-dd"));
                  }}
                  className="rounded-full bg-cyan-500/10 border border-cyan-500/40 px-3 py-1 text-[11px] font-medium text-cyan-300 hover:bg-cyan-500/20 transition-colors"
                >
                  Mês atual
                </button>
              </div>
            </div>

            <div className={cardClass + " mt-2"}>
              <div className="grid gap-6 md:grid-cols-2">
                {/* Ranking Backoffice */}
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-500/15">
                      <Trophy className="h-3.5 w-3.5 text-amber-400" />
                    </span>
                    <h3 className="text-sm font-semibold text-slate-200">Ranking Backoffice</h3>
                  </div>
                  <p className="text-[11px] text-slate-400 mb-3 ml-10">
                    Quem finaliza a venda com o cliente
                  </p>

                  {loading ? (
                    <div className="space-y-1.5">
                      {[1, 2, 3].map((i) => (
                        <div key={i} className="h-10 bg-slate-800/50 rounded-xl animate-pulse" />
                      ))}
                    </div>
                  ) : (data?.rankingBackofficeVendasPeriodo ?? []).length > 0 ? (
                    <ul className="space-y-1.5">
                      {(data?.rankingBackofficeVendasPeriodo ?? []).slice(0, 7).map((item, index) => (
                        <li
                          key={item.sellerId}
                          className="flex items-center justify-between rounded-xl px-3 py-2 bg-slate-900/60 border border-white/5 hover:bg-slate-800/60 transition-colors"
                        >
                          <div className="flex items-center gap-3">
                            <span className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold ${
                              index === 0 ? "bg-amber-500/20 text-amber-400" :
                              index === 1 ? "bg-cyan-500/20 text-cyan-400" :
                              index === 2 ? "bg-teal-500/20 text-teal-400" :
                              "bg-slate-800 text-slate-400"
                            }`}>
                              {index + 1}
                            </span>
                            <span className="text-sm font-medium text-slate-100">{item.sellerName}</span>
                          </div>
                          <span className="text-xs font-semibold text-emerald-300">
                            {item.totalSales} venda{item.totalSales !== 1 ? "s" : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className={emptyStateClass}><p className="text-sm font-medium text-slate-300">Nenhuma venda de backoffice</p><p className="text-xs text-slate-500 mt-1">Não há registros no período selecionado.</p></div>
                  )}
                </div>

                {/* Ranking Vendedores PAP */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-2">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-cyan-500/15">
                        <Trophy className="h-3.5 w-3.5 text-cyan-400" />
                      </span>
                      <h3 className="text-sm font-semibold text-slate-200">Ranking Vendedores PAP</h3>
                    </div>
                    <span className="text-[11px] font-semibold text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-full px-2.5 py-0.5">
                      Total: {(data?.rankingVendedoresPap ?? []).reduce((acc, it) => acc + (it.totalSales ?? 0), 0)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mb-3 ml-10">
                    Quem fecha a venda na rua (PAP)
                  </p>

                  {loading ? (
                    <div className="space-y-1.5">
                      {[1, 2, 3].map((i) => (
                        <div key={i} className="h-10 bg-slate-800/50 rounded-xl animate-pulse" />
                      ))}
                    </div>
                  ) : (data?.rankingVendedoresPap ?? []).length > 0 ? (
                    <ul className="space-y-1.5">
                      {(data?.rankingVendedoresPap ?? []).map((item, index) => (
                        <li
                          key={item.sellerId}
                          onClick={() => setPapModalSeller({ id: String(item.sellerId), name: item.sellerName })}
                          className="flex items-center justify-between rounded-xl px-3 py-2 bg-[#02091a] border border-white/5 hover:bg-slate-800/60 hover:border-cyan-500/30 transition-colors cursor-pointer"
                          title="Ver histórico individual"
                        >
                          <div className="flex items-center gap-3">
                            <span className={`flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-semibold ${
                              index === 0 ? "bg-amber-500/20 text-amber-400" :
                              index === 1 ? "bg-cyan-500/20 text-cyan-400" :
                              index === 2 ? "bg-teal-500/20 text-teal-400" :
                              "bg-[#041026] text-slate-400"
                            }`}>
                              {index + 1}
                            </span>
                            <div className="flex flex-col">
                              <span className="text-sm font-medium text-slate-100">{item.sellerName}</span>
                              <span className="text-[11px] text-slate-500">Vendedor PAP</span>
                            </div>
                          </div>
                          <span className={`text-xs font-semibold ${item.totalSales > 0 ? "text-emerald-300" : "text-slate-500"}`}>
                            {item.totalSales} venda{item.totalSales !== 1 ? "s" : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className={emptyStateClass}><p className="text-sm font-medium text-slate-300">Nenhuma venda PAP</p><p className="text-xs text-slate-500 mt-1">Não há registros no período selecionado.</p></div>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>
      </main>

      {/* Goal modal */}
      {goalModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-md animate-fade-in">
          <div className={`max-w-md ${modalPanelClass}`}>
            <div className="mb-2 flex items-start justify-between gap-3">
              <h3 className="text-lg font-semibold text-slate-100">
                Meta de vendas — {format(new Date(endDate + "T12:00:00"), "MMMM yyyy", { locale: ptBR })}
              </h3>
              <ModalCloseButton onClick={() => setGoalModalOpen(false)} />
            </div>
            <p className="text-sm text-slate-400 mb-4">
              Defina a quantidade de contratos a ativar neste mês.
            </p>
            <input
              type="number"
              min={0}
              value={goalInputValue}
              onChange={(e) => setGoalInputValue(e.target.value)}
              placeholder="Ex: 200"
              className="w-full rounded-lg bg-slate-900/60 border border-white/10 px-3 py-2 text-sm text-slate-200 mb-4 focus:outline-none focus:ring-1 focus:ring-cyan-400 transition-shadow"
              autoFocus
            />
            <div className="flex gap-3 justify-end mt-4">
              <button
                onClick={() => setGoalModalOpen(false)}
                className={secondaryButtonClass}
              >
                Cancelar
              </button>
              <button
                onClick={handleSaveGoal}
                disabled={upsertGoal.isPending}
                className={primaryButtonClass}
              >
                {upsertGoal.isPending ? "Salvando..." : "Salvar meta"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Vendas do dia modal */}
      {showVendasDia && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-md animate-fade-in">
          <div className={`max-w-lg max-h-[80vh] overflow-y-auto ${modalPanelClass}`}>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-lg font-semibold text-slate-100">
                  Vendas do dia — pré-contratos de hoje
                </h3>
                <p className="text-sm text-slate-400 mt-1">
                  {data?.vendasDoDiaCount ?? 0} pré-contrato(s) hoje
                </p>
              </div>
              <ModalCloseButton onClick={() => setShowVendasDia(false)} />
            </div>

            {(data?.vendasDoDia ?? []).length === 0 ? (
              <div className={emptyStateClass}><p className="text-sm font-medium text-slate-300">Nenhuma instalação aberta hoje</p><p className="text-xs text-slate-500 mt-1">Os atendimentos aparecerão aqui quando houver registros.</p></div>
            ) : (
              <div className="space-y-2">
                {(data?.vendasDoDia ?? []).map((a) => {
                  const rec = a as unknown as Record<string, unknown>;
                  const id = String(rec.id ?? "");
                  const idCliente = rec.id_cliente != null ? String(rec.id_cliente) : "—";
                  const clienteNome = (rec.cliente_nome as string) ?? (rec.cliente as string) ?? `#${idCliente}`;
                  const assunto = (rec.assunto as string) ?? (rec.descricao_assunto as string) ?? "—";
                  const status = String(rec.novo_status ?? rec.su_status ?? rec.status ?? "—");
                  const dataAb = String(rec.data_abertura ?? rec.criado_em ?? "").substring(0, 10) || "—";
                  return (
                    <div key={id} className="rounded-xl bg-slate-800/60 border border-white/5 p-3 hover:bg-slate-800 transition-colors">
                      <p className="text-sm font-medium text-slate-100">
                        Atendimento #{id} — {assunto}
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Cliente: {clienteNome} • Status: {status}
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Abertura: {dataAb}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
      {/* Vendas no período modal */}
      <VendasPeriodoDetalhesModal
        isOpen={isVendasModalOpen}
        onClose={() => setIsVendasModalOpen(false)}
        startDate={startDate}
        endDate={endDate}
        vendasData={data?.vendasCombinadasPeriodo ?? []}
      />
      {/* Atendimentos de instalação modal */}
      <AtendimentosInstalacaoModal
        isOpen={isAtendimentosModalOpen}
        onClose={() => setIsAtendimentosModalOpen(false)}
        atendimentos={atendimentosModalSource === "vendasPeriodoNovo" ? (data?.vendasPeriodoNovoLista ?? []) : (data?.instaladasAguardandoLista ?? [])}
        startDate={startDate}
        endDate={endDate}
      />
      <AgendamentosAguardandoModal
        isOpen={isAgendamentosAguardandoModalOpen}
        onClose={() => setIsAgendamentosAguardandoModalOpen(false)}
        atendimentos={data?.instaladasAguardandoLista ?? []}
      />
      <VendedorPapModal
        isOpen={Boolean(papModalSeller)}
        onClose={() => setPapModalSeller(null)}
        sellerId={papModalSeller?.id ?? ""}
        sellerName={papModalSeller?.name ?? ""}
      />
    </div>
  );
};

export default DashboardComercial;
