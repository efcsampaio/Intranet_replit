import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import { useState } from "react";
import { Navigate } from "react-router-dom";
import { format, startOfMonth, endOfMonth } from "date-fns";
import { DollarSign, RefreshCw } from "lucide-react";
import { useCancelamentosMes } from "@/hooks/useCancelamentosMes";
import KpisFinanceiroCards from "@/components/Financeiro/KpisFinanceiroCards";
import { sectionTitleClass, pageBgClass } from "@/lib/theme";
import { Button } from "@/components/ui/button";
import { useQueryClient, useIsFetching } from "@tanstack/react-query";
import { toast } from "sonner";
import { useIsAdmin } from "@/hooks/useIsAdmin";

const Financeiro = () => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const queryClient = useQueryClient();
  const isFetching = useIsFetching() > 0;
  const { loading: adminLoading, isAdmin } = useIsAdmin();

  const today = new Date();
  const startDate = format(startOfMonth(today), "yyyy-MM-dd");
  const endDate = format(endOfMonth(today), "yyyy-MM-dd");

  const { data: cancelamentosAtual, isLoading: loadingCancelamentos } = useCancelamentosMes({
    startDate,
    endDate,
  });

  const handleRefresh = async () => {
    try {
      // limpa cache local de recebimentos para forçar busca fresca
      Object.keys(localStorage)
        .filter((k) => k.startsWith("recebimentos-mes-cache:"))
        .forEach((k) => localStorage.removeItem(k));

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["financeiro-recebimentos"] }),
        queryClient.invalidateQueries({ queryKey: ["cancelamentos-mes"] }),
        queryClient.invalidateQueries({ queryKey: ["projecao-faturamento"] }),
      ]);
      toast.success("Informações atualizadas");
    } catch {
      toast.error("Erro ao atualizar");
    }
  };

  if (adminLoading) {
    return (
      <div className={pageBgClass + " flex items-center justify-center min-h-screen"}>
        <p className="text-slate-400">Verificando permissões…</p>
      </div>
    );
  }
  if (!isAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="min-h-screen bg-[#02060f] text-slate-100">
      <DashboardHeader onMenuToggle={() => setMobileOpen(true)} />
      <DashboardSidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />

      <main className="md:pl-16 pt-14">
        <div className="px-4 md:px-8 py-6 max-w-7xl mx-auto space-y-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-lg bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center">
                <DollarSign className="h-5 w-5 text-cyan-400" />
              </div>
              <div>
                <h1 className="text-xl font-semibold text-white">Financeiro</h1>
                <p className="text-sm text-slate-400">Indicadores financeiros do mês</p>
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={handleRefresh}
              disabled={isFetching}
              className="border-cyan-500/30 bg-cyan-500/5 text-cyan-300 hover:bg-cyan-500/10 hover:text-cyan-200"
            >
              <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
              {isFetching ? "Atualizando…" : "Atualizar"}
            </Button>
          </div>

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
        </div>
      </main>
    </div>
  );
};

export default Financeiro;
