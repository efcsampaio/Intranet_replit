import { useState } from "react";
import { format, startOfMonth, endOfMonth } from "date-fns";
import { Target, Pencil, ShoppingCart, Wrench, CalendarRange, DollarSign, UserMinus, Droplet, Wallet } from "lucide-react";
import { toast } from "sonner";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import AnnouncementTicker from "@/components/AnnouncementTicker";
import { MetricSkeleton } from "@/components/Skeletons";
import { useAuth } from "@/contexts/AuthContext";
import { useActiveAnnouncement } from "@/hooks/useAnnouncement";
import { useAnnouncementTitle } from "@/hooks/useAnnouncementTitle";
import { useComercialDashboardFast } from "@/hooks/useComercialDashboardFast";
import { useCancelamentosMes } from "@/hooks/useCancelamentosMes";
import NoticiasMercado from "@/components/NoticiasMercado";
import { useUpsertSalesGoal } from "@/hooks/useSalesGoals";
import { useLiquidezGoal, useUpsertLiquidezGoal } from "@/hooks/useLiquidezGoal";
import {
  glassCardClass,
  pageBgClass,
  cardLabelClass,
  cardValueClass,
  cardDescClass,
  sectionTitleClass,
} from "@/lib/theme";

const Dashboard = () => {
  const { user } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { data: activeAnnouncement } = useActiveAnnouncement();
  useAnnouncementTitle(activeAnnouncement ?? null);

  const today = new Date();
  const startDate = format(startOfMonth(today), "yyyy-MM-dd");
  const endDate = format(endOfMonth(today), "yyyy-MM-dd");

  const { data, loading } = useComercialDashboardFast({
    startDate,
    endDate,
    rankingStartDate: startDate,
    rankingEndDate: format(today, "yyyy-MM-dd"),
    currentUserId: user?.ixcFuncionarioId ?? null,
    role: user?.role ?? null,
  });

  const metaMes = (data?.metaMes as number | undefined) ?? 0;
  const instalacoesPeriodo = (data?.instalacoesNoPeriodoCount as number | undefined) ?? 0;
  const percentual = metaMes > 0 ? Math.min(100, (instalacoesPeriodo / metaMes) * 100) : 0;
  const canEditGoal = Boolean(data?.canEditGoal);
  const vendasDoDia = (data?.vendasDoDiaCount as number | undefined) ?? 0;
  const instalacoesDoDia = (data?.instalacoesDoDiaCount as number | undefined) ?? 0;
  const vendasPeriodo = (data?.vendasNoPeriodoCount as number | undefined) ?? 0;

  const { data: cancelamentosAtual = 0, isLoading: loadingCancelamentos } = useCancelamentosMes({
    startDate,
    endDate,
  });

  const upsertGoal = useUpsertSalesGoal();
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [goalInputValue, setGoalInputValue] = useState("");

  const refDate = new Date(endDate);
  const refYear = refDate.getFullYear();
  const refMonth = refDate.getMonth() + 1;
  const { data: liquidezGoalRow } = useLiquidezGoal(refYear, refMonth);
  const metaLiquidez = Number(liquidezGoalRow?.goal_value ?? 0);
  const upsertLiquidez = useUpsertLiquidezGoal();
  const [liqModalOpen, setLiqModalOpen] = useState(false);
  const [liqInputValue, setLiqInputValue] = useState("");
  const liquidezAtual = instalacoesPeriodo - cancelamentosAtual;
  const pctLiquidez = metaLiquidez > 0 ? Math.min(100, (liquidezAtual / metaLiquidez) * 100) : 0;

  // Meta Financeira (mesmo cálculo do card "Projeção de gastos" da seção Financeiro)
  const projecaoGastosGlobal = 1300000;
  const gastosAtuaisGlobal = 929904.38;
  const pctMetaFinanceira = Math.min(100, (gastosAtuaisGlobal / projecaoGastosGlobal) * 100);
  const finBarColor =
    pctMetaFinanceira >= 90 ? "bg-rose-400" : pctMetaFinanceira >= 75 ? "bg-amber-400" : "bg-emerald-400";
  const finTextColor =
    pctMetaFinanceira >= 90 ? "text-rose-400" : pctMetaFinanceira >= 75 ? "text-amber-400" : "text-emerald-400";
  const finGlow =
    pctMetaFinanceira >= 90
      ? "drop-shadow-[0_0_12px_rgba(251,113,133,0.35)]"
      : pctMetaFinanceira >= 75
      ? "drop-shadow-[0_0_12px_rgba(251,191,36,0.35)]"
      : "drop-shadow-[0_0_12px_rgba(52,211,153,0.35)]";

  const handleSaveLiquidez = async () => {
    const value = Number(liqInputValue);
    if (Number.isNaN(value) || value < 0) {
      toast.error("Valor inválido.");
      return;
    }
    try {
      await upsertLiquidez.mutateAsync({ year: refYear, month: refMonth, goal_value: value });
      toast.success("Meta de liquidez atualizada!");
      setLiqModalOpen(false);
    } catch {
      toast.error("Erro ao salvar meta de liquidez.");
    }
  };

  const handleSaveGoal = async () => {
    const value = Number(goalInputValue);
    if (Number.isNaN(value) || value < 0) {
      toast.error("Valor inválido.");
      return;
    }
    try {
      const d = new Date(endDate);
      await upsertGoal.mutateAsync({
        year: d.getFullYear(),
        month: d.getMonth() + 1,
        seller_id: null,
        goal_value: value,
      });
      toast.success("Meta atualizada com sucesso!");
      setGoalModalOpen(false);
    } catch {
      toast.error("Erro ao salvar meta.");
    }
  };

  const firstName = user?.name?.split(" ")[0] || "Usuário";

  return (
    <div className={pageBgClass}>
      <DashboardHeader onMenuToggle={() => setSidebarOpen(!sidebarOpen)} />
      <DashboardSidebar
        mobileOpen={sidebarOpen}
        onMobileClose={() => setSidebarOpen(false)}
        onNavigate={(url) => window.open(url, "_blank", "noopener,noreferrer")}
      />
      <AnnouncementTicker announcement={activeAnnouncement ?? null} />

      <main className={`md:ml-16 ${activeAnnouncement?.active ? "pt-[calc(3.5rem+2.5rem)]" : "pt-14"} min-h-screen`}>
        <div className="p-4 md:p-6">
          <div className="max-w-6xl mx-auto space-y-6 md:space-y-8">
            {/* Welcome */}
            <header className="mb-2 animate-fade-in">
              <h1 className="text-[20px] md:text-[22px] font-semibold tracking-tight text-slate-50">
                Olá, {firstName}! 👋
              </h1>
              <p className="text-sm text-slate-400 mt-1">Confira o resumo do dia na K2 Network.</p>
            </header>

            {/* Metas Globais */}
            <section className="space-y-3">
              <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 md:p-5">
                <div className="flex items-center justify-between mb-4">
                  <h2 className={sectionTitleClass}>Metas Globais</h2>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <button
                    onClick={() => {
                      if (!canEditGoal) {
                        toast.error("Apenas administradores podem editar metas.");
                        return;
                      }
                      setLiqInputValue(String(metaLiquidez));
                      setLiqModalOpen(true);
                    }}
                    className={glassCardClass + " text-left animate-fade-in"}
                    disabled={!canEditGoal}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span className={cardLabelClass}>Meta de Liquidez</span>
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/10">
                        <Droplet className="h-4 w-4 text-sky-400" />
                      </div>
                    </div>

                    <div className="flex items-baseline gap-3 flex-wrap">
                      <p className="text-4xl md:text-5xl font-bold leading-none text-sky-400 drop-shadow-[0_0_12px_rgba(56,189,248,0.35)]">
                        {metaLiquidez}
                      </p>
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-lg font-semibold text-emerald-400">
                          {pctLiquidez ? `${pctLiquidez.toFixed(1)}%` : "0%"}
                        </span>
                        <span className="text-xs text-slate-400">(</span>
                        <span className="text-2xl md:text-3xl font-bold text-fuchsia-400 drop-shadow-[0_0_12px_rgba(232,121,249,0.45)]">
                          {liquidezAtual}
                        </span>
                        <span className="text-xs text-slate-400">líquido)</span>
                      </div>
                    </div>

                    {metaLiquidez > 0 ? (
                      <div className="mt-3 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-sky-400 transition-all duration-500"
                          style={{ width: `${pctLiquidez}%` }}
                        />
                      </div>
                    ) : (
                      <p className={cardDescClass}>Defina a meta de liquidez para acompanhar.</p>
                    )}

                    <p className={cardDescClass + " flex items-center gap-1"}>
                      {canEditGoal ? (
                        <>
                          <Pencil className="h-3 w-3" />
                          Instalações ({instalacoesPeriodo}) − Cancelamentos ({loadingCancelamentos ? "…" : cancelamentosAtual})
                        </>
                      ) : (
                        <>Instalações ({instalacoesPeriodo}) − Cancelamentos ({loadingCancelamentos ? "…" : cancelamentosAtual})</>
                      )}
                    </p>
                  </button>

                  <div className={glassCardClass + " text-left animate-fade-in"}>
                    <div className="flex items-center justify-between mb-3">
                      <span className={cardLabelClass}>Meta Financeira</span>
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/10">
                        <Wallet className="h-4 w-4 text-emerald-400" />
                      </div>
                    </div>

                    <div className="flex items-baseline gap-3 flex-wrap">
                      <p className={`text-4xl md:text-5xl font-bold leading-none ${finTextColor} ${finGlow}`}>
                        {pctMetaFinanceira.toFixed(1)}%
                      </p>
                    </div>

                    <div className="mt-3 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${finBarColor} transition-all duration-500`}
                        style={{ width: `${pctMetaFinanceira}%` }}
                      />
                    </div>

                    <p className={cardDescClass}>Gastos atuais vs. teto de projeção do mês.</p>
                  </div>
                </div>
              </div>
            </section>

            {/* Comercial */}
            {user?.dashboardCards?.includes("kpis_comercial") && (
            <section className="space-y-3">
              <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 md:p-5">
                <div className="flex items-center justify-between mb-4">
                  <h2 className={sectionTitleClass}>KPIs Comercial</h2>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {loading ? (
                  <MetricSkeleton />
                ) : (
                  <button
                    onClick={() => {
                      if (!canEditGoal) {
                        toast.error("Apenas administradores podem editar metas.");
                        return;
                      }
                      setGoalInputValue(String(metaMes));
                      setGoalModalOpen(true);
                    }}
                    className={glassCardClass + " text-left animate-fade-in"}
                    disabled={!canEditGoal}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span className={cardLabelClass}>Meta do mês</span>
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/10">
                        <Target className="h-4 w-4 text-amber-400" />
                      </div>
                    </div>

                    <div className="flex items-baseline gap-3 flex-wrap">
                      <p className="text-4xl md:text-5xl font-bold leading-none text-amber-400 drop-shadow-[0_0_12px_rgba(251,191,36,0.35)]">
                        {metaMes}
                      </p>
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-lg font-semibold text-emerald-400">
                          {percentual ? `${percentual.toFixed(1)}%` : "0%"}
                        </span>
                        <span className="text-xs text-slate-400">
                          ({instalacoesPeriodo} realizadas)
                        </span>
                      </div>
                    </div>

                    {metaMes > 0 ? (
                      <div className="mt-3 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-emerald-400 transition-all duration-500"
                          style={{ width: `${percentual}%` }}
                        />
                      </div>
                    ) : (
                      <p className={cardDescClass}>Defina uma meta para acompanhar o progresso.</p>
                    )}

                    <p className={cardDescClass + " flex items-center gap-1"}>
                      {canEditGoal ? (
                        <>
                          <Pencil className="h-3 w-3" />
                          Clique para ajustar
                        </>
                      ) : (
                        "Meta global do time · instalações no período"
                      )}
                    </p>
                  </button>
                )}

                {loading ? (
                  <MetricSkeleton />
                ) : (
                  <div className={glassCardClass + " text-left animate-fade-in"}>
                    <div className="flex items-center justify-between mb-3">
                      <span className={cardLabelClass}>Vendas e instalações do dia</span>
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/10">
                        <ShoppingCart className="h-4 w-4 text-cyan-400" />
                      </div>
                    </div>

                    <div className="flex items-baseline gap-6 flex-wrap">
                      <div className="flex flex-col">
                        <span className="text-[11px] uppercase tracking-wide text-slate-400 flex items-center gap-1">
                          <ShoppingCart className="h-3 w-3" /> Vendas
                        </span>
                        <p className="text-4xl md:text-5xl font-bold leading-none text-cyan-400 drop-shadow-[0_0_12px_rgba(34,211,238,0.35)]">
                          {vendasDoDia}
                        </p>
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[11px] uppercase tracking-wide text-slate-400 flex items-center gap-1">
                          <Wrench className="h-3 w-3" /> Instalações
                        </span>
                        <p className="text-4xl md:text-5xl font-bold leading-none text-emerald-400 drop-shadow-[0_0_12px_rgba(52,211,153,0.35)]">
                          {instalacoesDoDia}
                        </p>
                      </div>
                    </div>

                    <p className={cardDescClass}>Totais consolidados do dia atual.</p>
                  </div>
                )}

                {loading ? (
                  <MetricSkeleton />
                ) : (
                  <div className={glassCardClass + " text-left animate-fade-in"}>
                    <div className="flex items-center justify-between mb-3">
                      <span className={cardLabelClass}>Vendas e instalações no período</span>
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/10">
                        <CalendarRange className="h-4 w-4 text-violet-400" />
                      </div>
                    </div>

                    <div className="flex items-baseline gap-6 flex-wrap">
                      <div className="flex flex-col">
                        <span className="text-[11px] uppercase tracking-wide text-slate-400 flex items-center gap-1">
                          <ShoppingCart className="h-3 w-3" /> Vendas
                        </span>
                        <p className="text-4xl md:text-5xl font-bold leading-none text-violet-400 drop-shadow-[0_0_12px_rgba(167,139,250,0.35)]">
                          {vendasPeriodo}
                        </p>
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[11px] uppercase tracking-wide text-slate-400 flex items-center gap-1">
                          <Wrench className="h-3 w-3" /> Instalações
                        </span>
                        <p className="text-4xl md:text-5xl font-bold leading-none text-pink-400 drop-shadow-[0_0_12px_rgba(244,114,182,0.35)]">
                          {instalacoesPeriodo}
                        </p>
                      </div>
                    </div>

                    <p className={cardDescClass}>Totais consolidados do mês atual.</p>
                  </div>
                )}
                </div>
              </div>
            </section>
            )}

            {/* Financeiro */}
            {user?.dashboardCards?.includes("kpis_financeiro") && (
            <section className="space-y-3">
              <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 md:p-5">
                <div className="flex items-center justify-between mb-4">
                  <h2 className={sectionTitleClass}>KPIs Financeiro</h2>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {(() => {
                    const projecao = 2016000;
                    const faturamento = 1273878.84;
                    const pct = Math.min(100, (faturamento / projecao) * 100);
                    const projecaoGastos = 1300000;
                    const gastosAtuais = 929904.38;
                    const pctGastos = Math.min(100, (gastosAtuais / projecaoGastos) * 100);
                    const fmt = (v: number) =>
                      v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
                    const gastosBarColor =
                      pctGastos >= 90 ? "bg-rose-400" : pctGastos >= 75 ? "bg-amber-400" : "bg-emerald-400";
                    const gastosTextColor =
                      pctGastos >= 90 ? "text-rose-400" : pctGastos >= 75 ? "text-amber-400" : "text-emerald-400";
                    const gastosGlow =
                      pctGastos >= 90
                        ? "drop-shadow-[0_0_12px_rgba(251,113,133,0.35)]"
                        : pctGastos >= 75
                        ? "drop-shadow-[0_0_12px_rgba(251,191,36,0.35)]"
                        : "drop-shadow-[0_0_12px_rgba(52,211,153,0.35)]";
                    return (
                      <>
                        <div className={glassCardClass + " text-left animate-fade-in"}>
                          <div className="flex items-center justify-between mb-3">
                            <span className={cardLabelClass}>Projeção de faturamento</span>
                            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/10">
                              <DollarSign className="h-4 w-4 text-emerald-400" />
                            </div>
                          </div>

                          <div className="flex flex-col gap-2">
                            <p className="text-xl md:text-2xl font-bold leading-tight text-emerald-400 drop-shadow-[0_0_12px_rgba(52,211,153,0.35)] whitespace-nowrap">
                              {fmt(projecao)}
                            </p>
                            <div className="flex items-baseline gap-2 flex-wrap">
                              <span className="text-[11px] uppercase tracking-wide text-slate-400">
                                Faturamento atual
                              </span>
                              <span className="text-lg font-semibold text-cyan-400 drop-shadow-[0_0_12px_rgba(34,211,238,0.35)]">
                                {fmt(faturamento)}
                              </span>
                              <span className="text-xs text-slate-400">({pct.toFixed(1)}%)</span>
                            </div>
                          </div>

                          <div className="mt-3 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-cyan-400 transition-all duration-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>

                          <p className={cardDescClass}>Progresso em relação à projeção do mês.</p>
                        </div>

                        <div className={glassCardClass + " text-left animate-fade-in"}>
                          <div className="flex items-center justify-between mb-3">
                            <span className={cardLabelClass}>Projeção de gastos</span>
                            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-500/10">
                              <DollarSign className="h-4 w-4 text-rose-400" />
                            </div>
                          </div>

                          <div className="flex flex-col gap-2">
                            <p className="text-xl md:text-2xl font-bold leading-tight text-rose-400 drop-shadow-[0_0_12px_rgba(251,113,133,0.35)] whitespace-nowrap">
                              {fmt(projecaoGastos)}
                            </p>
                            <div className="flex items-baseline gap-2 flex-wrap">
                              <span className="text-[11px] uppercase tracking-wide text-slate-400">
                                Gastos atualizados
                              </span>
                              <span className={`text-lg font-semibold ${gastosTextColor} ${gastosGlow}`}>
                                {fmt(gastosAtuais)}
                              </span>
                              <span className="text-xs text-slate-400">({pctGastos.toFixed(1)}%)</span>
                            </div>
                          </div>

                          <div className="mt-3 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${gastosBarColor}`}
                              style={{ width: `${pctGastos}%` }}
                            />
                          </div>

                          <p className={cardDescClass}>Consumo em relação ao teto de gastos do mês.</p>
                        </div>

                        {(() => {
                          const projecaoCanc = 500;
                          const pctCanc = Math.min(100, (cancelamentosAtual / projecaoCanc) * 100);
                          const cancBar =
                            pctCanc >= 90 ? "bg-rose-400" : pctCanc >= 75 ? "bg-amber-400" : "bg-emerald-400";
                          const cancText =
                            pctCanc >= 90 ? "text-rose-400" : pctCanc >= 75 ? "text-amber-400" : "text-emerald-400";
                          const cancGlow =
                            pctCanc >= 90
                              ? "drop-shadow-[0_0_12px_rgba(251,113,133,0.35)]"
                              : pctCanc >= 75
                              ? "drop-shadow-[0_0_12px_rgba(251,191,36,0.35)]"
                              : "drop-shadow-[0_0_12px_rgba(52,211,153,0.35)]";
                          return (
                            <div className={glassCardClass + " text-left animate-fade-in"}>
                              <div className="flex items-center justify-between mb-3">
                                <span className={cardLabelClass}>Projeção de cancelamentos</span>
                                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-500/10">
                                  <UserMinus className="h-4 w-4 text-orange-400" />
                                </div>
                              </div>

                              <div className="flex flex-col gap-2">
                                <p className="text-3xl md:text-4xl font-bold leading-tight text-orange-400 drop-shadow-[0_0_12px_rgba(251,146,60,0.35)]">
                                  {projecaoCanc}
                                </p>
                                <div className="flex items-baseline gap-2 flex-wrap">
                                  <span className="text-[11px] uppercase tracking-wide text-slate-400">
                                    Cancelamentos atuais
                                  </span>
                                  <span className={`text-lg font-semibold ${cancText} ${cancGlow}`}>
                                    {loadingCancelamentos ? "…" : cancelamentosAtual}
                                  </span>
                                  <span className="text-xs text-slate-400">({pctCanc.toFixed(1)}%)</span>
                                </div>
                              </div>

                              <div className="mt-3 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-500 ${cancBar}`}
                                  style={{ width: `${pctCanc}%` }}
                                />
                              </div>

                              <p className={cardDescClass}>Cancelamentos elegíveis no mês vs. teto.</p>
                            </div>
                          );
                        })()}
                      </>
                    );
                  })()}
                </div>
              </div>
            </section>
            )}

            {/* Notícias do mercado */}
            <section className="space-y-3">
              <NoticiasMercado />
            </section>
          </div>
        </div>
      </main>

      {/* Goal edit modal */}
      {goalModalOpen && (
        <>
          <div
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm animate-fade-in"
            onClick={() => setGoalModalOpen(false)}
          />
          <div className="fixed inset-x-4 top-1/2 -translate-y-1/2 md:inset-auto md:left-1/2 md:top-1/2 md:-translate-x-1/2 md:w-full md:max-w-sm z-50 rounded-2xl bg-[#050916] border border-white/10 shadow-[0_18px_45px_rgba(0,0,0,0.65)] p-5 animate-scale-in">
            <h3 className="text-sm font-semibold text-slate-100 mb-1">Editar meta do mês</h3>
            <p className="text-xs text-slate-400 mb-4">
              Defina o número de instalações alvo para este mês.
            </p>
            <input
              type="number"
              min={0}
              value={goalInputValue}
              onChange={(e) => setGoalInputValue(e.target.value)}
              className="w-full rounded-lg bg-slate-900/80 border border-white/10 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-1 focus:ring-cyan-400"
              placeholder="Ex: 200"
              autoFocus
            />
            <div className="flex gap-2 justify-end mt-4">
              <button
                onClick={() => setGoalModalOpen(false)}
                className="rounded-lg px-3 py-1.5 text-xs text-slate-300 hover:bg-white/5 transition"
              >
                Cancelar
              </button>
              <button
                onClick={handleSaveGoal}
                disabled={upsertGoal.isPending}
                className="rounded-lg bg-cyan-500/20 border border-cyan-400/40 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/30 transition disabled:opacity-60"
              >
                {upsertGoal.isPending ? "Salvando..." : "Salvar"}
              </button>
            </div>
          </div>
        </>
      )}

      {/* Liquidez goal modal */}
      {liqModalOpen && (
        <>
          <div
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm animate-fade-in"
            onClick={() => setLiqModalOpen(false)}
          />
          <div className="fixed inset-x-4 top-1/2 -translate-y-1/2 md:inset-auto md:left-1/2 md:top-1/2 md:-translate-x-1/2 md:w-full md:max-w-sm z-50 rounded-2xl bg-[#050916] border border-white/10 shadow-[0_18px_45px_rgba(0,0,0,0.65)] p-5 animate-scale-in">
            <h3 className="text-sm font-semibold text-slate-100 mb-1">Editar meta de liquidez</h3>
            <p className="text-xs text-slate-400 mb-4">
              Instalações no período menos cancelamentos atuais.
            </p>
            <input
              type="number"
              min={0}
              value={liqInputValue}
              onChange={(e) => setLiqInputValue(e.target.value)}
              className="w-full rounded-lg bg-slate-900/80 border border-white/10 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-400"
              placeholder="Ex: 150"
              autoFocus
            />
            <div className="flex gap-2 justify-end mt-4">
              <button
                onClick={() => setLiqModalOpen(false)}
                className="rounded-lg px-3 py-1.5 text-xs text-slate-300 hover:bg-white/5 transition"
              >
                Cancelar
              </button>
              <button
                onClick={handleSaveLiquidez}
                disabled={upsertLiquidez.isPending}
                className="rounded-lg bg-sky-500/20 border border-sky-400/40 px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-500/30 transition disabled:opacity-60"
              >
                {upsertLiquidez.isPending ? "Salvando..." : "Salvar"}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default Dashboard;
