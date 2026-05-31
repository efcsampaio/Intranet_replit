import { useEffect, useState } from "react";
import { format, startOfMonth, endOfMonth } from "date-fns";
import CelebrationMarquee from "@/components/ComercialDashboard/CelebrationMarquee";
import { useComercialDashboardFast } from "@/hooks/useComercialDashboardFast";
import { useAuth } from "@/contexts/AuthContext";

/**
 * Monta o CelebrationMarquee globalmente abaixo do header em todas as rotas
 * autenticadas. Empurra o restante da página para baixo via padding no <body>.
 */
const MARQUEE_HEIGHT = 48; // px (h-12)
const HEADER_HEIGHT = 56; // px (h-14)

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

  // Visibilidade alinhada ao componente interno (force date até 02/06/2026).
  const hojeSP = new Date(
    new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }),
  );
  const forcarAte = new Date(2026, 5, 2, 23, 59, 59);
  const forcado = hojeSP <= forcarAte;
  const visible = forcado || instalacoes >= 700;

  // Empurra o conteúdo da página para baixo enquanto o marquee é exibido.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (visible) {
      document.body.style.paddingTop = `${MARQUEE_HEIGHT}px`;
      document.documentElement.style.setProperty("--marquee-h", `${MARQUEE_HEIGHT}px`);
    } else {
      document.body.style.paddingTop = "";
      document.documentElement.style.setProperty("--marquee-h", "0px");
    }
    return () => {
      document.body.style.paddingTop = "";
      document.documentElement.style.setProperty("--marquee-h", "0px");
    };
  }, [visible]);

  if (!mounted || !visible) return null;

  return (
    <div
      className="fixed left-0 right-0 z-[39]"
      style={{ top: HEADER_HEIGHT, height: MARQUEE_HEIGHT }}
    >
      <CelebrationMarquee instalacoes={instalacoes} threshold={700} periodo={periodo} />
    </div>
  );
};

export default GlobalCelebrationMarquee;
