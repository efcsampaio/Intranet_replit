import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import { useState } from "react";
import { DollarSign } from "lucide-react";

const Financeiro = () => {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen bg-[#02060f] text-slate-100">
      <DashboardHeader onMenuToggle={() => setMobileOpen(true)} />
      <DashboardSidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />

      <main className="md:pl-16 pt-14">
        <div className="px-4 md:px-8 py-6 max-w-7xl mx-auto">
          <div className="flex items-center gap-3 mb-6">
            <div className="h-10 w-10 rounded-lg bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center">
              <DollarSign className="h-5 w-5 text-cyan-400" />
            </div>
            <div>
              <h1 className="text-xl font-semibold text-white">Financeiro</h1>
              <p className="text-sm text-slate-400">Dashboard financeiro</p>
            </div>
          </div>

          <div className="rounded-xl border border-white/5 bg-white/[0.02] p-8 text-center">
            <p className="text-slate-400">Em construção. Em breve você verá aqui os indicadores financeiros.</p>
          </div>
        </div>
      </main>
    </div>
  );
};

export default Financeiro;
