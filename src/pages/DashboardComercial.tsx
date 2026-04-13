import { useState } from "react";
import { Target, TrendingUp, Users, AlertCircle, Trophy } from "lucide-react";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import { useAuth } from "@/contexts/AuthContext";
import { useComercialDashboard } from "@/hooks/useComercialDashboard";
import { useUpsertSalesGoal } from "@/hooks/useSalesGoals";
import { MetricSkeleton } from "@/components/Skeletons";
import { toast } from "sonner";

const DashboardComercial = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const today = new Date();
  const todayStr = today.toISOString().slice(0, 10);
  const [selectedDate, setSelectedDate] = useState(todayStr);

  const { data, loading, error } = useComercialDashboard({
    startDate: selectedDate,
    endDate: selectedDate,
  });

  const upsertGoal = useUpsertSalesGoal();

  const parsedDate = new Date(selectedDate + "T12:00:00");
  const year = parsedDate.getFullYear();
  const month = parsedDate.getMonth() + 1;

  const handleUpdateGlobalGoal = async () => {
    if (!isAdmin) {
      toast.error("Apenas administradores podem editar metas.");
      return;
    }
    const current = data?.metaMes ?? 0;
    const input = window.prompt(
      "Defina a meta global de vendas para este mês (quantidade):",
      current ? String(current) : ""
    );
    if (!input) return;
    const goal = Number(input);
    if (Number.isNaN(goal) || goal < 0) {
      toast.error("Valor inválido.");
      return;
    }

    try {
      await upsertGoal.mutateAsync({ year, month, seller_id: null, goal_value: goal });
      toast.success("Meta atualizada com sucesso!");
    } catch (err) {
      toast.error("Erro ao salvar meta.");
    }
  };

  const firstName = user?.name?.split(" ")[0] || "Usuário";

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
                <p className="text-sm text-muted-foreground mt-1">
                  Visão geral de metas e vendas — Olá, {firstName}!
                </p>
              </div>
              <div>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-primary-foreground focus:outline-none focus:ring-2 focus:ring-k2-cyan/50"
                />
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

            {/* Metric cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-6">
              {loading ? (
                <>
                  <MetricSkeleton />
                  <MetricSkeleton />
                  <MetricSkeleton />
                </>
              ) : (
                <>
                  {/* Meta do mês */}
                  <button
                    onClick={handleUpdateGlobalGoal}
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
                      {isAdmin ? "Clique para ajustar" : "Meta global do time"}
                    </p>
                  </button>

                  {/* Vendas no período */}
                  <div className="rounded-xl bg-white/5 border border-white/10 p-5 md:p-6 hover:shadow-xl hover:border-k2-cyan/40 hover:bg-white/10 transition-all duration-300 backdrop-blur animate-fade-in" style={{ animationDelay: "0.1s" }}>
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-sm font-medium text-muted-foreground">Vendas no período</span>
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-k2-cyan/10">
                        <TrendingUp className="h-5 w-5 text-k2-cyan" />
                      </div>
                    </div>
                    <p className="text-3xl font-bold text-primary-foreground">{data?.totalVendas ?? 0}</p>
                    <p className="text-sm mt-1 text-muted-foreground">Contratos ativados em {selectedDate}</p>
                  </div>

                  {/* % da meta */}
                  <div className="rounded-xl bg-white/5 border border-white/10 p-5 md:p-6 hover:shadow-xl hover:border-k2-cyan/40 hover:bg-white/10 transition-all duration-300 backdrop-blur animate-fade-in" style={{ animationDelay: "0.2s" }}>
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
          </div>
        </div>
      </main>
    </div>
  );
};

export default DashboardComercial;
