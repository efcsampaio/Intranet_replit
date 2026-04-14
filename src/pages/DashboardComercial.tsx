import { useState } from "react";
import { format, startOfMonth } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Target, TrendingUp, Users, AlertCircle, Trophy, ExternalLink, ShoppingCart, CheckCircle, X } from "lucide-react";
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

  const { data, loading, error } = useComercialDashboard({
    startDate,
    endDate,
    rankingStartDate,
    rankingEndDate,
    currentUserId,
    role,
  });

  const upsertGoal = useUpsertSalesGoal();

  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [goalInputValue, setGoalInputValue] = useState("");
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

      <main className="pt-16 min-h-screen">
        <div className="p-6 space-y-8">
          <div className="max-w-6xl mx-auto space-y-8">
            {/* Header */}
            <div className="animate-fade-in">
              <h1 className="text-2xl font-bold text-foreground">Painel Comercial</h1>
              <div className="flex items-center gap-2 mt-1">
                <p className="text-sm text-muted-foreground">
                  Olá, {firstName}! Confira suas metas e vendas
                </p>
                {roleLabel && (
                  <span className="inline-flex items-center rounded-md bg-k2-cyan/10 px-2 py-1 text-xs font-medium text-k2-cyan border border-k2-cyan/20">
                    {roleLabel}
                  </span>
                )}
              </div>
            </div>

            {/* Error banner */}
            {error && (
              <div className="flex items-center gap-3 rounded-lg bg-destructive/10 border border-destructive/20 p-4 animate-fade-in">
                <AlertCircle className="h-5 w-5 text-destructive flex-shrink-0" />
                <div>
                  <p className="text-sm font-medium text-destructive">Erro ao carregar dados</p>
                  <p className="text-xs text-destructive/80 mt-1">Verifique sua conexão ou tente novamente.</p>
                </div>
              </div>
            )}

            {/* Quick links */}
            <div className="flex gap-3 flex-wrap animate-fade-in" style={{ animationDelay: "0.1s" }}>
              {[
                { title: "IXC", link: "https://sistemak2.com.br/adm.php" },
                { title: "Fiberschool", link: "https://k2network.cademi.com.br/auth/login" },
              ].map((atalho) => (
                <button
                  key={atalho.title}
                  onClick={() => window.open(atalho.link, "_blank", "noopener,noreferrer")}
                  className="flex items-center gap-2 rounded-lg bg-k2-mid hover:bg-k2-light px-4 py-2 text-sm font-medium text-primary-foreground transition-all duration-300 hover:scale-105 hover:shadow-lg"
                >
                  <ExternalLink className="h-4 w-4" />
                  {atalho.title}
                </button>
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
                    className="rounded-xl bg-card border border-border p-6 shadow-md text-left hover:shadow-xl hover:scale-105 transition-all duration-300 cursor-pointer animate-fade-in"
                    style={{ animationDelay: "0.1s" }}
                  >
                    <div className="flex items-center justify-between mb-4">
                      <span className="text-sm font-medium text-muted-foreground">Meta do mês</span>
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-k2-blue-accent/10">
                        <Target className="h-5 w-5 text-k2-blue-accent" />
                      </div>
                    </div>
                    <p className="text-3xl font-bold text-card-foreground">{data?.metaMes ?? 0}</p>
                    <p className="text-sm mt-1 text-muted-foreground">
                      {data?.canEditGoal ? "Clique para ajustar" : "Meta global do time"}
                    </p>
                  </button>

                  {/* % da meta */}
                  <div
                    className="rounded-xl bg-card border border-border p-6 shadow-md hover:shadow-xl hover:scale-105 transition-all duration-300 animate-fade-in"
                    style={{ animationDelay: "0.2s" }}
                  >
                    <div className="flex items-center justify-between mb-4">
                      <span className="text-sm font-medium text-muted-foreground">% da meta atingida</span>
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-k2-cyan/10">
                        <TrendingUp className="h-5 w-5 text-k2-cyan" />
                      </div>
                    </div>
                    <div className="flex items-baseline gap-2">
                      <p className="text-3xl font-bold text-card-foreground">
                        {data?.percentualMeta ? `${data.percentualMeta.toFixed(1)}%` : "0%"}
                      </p>
                      <span className="text-sm font-medium text-muted-foreground">
                        ({data?.totalVendas ?? 0} / {data?.metaMes ?? 0} vendas)
                      </span>
                    </div>
                    {data?.metaMes ? (
                      <div className="mt-3 h-2 rounded-full bg-muted overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-k2-cyan to-k2-teal transition-all duration-700"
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
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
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
                    className="rounded-xl bg-card border border-border p-6 shadow-md text-left hover:shadow-xl hover:scale-105 transition-all duration-300 cursor-pointer animate-fade-in"
                    style={{ animationDelay: "0.3s" }}
                  >
                    <div className="flex items-center justify-between mb-4">
                      <span className="text-sm font-medium text-muted-foreground">Vendas do dia</span>
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-k2-orange/10">
                        <ShoppingCart className="h-5 w-5 text-k2-orange" />
                      </div>
                    </div>
                    <p className="text-3xl font-bold text-card-foreground">
                      {data?.vendasDoDiaCount ?? 0}
                    </p>
                    <p className="text-sm mt-1 text-muted-foreground">
                      Pré-contratos de hoje
                    </p>
                  </button>

                  {/* Instalações do dia */}
                  <div
                    className="rounded-xl bg-card border border-border p-6 shadow-md hover:shadow-xl hover:scale-105 transition-all duration-300 animate-fade-in"
                    style={{ animationDelay: "0.4s" }}
                  >
                    <div className="flex items-center justify-between mb-4">
                      <span className="text-sm font-medium text-muted-foreground">Instalações do dia</span>
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-k2-teal/10">
                        <CheckCircle className="h-5 w-5 text-k2-teal" />
                      </div>
                    </div>
                    <p className="text-3xl font-bold text-card-foreground">
                      {data?.instalacoesDoDiaCount ?? 0}
                    </p>
                    <p className="text-sm mt-1 text-muted-foreground">
                      Contratos ativados hoje
                    </p>
                  </div>
                </>
              )}
            </div>

            {/* Filtro de período geral */}
            <div className="flex flex-wrap items-center gap-3 p-4 rounded-lg bg-card border border-border animate-fade-in" style={{ animationDelay: "0.5s" }}>
              <h2 className="text-xl font-bold text-foreground mr-auto">Desempenho no período</h2>
              <span className="text-sm font-medium text-card-foreground">Período:</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="rounded-lg bg-background border border-input px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-k2-cyan/50 transition-shadow"
              />
              <span className="text-sm text-muted-foreground">até</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="rounded-lg bg-background border border-input px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-k2-cyan/50 transition-shadow"
              />
              <button
                onClick={() => {
                  setStartDate(format(startOfMonth(today), "yyyy-MM-dd"));
                  setEndDate(format(today, "yyyy-MM-dd"));
                }}
                className="rounded-lg bg-k2-mid hover:bg-k2-light px-4 py-2 text-sm font-medium text-primary-foreground transition-colors"
              >
                Mês atual
              </button>
            </div>

            {/* 3ª fileira: Vendas no período e Instalações no período */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
              {loading ? (
                <>
                  <MetricSkeleton />
                  <MetricSkeleton />
                </>
              ) : (
                <>
                  <div
                    className="rounded-xl bg-card border border-border p-6 shadow-md hover:shadow-xl hover:scale-105 transition-all duration-300 animate-fade-in"
                    style={{ animationDelay: "0.5s" }}
                  >
                    <div className="flex items-center justify-between mb-4">
                      <span className="text-sm font-medium text-muted-foreground">Vendas no período</span>
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-k2-orange/10">
                        <ShoppingCart className="h-5 w-5 text-k2-orange" />
                      </div>
                    </div>
                    <p className="text-3xl font-bold text-card-foreground">
                      {data?.vendasNoPeriodoCount ?? 0}
                    </p>
                    <p className="text-sm mt-1 text-muted-foreground">
                      Pré-contratos de {startDate} a {endDate}
                    </p>
                  </div>
                  <div
                    className="rounded-xl bg-card border border-border p-6 shadow-md hover:shadow-xl hover:scale-105 transition-all duration-300 animate-fade-in"
                    style={{ animationDelay: "0.6s" }}
                  >
                    <div className="flex items-center justify-between mb-4">
                      <span className="text-sm font-medium text-muted-foreground">Instalações no período</span>
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-k2-teal/10">
                        <CheckCircle className="h-5 w-5 text-k2-teal" />
                      </div>
                    </div>
                    <p className="text-3xl font-bold text-card-foreground">
                      {data?.totalVendas ?? 0}
                    </p>
                    <p className="text-sm mt-1 text-muted-foreground">
                      Contratos ativados de {startDate} a {endDate}
                    </p>
                  </div>
                </>
              )}
            </div>

            {/* Filtro de período dos rankings */}
            <div className="flex flex-wrap items-center gap-3 p-4 rounded-lg bg-card border border-border animate-fade-in" style={{ animationDelay: "0.7s" }}>
              <h2 className="text-xl font-bold text-foreground mr-auto">Rankings de vendas no período</h2>
              <span className="text-sm font-medium text-card-foreground">Período:</span>
              <input
                type="date"
                value={rankingStartDate}
                onChange={(e) => setRankingStartDate(e.target.value)}
                className="rounded-lg bg-background border border-input px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-k2-cyan/50 transition-shadow"
              />
              <span className="text-sm text-muted-foreground">até</span>
              <input
                type="date"
                value={rankingEndDate}
                onChange={(e) => setRankingEndDate(e.target.value)}
                className="rounded-lg bg-background border border-input px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-k2-cyan/50 transition-shadow"
              />
              <button
                onClick={() => {
                  setRankingStartDate(format(startOfMonth(today), "yyyy-MM-dd"));
                  setRankingEndDate(format(today, "yyyy-MM-dd"));
                }}
                className="rounded-lg bg-k2-mid hover:bg-k2-light px-4 py-2 text-sm font-medium text-primary-foreground transition-colors"
              >
                Mês atual
              </button>
            </div>

            {/* Rankings lado a lado */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
              {/* Ranking Backoffice */}
              <div className="rounded-xl bg-card border border-border p-6 shadow-md animate-fade-in" style={{ animationDelay: "0.8s" }}>
                <div className="flex items-center gap-2 mb-4">
                  <Trophy className="h-5 w-5 text-k2-orange" />
                  <h3 className="text-lg font-bold text-card-foreground">Ranking Backoffice</h3>
                </div>
                <div className="space-y-3">
                  {loading ? (
                    <>
                      {[1, 2, 3].map((i) => (
                        <div key={i} className="h-12 bg-muted/30 rounded-lg animate-pulse" />
                      ))}
                    </>
                  ) : (data?.rankingBackofficeVendasPeriodo ?? []).length > 0 ? (
                    (data?.rankingBackofficeVendasPeriodo ?? []).map((item, index) => (
                      <div key={item.sellerId} className="flex items-center gap-3 p-3 rounded-lg bg-muted/30 hover:bg-muted/50 transition-colors">
                        <div className={`flex h-8 w-8 items-center justify-center rounded-full font-bold text-sm ${
                          index === 0 ? "bg-k2-orange/20 text-k2-orange" :
                          index === 1 ? "bg-k2-cyan/20 text-k2-cyan" :
                          index === 2 ? "bg-k2-teal/20 text-k2-teal" :
                          "bg-muted text-muted-foreground"
                        }`}>
                          {index + 1}
                        </div>
                        <span className="flex-1 text-sm font-medium text-card-foreground">{item.sellerName}</span>
                        <span className="text-sm font-bold text-k2-cyan">{item.totalSales} vendas</span>
                      </div>
                    ))
                  ) : (
                    <div className="py-6 text-center">
                      <p className="text-sm text-muted-foreground">Nenhuma venda de backoffice no período.</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Ranking Vendedores de Ativação */}
              <div className="rounded-xl bg-card border border-border p-6 shadow-md animate-fade-in" style={{ animationDelay: "0.9s" }}>
                <div className="flex items-center gap-2 mb-4">
                  <Trophy className="h-5 w-5 text-k2-cyan" />
                  <h3 className="text-lg font-bold text-card-foreground">Ranking Vendedores de Ativação</h3>
                </div>
                <div className="space-y-3">
                  {loading ? (
                    <>
                      {[1, 2, 3].map((i) => (
                        <div key={i} className="h-12 bg-muted/30 rounded-lg animate-pulse" />
                      ))}
                    </>
                  ) : (data?.rankingVendedoresAtivacaoVendasPeriodo ?? []).length > 0 ? (
                    (data?.rankingVendedoresAtivacaoVendasPeriodo ?? []).map((item, index) => (
                      <div key={item.sellerId} className="flex items-center gap-3 p-3 rounded-lg bg-muted/30 hover:bg-muted/50 transition-colors">
                        <div className={`flex h-8 w-8 items-center justify-center rounded-full font-bold text-sm ${
                          index === 0 ? "bg-k2-orange/20 text-k2-orange" :
                          index === 1 ? "bg-k2-cyan/20 text-k2-cyan" :
                          index === 2 ? "bg-k2-teal/20 text-k2-teal" :
                          "bg-muted text-muted-foreground"
                        }`}>
                          {index + 1}
                        </div>
                        <span className="flex-1 text-sm font-medium text-card-foreground">{item.sellerName}</span>
                        <span className="text-sm font-bold text-k2-cyan">{item.totalSales} vendas</span>
                      </div>
                    ))
                  ) : (
                    <div className="py-6 text-center">
                      <p className="text-sm text-muted-foreground">Nenhuma venda de ativação no período.</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Goal modal */}
      {goalModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-xl bg-card border border-border p-6 shadow-2xl animate-fade-in">
            <h3 className="text-lg font-bold text-card-foreground mb-2">
              Meta de vendas — {format(new Date(endDate + "T12:00:00"), "MMMM yyyy", { locale: ptBR })}
            </h3>
            <p className="text-sm text-muted-foreground mb-4">
              Defina a quantidade de contratos a ativar neste mês.
            </p>
            <input
              type="number"
              min={0}
              value={goalInputValue}
              onChange={(e) => setGoalInputValue(e.target.value)}
              placeholder="Ex: 200"
              className="w-full rounded-lg bg-background border border-input px-3 py-2 text-sm text-foreground mb-4 focus:outline-none focus:ring-2 focus:ring-k2-cyan/50 transition-shadow"
              autoFocus
            />
            <div className="flex gap-3 justify-end mt-6">
              <button
                onClick={() => setGoalModalOpen(false)}
                className="px-4 py-2 text-sm rounded-lg border border-border text-muted-foreground hover:bg-muted transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={handleSaveGoal}
                disabled={upsertGoal.isPending}
                className="px-4 py-2 text-sm rounded-lg bg-k2-cyan hover:bg-k2-cyan/90 text-primary-foreground font-medium transition-colors disabled:opacity-50"
              >
                {upsertGoal.isPending ? "Salvando..." : "Salvar meta"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Vendas do dia modal */}
      {showVendasDia && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-xl bg-card border border-border p-6 shadow-2xl max-h-[80vh] overflow-y-auto animate-fade-in">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-lg font-bold text-card-foreground">
                  Vendas do dia — pré-contratos de hoje
                </h3>
                <p className="text-sm text-muted-foreground mt-1">
                  {data?.vendasDoDiaCount ?? 0} pré-contrato(s) hoje
                </p>
              </div>
              <button
                onClick={() => setShowVendasDia(false)}
                className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:text-card-foreground hover:bg-muted transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {(data?.vendasDoDia ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground py-4 text-center">Nenhum pré-contrato cadastrado hoje.</p>
            ) : (
              <div className="space-y-3">
                {(data?.vendasDoDia ?? []).map((c) => (
                  <div key={c.id} className="rounded-lg bg-muted/30 border border-border p-3 hover:bg-muted/50 transition-colors">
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
