import { useState } from "react";
import { format, startOfMonth } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Target, TrendingUp, Users, AlertCircle, Trophy, ExternalLink, ShoppingCart, X } from "lucide-react";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import { useAuth } from "@/contexts/AuthContext";
import { useComercialDashboard } from "@/hooks/useComercialDashboard";
import { useUpsertSalesGoal } from "@/hooks/useSalesGoals";
import { MetricSkeleton } from "@/components/Skeletons";
import { toast } from "sonner";

const DashboardComercial = () => {
  const { user } = useAuth();
  const role = user?.role ?? null;
  const currentUserId = user?.ixcFuncionarioId ?? null;

  const [sidebarOpen, setSidebarOpen] = useState(false);

  const today = new Date();
  const [startDate, setStartDate] = useState(format(startOfMonth(today), "yyyy-MM-dd"));
  const [endDate, setEndDate] = useState(format(today, "yyyy-MM-dd"));

  const [rankingStartDate, setRankingStartDate] = useState(format(startOfMonth(today), "yyyy-MM-dd"));
  const [rankingEndDate, setRankingEndDate] = useState(format(today, "yyyy-MM-dd"));

  const todayStr = format(today, "yyyy-MM-dd");

  const { data, loading, error } = useComercialDashboard({
    startDate,
    endDate,
    rankingStartDate,
    rankingEndDate,
    currentUserId,
    role,
  });

  const upsertGoal = useUpsertSalesGoal();

  // Goal modal state
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [goalInputValue, setGoalInputValue] = useState("");

  // Vendas do dia modal
  const [showVendasDia, setShowVendasDia] = useState(false);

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

  const roleLabel = role === "admin"
    ? "Supervisor"
    : role === "financeiro" || role === "rh"
      ? "Backoffice"
      : role === "comercial"
        ? "Vendedor"
        : role ?? "";

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950">
      <DashboardHeader onMenuToggle={() => setSidebarOpen(!sidebarOpen)} />
      <DashboardSidebar
        mobileOpen={sidebarOpen}
        onMobileClose={() => setSidebarOpen(false)}
        onNavigate={(url) => window.open(url, "_blank", "noopener,noreferrer")}
      />

      <main className="md:ml-2 pt-16 min-h-screen">
        <div className="p-4 md:p-6">
          <div className="max-w-6xl mx-auto space-y-6 md:space-y-8">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 animate-fade-in">
              <div>
                <h1 className="text-xl md:text-2xl font-bold text-primary-foreground">
                  Painel Comercial
                </h1>
                <p className="text-sm text-muted-foreground mt-1 flex items-center gap-2">
                  Visão geral de metas e vendas — Olá, {firstName}!
                  {roleLabel && (
                    <span className="text-[10px] uppercase tracking-wide border border-white/10 rounded px-1.5 py-0.5 text-muted-foreground">
                      {roleLabel}
                    </span>
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <label className="text-xs text-muted-foreground">De</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="bg-white/5 border border-white/10 rounded-md px-3 py-1.5 text-sm text-primary-foreground focus:outline-none focus:ring-2 focus:ring-k2-cyan/50"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <label className="text-xs text-muted-foreground">Até</label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="bg-white/5 border border-white/10 rounded-md px-3 py-1.5 text-sm text-primary-foreground focus:outline-none focus:ring-2 focus:ring-k2-cyan/50"
                  />
                </div>
                <button
                  onClick={() => {
                    setStartDate(format(startOfMonth(today), "yyyy-MM-dd"));
                    setEndDate(format(today, "yyyy-MM-dd"));
                  }}
                  className="text-xs text-muted-foreground hover:text-primary-foreground border border-white/10 rounded-md px-3 py-1.5 transition-colors hover:bg-white/5"
                >
                  Mês atual
                </button>
              </div>
            </div>

            {/* Error banner */}
            {error && (
              <div className="flex items-center gap-3 rounded-lg bg-destructive/10 border border-destructive/20 p-4 animate-fade-in">
                <AlertCircle className="h-5 w-5 text-destructive shrink-0" />
                <div>
                  <p className="text-sm font-medium text-destructive">Erro ao carregar dados</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Verifique sua conexão ou tente novamente.</p>
                </div>
              </div>
            )}

            {/* Quick links */}
            <div className="flex gap-3 flex-wrap animate-fade-in">
              {[
                { title: "IXC", link: "https://sistemak2.com.br/adm.php" },
                { title: "Fiberschool", link: "https://k2network.cademi.com.br/auth/login" },
              ].map((atalho) => (
                <a
                  key={atalho.title}
                  href={atalho.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary-foreground border border-white/10 rounded-md px-3 py-1.5 hover:bg-white/5 transition-colors"
                >
                  <ExternalLink className="h-3 w-3" />
                  {atalho.title}
                </a>
              ))}
            </div>

            {/* 1ª fileira: Meta do mês e % da meta atingida */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
              {loading ? (
                <>
                  <MetricSkeleton />
                  <MetricSkeleton />
                </>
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
                    className="rounded-xl bg-white/5 border border-white/10 p-5 md:p-6 text-left hover:shadow-xl hover:border-k2-cyan/40 hover:bg-white/10 transition-all duration-300 backdrop-blur animate-fade-in"
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-sm font-medium text-muted-foreground">Meta do mês</span>
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-k2-orange/10">
                        <Target className="h-5 w-5 text-k2-orange" />
                      </div>
                    </div>
                    <p className="text-3xl font-bold text-primary-foreground">{data?.metaMes ?? 0}</p>
                    <p className="text-sm mt-1 text-muted-foreground">
                      {data?.canEditGoal ? "Clique para ajustar" : "Meta global do time"}
                    </p>
                  </button>

                  {/* % da meta */}
                  <div className="rounded-xl bg-white/5 border border-white/10 p-5 md:p-6 hover:shadow-xl hover:border-k2-cyan/40 hover:bg-white/10 transition-all duration-300 backdrop-blur animate-fade-in">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-sm font-medium text-muted-foreground">% da meta atingida</span>
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/10">
                        <Trophy className="h-5 w-5 text-emerald-500" />
                      </div>
                    </div>
                    <p className="text-3xl font-bold text-primary-foreground">
                      {data?.percentualMeta ? `${data.percentualMeta.toFixed(1)}%` : "0%"}
                    </p>
                    {data?.metaMes ? (
                      <div className="mt-3 h-2 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-k2-cyan to-emerald-500 transition-all duration-700"
                          style={{ width: `${Math.min(100, data.percentualMeta)}%` }}
                        />
                      </div>
                    ) : (
                      <p className="text-sm mt-1 text-muted-foreground">
                        Defina uma meta para acompanhar o progresso.
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* 2ª fileira: Vendas do dia e Instalações do dia */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6 mt-4">
              {loading ? (
                <>
                  <MetricSkeleton />
                  <MetricSkeleton />
                </>
              ) : (
                <>
                  {/* Vendas do dia */}
                  <button
                    onClick={() => {
                      if ((data?.vendasDoDiaCount ?? 0) === 0) return;
                      setShowVendasDia(true);
                    }}
                    className="rounded-xl bg-white/5 border border-white/10 p-5 md:p-6 text-left hover:shadow-xl hover:border-k2-cyan/40 hover:bg-white/10 transition-all duration-300 backdrop-blur animate-fade-in"
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-sm font-medium text-muted-foreground">Vendas do dia</span>
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-k2-blue-accent/10">
                        <ShoppingCart className="h-5 w-5 text-k2-blue-accent" />
                      </div>
                    </div>
                    <p className="text-3xl font-bold text-primary-foreground">
                      {data?.vendasDoDiaCount ?? 0}
                    </p>
                    <p className="text-sm mt-1 text-muted-foreground">
                      Pré-contratos de hoje
                    </p>
                  </button>

                  {/* Instalações do dia */}
                  <div className="rounded-xl bg-white/5 border border-white/10 p-5 md:p-6 hover:shadow-xl hover:border-k2-cyan/40 hover:bg-white/10 transition-all duration-300 backdrop-blur animate-fade-in">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-sm font-medium text-muted-foreground">Instalações do dia</span>
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-k2-cyan/10">
                        <TrendingUp className="h-5 w-5 text-k2-cyan" />
                      </div>
                    </div>
                    <p className="text-3xl font-bold text-primary-foreground">
                      {data?.instalacoesDoDiaCount ?? 0}
                    </p>
                    <p className="text-sm mt-1 text-muted-foreground">
                      Contratos ativados hoje
                    </p>
                  </div>
                </>
              )}
            </div>

            {/* 3ª fileira: Vendas no período e Instalações no período */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6 mt-4">
              {loading ? (
                <>
                  <MetricSkeleton />
                  <MetricSkeleton />
                </>
              ) : (
                <>
                  {/* Vendas no período */}
                  <div className="rounded-xl bg-white/5 border border-white/10 p-5 md:p-6 hover:shadow-xl hover:border-k2-cyan/40 hover:bg-white/10 transition-all duration-300 backdrop-blur animate-fade-in">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-sm font-medium text-muted-foreground">Vendas no período</span>
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-k2-orange/10">
                        <ShoppingCart className="h-5 w-5 text-k2-orange" />
                      </div>
                    </div>
                    <p className="text-3xl font-bold text-primary-foreground">
                      {data?.vendasNoPeriodoCount ?? 0}
                    </p>
                    <p className="text-sm mt-1 text-muted-foreground">
                      Pré-contratos de {startDate} a {endDate}
                    </p>
                  </div>

                  {/* Instalações no período */}
                  <div className="rounded-xl bg-white/5 border border-white/10 p-5 md:p-6 hover:shadow-xl hover:border-k2-cyan/40 hover:bg-white/10 transition-all duration-300 backdrop-blur animate-fade-in">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-sm font-medium text-muted-foreground">Instalações no período</span>
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-k2-cyan/10">
                        <TrendingUp className="h-5 w-5 text-k2-cyan" />
                      </div>
                    </div>
                    <p className="text-3xl font-bold text-primary-foreground">
                      {data?.totalVendas ?? 0}
                    </p>
                    <p className="text-sm mt-1 text-muted-foreground">
                      Contratos ativados de {startDate} a {endDate}
                    </p>
                  </div>
                </>
              )}
            </div>

            {/* Ranking de vendedores */}
            <div className="rounded-xl bg-white/5 border border-white/10 backdrop-blur animate-fade-in" style={{ animationDelay: "0.3s" }}>
              <div className="p-5 md:p-6 border-b border-white/10">
                <div className="flex items-center gap-2">
                  <Users className="h-5 w-5 text-k2-blue-accent" />
                  <h2 className="text-lg font-bold text-primary-foreground">Ranking de Vendedores</h2>
                </div>
              </div>
              <div className="divide-y divide-white/5">
                {loading ? (
                  <div className="p-5 md:p-6">
                    <div className="space-y-3">
                      {[1, 2, 3].map((i) => (
                        <div key={i} className="h-10 bg-white/5 rounded-lg animate-pulse" />
                      ))}
                    </div>
                  </div>
                ) : (data?.rankingVendedores ?? []).length > 0 ? (
                  (data?.rankingVendedores ?? []).map((item, index) => (
                    <div key={item.sellerId} className="flex items-center justify-between px-5 md:px-6 py-3 hover:bg-white/5 transition-colors">
                      <div className="flex items-center gap-3">
                        <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                          index === 0 ? "bg-yellow-500/20 text-yellow-400" :
                          index === 1 ? "bg-gray-400/20 text-gray-300" :
                          index === 2 ? "bg-orange-500/20 text-orange-400" :
                          "bg-white/10 text-muted-foreground"
                        }`}>
                          {index + 1}
                        </span>
                        <span className="text-sm font-medium text-primary-foreground">{item.sellerName}</span>
                      </div>
                      <span className="text-sm font-bold text-k2-cyan">{item.totalSales} vendas</span>
                    </div>
                  ))
                ) : (
                  <div className="p-5 md:p-6 text-center">
                    <p className="text-sm text-muted-foreground">Nenhuma venda encontrada no período selecionado.</p>
                  </div>
                )}
              </div>
            </div>

            {/* Ranking Backoffice — Vendas do dia */}
            <div className="rounded-xl bg-white/5 border border-white/10 backdrop-blur animate-fade-in" style={{ animationDelay: "0.35s" }}>
              <div className="p-5 md:p-6 border-b border-white/10">
                <div className="flex items-center gap-2">
                  <Users className="h-5 w-5 text-k2-orange" />
                  <h2 className="text-lg font-bold text-primary-foreground">Ranking Backoffice — Vendas do dia</h2>
                </div>
              </div>
              <div className="divide-y divide-white/5">
                {loading ? (
                  <div className="p-5 md:p-6">
                    <div className="space-y-3">
                      {[1, 2, 3].map((i) => (
                        <div key={i} className="h-10 bg-white/5 rounded-lg animate-pulse" />
                      ))}
                    </div>
                  </div>
                ) : (data?.rankingBackofficeVendasDia ?? []).length > 0 ? (
                  (data?.rankingBackofficeVendasDia ?? []).map((item, index) => (
                    <div key={item.sellerId} className="flex items-center justify-between px-5 md:px-6 py-3 hover:bg-white/5 transition-colors">
                      <div className="flex items-center gap-3">
                        <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                          index === 0 ? "bg-yellow-500/20 text-yellow-400" :
                          index === 1 ? "bg-gray-400/20 text-gray-300" :
                          index === 2 ? "bg-orange-500/20 text-orange-400" :
                          "bg-white/10 text-muted-foreground"
                        }`}>
                          {index + 1}
                        </span>
                        <span className="text-sm font-medium text-primary-foreground">{item.sellerName}</span>
                      </div>
                      <span className="text-sm font-bold text-k2-orange">{item.totalSales} vendas</span>
                    </div>
                  ))
                ) : (
                  <div className="p-5 md:p-6 text-center">
                    <p className="text-sm text-muted-foreground">Nenhuma venda de backoffice hoje.</p>
                  </div>
                )}
              </div>
            </div>

            {/* Ranking Vendedores de ativação — Vendas do dia */}
            <div className="rounded-xl bg-white/5 border border-white/10 backdrop-blur animate-fade-in" style={{ animationDelay: "0.4s" }}>
              <div className="p-5 md:p-6 border-b border-white/10">
                <div className="flex items-center gap-2">
                  <Trophy className="h-5 w-5 text-emerald-500" />
                  <h2 className="text-lg font-bold text-primary-foreground">Ranking Vendedores de Ativação — Vendas do dia</h2>
                </div>
              </div>
              <div className="divide-y divide-white/5">
                {loading ? (
                  <div className="p-5 md:p-6">
                    <div className="space-y-3">
                      {[1, 2, 3].map((i) => (
                        <div key={i} className="h-10 bg-white/5 rounded-lg animate-pulse" />
                      ))}
                    </div>
                  </div>
                ) : (data?.rankingVendedoresAtivacaoVendasDia ?? []).length > 0 ? (
                  (data?.rankingVendedoresAtivacaoVendasDia ?? []).map((item, index) => (
                    <div key={item.sellerId} className="flex items-center justify-between px-5 md:px-6 py-3 hover:bg-white/5 transition-colors">
                      <div className="flex items-center gap-3">
                        <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                          index === 0 ? "bg-yellow-500/20 text-yellow-400" :
                          index === 1 ? "bg-gray-400/20 text-gray-300" :
                          index === 2 ? "bg-orange-500/20 text-orange-400" :
                          "bg-white/10 text-muted-foreground"
                        }`}>
                          {index + 1}
                        </span>
                        <span className="text-sm font-medium text-primary-foreground">{item.sellerName}</span>
                      </div>
                      <span className="text-sm font-bold text-emerald-500">{item.totalSales} vendas</span>
                    </div>
                  ))
                ) : (
                  <div className="p-5 md:p-6 text-center">
                    <p className="text-sm text-muted-foreground">Nenhuma venda de ativação hoje.</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Goal modal */}
      {goalModalOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="bg-card border border-border rounded-xl p-6 w-full max-w-sm shadow-2xl">
            <h2 className="text-base font-semibold text-card-foreground mb-1">
              Meta de vendas — {format(new Date(endDate + "T12:00:00"), "MMMM yyyy", { locale: ptBR })}
            </h2>
            <p className="text-xs text-muted-foreground mb-4">
              Defina a quantidade de contratos a ativar neste mês.
            </p>
            <input
              type="number"
              min={0}
              value={goalInputValue}
              onChange={(e) => setGoalInputValue(e.target.value)}
              placeholder="Ex: 200"
              className="w-full bg-white/5 border border-white/10 rounded-md px-3 py-2 text-sm text-card-foreground mb-4 focus:outline-none focus:ring-2 focus:ring-k2-cyan/50"
              autoFocus
            />
            <div className="flex gap-2 justify-end">
              <button
                onClick={() => setGoalModalOpen(false)}
                className="px-4 py-2 text-sm text-muted-foreground hover:text-card-foreground border border-border rounded-md hover:bg-white/5 transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={handleSaveGoal}
                disabled={upsertGoal.isPending}
                className="px-4 py-2 text-sm font-medium bg-k2-cyan text-slate-950 rounded-md hover:bg-k2-cyan/90 transition-colors disabled:opacity-50"
              >
                {upsertGoal.isPending ? "Salvando..." : "Salvar meta"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Vendas do dia modal */}
      {showVendasDia && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="bg-card border border-border rounded-xl p-6 w-full max-w-lg shadow-2xl max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold text-card-foreground">
                  Vendas do dia — pré-contratos de hoje
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {data?.vendasDoDiaCount ?? 0} pré-contrato(s) hoje
                </p>
              </div>
              <button
                onClick={() => setShowVendasDia(false)}
                className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:text-card-foreground hover:bg-white/5 transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {(data?.vendasDoDia ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground py-4 text-center">Nenhum pré-contrato cadastrado hoje.</p>
            ) : (
              <div className="space-y-3">
                {(data?.vendasDoDia ?? []).map((c) => (
                  <div key={c.id} className="rounded-lg bg-white/5 border border-white/10 p-3">
                    <p className="text-sm font-medium text-card-foreground">
                      Contrato #{c.id} — {c.contrato || "Sem plano"}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Cliente #{c.id_cliente} • Vendedor #{c.id_vendedor || c.id_vendedor_ativ || "—"}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Data base: {c.data?.substring(0, 10) || "—"}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default DashboardComercial;
