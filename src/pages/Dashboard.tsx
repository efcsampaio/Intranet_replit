import { useState } from "react";
import { format, startOfMonth, endOfMonth } from "date-fns";
import { Target, Pencil, ShoppingCart, Wrench, CalendarRange, Droplet, Wallet } from "lucide-react";
import KpisFinanceiroCards from "@/components/Financeiro/KpisFinanceiroCards";
import { toast } from "sonner";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import AnnouncementTicker from "@/components/AnnouncementTicker";
import { MetricSkeleton } from "@/components/Skeletons";
import { useAuth } from "@/contexts/AuthContext";
import { useActiveAnnouncement } from "@/hooks/useAnnouncement";
import { useAnnouncementTitle } from "@/hooks/useAnnouncementTitle";
import { useComercialDashboardFast } from "@/hooks/useComercialDashboardFast";
import { useComercialDashboard } from "@/hooks/useComercialDashboard";
import { useQueryClient } from "@tanstack/react-query";
import { useCancelamentosMes } from "@/hooks/useCancelamentosMes";
import NoticiasMercado from "@/components/NoticiasMercado";
import { useUpsertSalesGoal } from "@/hooks/useSalesGoals";
import { useLiquidezGoal, useUpsertLiquidezGoal } from "@/hooks/useLiquidezGoal";
import { useProjecaoFaturamento } from "@/hooks/useProjecaoFaturamento";
import { useGastosMes } from "@/hooks/useGastosMes";
import { useRecebimentosMes } from "@/hooks/useRecebimentosMes";
import {
  glassCardClass,
  pageBgClass,
  cardLabelClass,
  cardValueClass,
  cardDescClass,
  sectionTitleClass,
  progressTrackClass,
  progressFillClass,
  modalBackdropClass,
  modalPanelClass,
  primaryButtonClass,
  secondaryButtonClass,
  filterInputClass,
} from "@/lib/theme";
import ModalHint from "@/components/ModalHint";
import ModalCloseButton from "@/components/ModalCloseButton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import HistoricoTab from "@/components/Dashboard/HistoricoTab";

