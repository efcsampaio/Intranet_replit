import { format, startOfMonth, endOfMonth } from "date-fns";
import CelebrationMarquee from "@/components/ComercialDashboard/CelebrationMarquee";
import { useComercialDashboardFast } from "@/hooks/useComercialDashboardFast";
import { useAuth } from "@/contexts/AuthContext";

/**
 * Monta o CelebrationMarquee globalmente, em qualquer rota autenticada.
 * Busca o total de instalações do mês corrente (cache compartilhado via React Query).
 */
const GlobalCelebrationMarquee = () => {
  const { user } = useAuth();
  const role = user?.role ?? null;
  const currentUserId = user?.ixcFuncionarioId ?? null;

  const today = new Date();
  const startDate = format(startOfMonth(today), "yyyy-MM-dd");
  const endDate = format(endOfMonth(today), "yyyy-MM-dd");

  const { data } = useComercialDashboardFast({
    startDate,
    endDate,
    rankingStartDate: startDate,
    rankingEndDate: format(today, "yyyy-MM-dd"),
    currentUserId,
    role,
  });

  const instalacoes = (data as any)?.instalacoesNoPeriodoCount ?? 0;
  const periodo = `${startDate.split("-").reverse().join("/")} a ${endDate.split("-").reverse().join("/")}`;

  return <CelebrationMarquee instalacoes={instalacoes} threshold={700} periodo={periodo} />;
};

export default GlobalCelebrationMarquee;
