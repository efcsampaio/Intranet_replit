import { useState } from "react";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Users, Trophy, LayoutDashboard } from "lucide-react";
import Gamificacao from "./Gamificacao";
import RHDashboardMock from "@/components/RH/RHDashboardMock";

const RH = () => {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen bg-[#050916] text-slate-50 relative overflow-hidden">
      <div className="pointer-events-none fixed inset-0 z-0">
        <div className="absolute top-0 left-1/4 h-[500px] w-[500px] rounded-full bg-k2-cyan/8 blur-[140px] animate-pulse" />
        <div className="absolute bottom-0 right-1/4 h-[500px] w-[500px] rounded-full bg-k2-lime/8 blur-[140px] animate-pulse" style={{ animationDelay: "2s" }} />
      </div>

      <DashboardHeader onMenuToggle={() => setMobileOpen((o) => !o)} />
      <DashboardSidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />

      <main className="relative z-10 md:pl-20 pt-16 px-3 sm:px-4 md:px-8 pb-12 w-full max-w-[1500px] mx-auto">
        <div className="mb-6 flex items-center gap-3">
          <Users className="h-7 w-7 text-k2-cyan" />
          <h1 className="text-2xl sm:text-3xl font-bold text-white">Recursos Humanos</h1>
        </div>

        <Tabs defaultValue="equipe" className="space-y-6">
          <TabsList className="bg-k2-header/70 border border-k2-cyan/15 backdrop-blur p-1">
            <TabsTrigger
              value="equipe"
              className="text-slate-300 data-[state=active]:bg-k2-cyan data-[state=active]:text-k2-header data-[state=active]:shadow-md data-[state=active]:font-semibold"
            >
              <Users className="h-4 w-4 mr-2" /> Equipe
            </TabsTrigger>
            <TabsTrigger
              value="gamificacao"
              className="text-slate-300 data-[state=active]:bg-k2-cyan data-[state=active]:text-k2-header data-[state=active]:shadow-md data-[state=active]:font-semibold"
            >
              <Trophy className="h-4 w-4 mr-2" /> Gamificação
            </TabsTrigger>
          </TabsList>

          <TabsContent value="equipe">
            <div className="rounded-xl border border-white/10 bg-white/[0.02] p-8 text-center text-slate-400">
              Em breve: gestão de equipe, ponto e treinamentos.
            </div>
          </TabsContent>

          <TabsContent value="gamificacao">
            <Gamificacao embedded />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
};

export default RH;