const Dashboard = () => {
  const { user } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { data: activeAnnouncement } = useActiveAnnouncement();
  useAnnouncementTitle(activeAnnouncement ?? null);

  const today = new Date();
  const startDate = format(startOfMonth(today), "yyyy-MM-dd");
  const endDate = format(endOfMonth(today), "yyyy-MM-dd");

  const legacyResult = useComercialDashboard({
    startDate,
    endDate,
    rankingStartDate: startDate,
    rankingEndDate: format(today, "yyyy-MM-dd"),
    currentUserId: user?.ixcFuncionarioId ?? null,
    role: user?.role ?? null,
  });
  const fastResult = useComercialDashboardFast({
    startDate,
    endDate,
    rankingStartDate: startDate,
    rankingEndDate: format(today, "yyyy-MM-dd"),
    currentUserId: user?.ixcFuncionarioId ?? null,
    role: user?.role ?? null,
  }, legacyResult.data as Record<string, unknown> | undefined);
  const data = fastResult.data ?? legacyResult.data;
  const loading = fastResult.loading && !legacyResult.data;

  const metaMes = (data?.metaMes as number | undefined) ?? 0;
  const instalacoesPeriodo = (data?.instalacoesNoPeriodoCount as number | undefined) ?? 0;
  const percentual = metaMes > 0 ? (instalacoesPeriodo / metaMes) * 100 : 0;
  const percentualBar = Math.min(100, Math.max(0, percentual));
  const canEditGoal = Boolean(data?.canEditGoal);
  const vendasDoDia = (data?.vendasDoDiaCount as number | undefined) ?? 0;
  const instalacoesDoDia = (data?.instalacoesDoDiaCount as number | undefined) ?? 0;
  const vendasPeriodo = (data?.vendasPeriodoNovoCount as number | undefined) ?? (data?.vendasNoPeriodoCount as number | undefined) ?? 0;

  const { data: cancelamentosAtual, isLoading: loadingCancelamentos } = useCancelamentosMes({
    startDate,
    endDate,
  });
  const cancelamentosCount = cancelamentosAtual?.count ?? 0;

  const upsertGoal = useUpsertSalesGoal();
  const queryClient = useQueryClient();
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [goalInputValue, setGoalInputValue] = useState("");

  const [refYear, refMonth] = endDate.split("-").map(Number);
  const { data: liquidezGoalRow } = useLiquidezGoal(refYear, refMonth);
  const { data: projecaoFinanceiraRow } = useProjecaoFaturamento(refYear, refMonth);
  const { data: gastosMes } = useGastosMes({ startDate, endDate: format(today, "yyyy-MM-dd") });
  const metaLiquidez = Number(liquidezGoalRow?.goal_value ?? 0);
  const upsertLiquidez = useUpsertLiquidezGoal();
  const [liqModalOpen, setLiqModalOpen] = useState(false);
  const [liqInputValue, setLiqInputValue] = useState("");
  const liquidezAtual = instalacoesPeriodo - cancelamentosCount;
  const pctLiquidez = metaLiquidez > 0 ? (liquidezAtual / metaLiquidez) * 100 : 0;
  const pctLiquidezBar = Math.min(100, Math.max(0, pctLiquidez));

  // Meta Financeira (mesmo cálculo do card "Projeção de gastos" da seção Financeiro)
  // Teto = 70% da projeção de faturamento; no último dia do mês, se faturamento real < projeção, usa 70% do real.
  const { data: recebimentosGlobal } = useRecebimentosMes({ startDate, endDate });
  const projF1G = Number((projecaoFinanceiraRow as any)?.projecao_filial_1 ?? 0);
  const projF9G = Number((projecaoFinanceiraRow as any)?.projecao_filial_9 ?? 0);
  const projF10G = Number((projecaoFinanceiraRow as any)?.projecao_filial_10 ?? 0);
  const somaFiliaisG = projF1G + projF9G + projF10G;
  const projecaoFaturamentoGlobal = somaFiliaisG > 0 ? somaFiliaisG : Number((projecaoFinanceiraRow as any)?.projecao_faturamento ?? 0);
  const faturamentoRealGlobal = Number(recebimentosGlobal?.totalRecebido ?? 0);
  const ultimoDiaMesG = endOfMonth(today).getDate();
  const isUltimoDiaG = today.getDate() === ultimoDiaMesG;
  const baseTetoG = isUltimoDiaG && faturamentoRealGlobal < projecaoFaturamentoGlobal ? faturamentoRealGlobal : projecaoFaturamentoGlobal;
  const projecaoGastosGlobal = baseTetoG * 0.7;
  const gastosAtuaisGlobal = gastosMes?.totalPago ?? 0;
  const pctMetaFinanceira = projecaoGastosGlobal > 0 ? (gastosAtuaisGlobal / projecaoGastosGlobal) * 100 : 0;
  const pctMetaFinanceiraBar = Math.min(100, Math.max(0, pctMetaFinanceira));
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

  return (
    <div className={pageBgClass}>
      <DashboardHeader onMenuToggle={() => setSidebarOpen(!sidebarOpen)} />
      <DashboardSidebar
        mobileOpen={sidebarOpen}
        onMobileClose={() => setSidebarOpen(false)}
        onNavigate={(url) => window.open(url, "_blank", "noopener,noreferrer")}
      />
      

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

            <Tabs defaultValue="atual" className="w-full">
              <TabsList className="bg-white/[0.04] border border-white/10">
                <TabsTrigger value="atual">Atual</TabsTrigger>
                {user?.permissions?.includes("historico") && !user?.hiddenTabs?.dashboard?.includes("historico") && (
                  <TabsTrigger value="historico">Histórico</TabsTrigger>
                )}
              </TabsList>

              <TabsContent value="atual" className="space-y-6 md:space-y-8 mt-6">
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
                    className={glassCardClass + " group text-left animate-fade-in"}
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
                      <div className={`mt-3 ${progressTrackClass}`}>
                        <div
                          className={`${progressFillClass} from-sky-400 to-cyan-400 text-sky-400`}
                          style={{ width: `${pctLiquidezBar}%` }}
                        />
                      </div>
                    ) : (
                      <p className={cardDescClass}>Defina a meta de liquidez para acompanhar.</p>
                    )}

                    <p className={cardDescClass + " flex items-center gap-1"}>
                      {canEditGoal ? (
                        <>
                          <Pencil className="h-3 w-3" />
                          Instalações ({instalacoesPeriodo}) − Cancelamentos ({loadingCancelamentos ? "…" : cancelamentosCount})
                        </>
                      ) : (
                        <>Instalações ({instalacoesPeriodo}) − Cancelamentos ({loadingCancelamentos ? "…" : cancelamentosCount})</>
                      )}
                    </p>
                    {canEditGoal && <ModalHint label="Clique para ajustar meta" />}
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

                    <div className={`mt-3 ${progressTrackClass}`}>
                      <div
                        className={`${progressFillClass} ${finBarColor} text-emerald-400`}
                        style={{ width: `${pctMetaFinanceiraBar}%` }}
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
                    className={glassCardClass + " group text-left animate-fade-in"}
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
                      <div className={`mt-3 ${progressTrackClass}`}>
                        <div
                          className={`${progressFillClass} from-emerald-400 to-cyan-400 text-emerald-400`}
                          style={{ width: `${percentualBar}%` }}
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
                    {canEditGoal && <ModalHint label="Clique para ajustar meta" />}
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

                    <div className="flex items-baseline gap-8 flex-wrap">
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

                    <p className={cardDescClass}>Vendas e contratos ativados hoje.</p>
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
                <KpisFinanceiroCards
                  cancelamentosAtual={cancelamentosAtual}
                  loadingCancelamentos={loadingCancelamentos}
                />
              </div>
            </section>
            )}

            {/* Notícias do mercado */}
            <section className="space-y-3">
              <NoticiasMercado />
            </section>
              </TabsContent>

              <TabsContent value="historico" className="mt-6">
                <HistoricoTab />
              </TabsContent>
            </Tabs>
          </div>
        </div>
      </main>

      {/* Goal edit modal */}
      {goalModalOpen && (
        <>
          <div
            className={modalBackdropClass}
            onClick={() => setGoalModalOpen(false)}
          />
          <div className={`fixed inset-x-4 top-1/2 -translate-y-1/2 md:inset-auto md:left-1/2 md:top-1/2 md:-translate-x-1/2 md:w-full md:max-w-sm z-50 ${modalPanelClass}`}>
            <div className="mb-1 flex items-start justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-100">Editar meta do mês</h3>
              <ModalCloseButton onClick={() => setGoalModalOpen(false)} />
            </div>
            <p className="text-xs text-slate-400 mb-4">
              Defina o número de instalações alvo para este mês.
            </p>
            <input
              type="number"
              min={0}
              value={goalInputValue}
              onChange={(e) => setGoalInputValue(e.target.value)}
              className={filterInputClass + " w-full py-2 text-sm"}
              placeholder="Ex: 200"
              autoFocus
            />
            <div className="flex gap-2 justify-end mt-4">
              <button
                onClick={() => setGoalModalOpen(false)}
                className={secondaryButtonClass + " px-3 py-1.5 text-xs"}
              >
                Cancelar
              </button>
              <button
                onClick={handleSaveGoal}
                disabled={upsertGoal.isPending}
                className={primaryButtonClass + " px-3 py-1.5 text-xs"}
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
            className={modalBackdropClass}
            onClick={() => setLiqModalOpen(false)}
          />
          <div className={`fixed inset-x-4 top-1/2 -translate-y-1/2 md:inset-auto md:left-1/2 md:top-1/2 md:-translate-x-1/2 md:w-full md:max-w-sm z-50 ${modalPanelClass}`}>
            <div className="mb-1 flex items-start justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-100">Editar meta de liquidez</h3>
              <ModalCloseButton onClick={() => setLiqModalOpen(false)} />
            </div>
            <p className="text-xs text-slate-400 mb-4">
              Instalações no período menos cancelamentos atuais.
            </p>
            <input
              type="number"
              min={0}
              value={liqInputValue}
              onChange={(e) => setLiqInputValue(e.target.value)}
              className={filterInputClass + " w-full py-2 text-sm"}
              placeholder="Ex: 150"
              autoFocus
            />
            <div className="flex gap-2 justify-end mt-4">
              <button
                onClick={() => setLiqModalOpen(false)}
                className={secondaryButtonClass + " px-3 py-1.5 text-xs"}
              >
                Cancelar
              </button>
              <button
                onClick={handleSaveLiquidez}
                disabled={upsertLiquidez.isPending}
                className={primaryButtonClass + " px-3 py-1.5 text-xs"}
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
