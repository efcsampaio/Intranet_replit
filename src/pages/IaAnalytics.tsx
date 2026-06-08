import { useState } from "react";
import { Navigate } from "react-router-dom";
import { BrainCircuit, Brain, MessageSquare } from "lucide-react";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import IaAnalyticsModule from "@/components/intranet/IaAnalyticsModule";
import IaBusinessAnalytics from "@/components/intranet/IaBusinessAnalytics";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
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
              Análise de BI automática + consultas em linguagem natural sobre os dados da K2.
            </p>
          </div>

          <Tabs defaultValue="bi" className="w-full">
            <TabsList className="bg-slate-900/60 border border-white/10">
              <TabsTrigger value="bi" className="data-[state=active]:bg-violet-500/20 data-[state=active]:text-violet-200 gap-1.5">
                <Brain className="h-3.5 w-3.5" />
                Análise de BI
              </TabsTrigger>
              <TabsTrigger value="tefinho" className="data-[state=active]:bg-cyan-500/20 data-[state=active]:text-cyan-200 gap-1.5">
                <MessageSquare className="h-3.5 w-3.5" />
                Perguntar ao Tefinho
              </TabsTrigger>
            </TabsList>

            <TabsContent value="bi" className="mt-5">
              <IaBusinessAnalytics />
            </TabsContent>

            <TabsContent value="tefinho" className="mt-5">
              <IaAnalyticsModule />
            </TabsContent>
          </Tabs>
        </div>
      </main>
    </div>
  );
}
