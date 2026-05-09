import { useState } from "react";
import { Navigate } from "react-router-dom";
import { BrainCircuit } from "lucide-react";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import IaAnalyticsModule from "@/components/intranet/IaAnalyticsModule";
import { useAuth } from "@/contexts/AuthContext";
import { glassCardClass, sectionTitleClass, cardDescClass } from "@/lib/theme";

export default function IaAnalytics() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user } = useAuth();

  if (user && user.role !== "admin") {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="crm-scope min-h-screen bg-[#02060f] text-slate-100">
      <DashboardHeader onMenuToggle={() => setMobileOpen(true)} />
      <DashboardSidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />

      <main className="md:pl-16 pt-14 relative">
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -top-40 -left-40 h-96 w-96 rounded-full bg-cyan-500/10 blur-3xl" />
          <div className="absolute top-1/3 -right-40 h-96 w-96 rounded-full bg-violet-500/10 blur-3xl" />
        </div>

        <div className="relative max-w-6xl mx-auto px-4 md:px-8 py-6 space-y-5">
          {/* Cabeçalho no padrão Histórico */}
          <div className={glassCardClass + " animate-fade-in"}>
            <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/10">
                  <BrainCircuit className="h-4 w-4 text-cyan-400" />
                </div>
                <h1 className={sectionTitleClass}>IA Analytics</h1>
              </div>
            </div>
            <p className={cardDescClass}>
              Pergunte em linguagem natural — a IA gera relatórios e gráficos a partir dos dados do IXC.
            </p>
          </div>

          <IaAnalyticsModule />
        </div>
      </main>
    </div>
  );
}
