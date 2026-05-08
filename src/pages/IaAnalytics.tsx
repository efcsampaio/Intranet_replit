import { useState } from "react";
import { Navigate } from "react-router-dom";
import { BrainCircuit } from "lucide-react";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import IaAnalyticsModule from "@/components/intranet/IaAnalyticsModule";
import { useAuth } from "@/contexts/AuthContext";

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
          <div className="absolute -top-40 -left-40 h-96 w-96 rounded-full bg-k2-cyan/10 blur-3xl" />
          <div className="absolute top-1/3 -right-40 h-96 w-96 rounded-full bg-violet-500/10 blur-3xl" />
        </div>

        <div className="relative max-w-6xl mx-auto px-4 md:px-8 py-6">
          <header className="mb-8 animate-fade-in">
            <div className="flex items-center gap-3 mb-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-k2-cyan/20 to-violet-500/10 border border-k2-cyan/30 shadow-[0_0_20px_rgba(0,217,163,0.15)]">
                <BrainCircuit className="h-5 w-5 text-k2-cyan" />
              </div>
              <h1 className="font-display text-2xl md:text-3xl tracking-tight bg-gradient-to-r from-slate-50 to-slate-300 bg-clip-text text-transparent">
                IA Analytics
              </h1>
            </div>
            <p className="text-sm text-slate-400 ml-13 pl-1">
              Pergunte em linguagem natural — a IA gera relatórios e gráficos a partir dos dados do IXC.
            </p>
          </header>

          <IaAnalyticsModule />
        </div>
      </main>
    </div>
  );
}
