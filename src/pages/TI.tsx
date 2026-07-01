import { useState } from "react";
import { Link } from "react-router-dom";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Map } from "lucide-react";
import { pageBgClass } from "@/lib/theme";
import DevMonitorNap from "@/pages/DevMonitorNap";
import TorreControlePanel from "@/components/torre/TorreControlePanel";
import LastMilePanel from "@/components/lastmile/LastMilePanel";
import { Radio, Cable } from "lucide-react";

const TI = () => {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className={pageBgClass}>
      <DashboardHeader onMenuToggle={() => setSidebarOpen(!sidebarOpen)} />
      <DashboardSidebar mobileOpen={sidebarOpen} onMobileClose={() => setSidebarOpen(false)} />
      <main className="crm-scope container mx-auto px-4 py-6 max-w-6xl">
        <div className="mb-4">
          <h1 className="text-xl font-semibold">TI</h1>
          <p className="text-sm text-muted-foreground">
            Ferramentas internas de TI e infraestrutura.
          </p>
        </div>

        <Tabs defaultValue="naps" className="w-full">
          <TabsList>
            <TabsTrigger value="naps">NAPs</TabsTrigger>
            <TabsTrigger value="torre">
              <Radio className="h-3.5 w-3.5 mr-1.5" />
              Torre de Controle
            </TabsTrigger>
            <TabsTrigger value="last-mile">
              <Cable className="h-3.5 w-3.5 mr-1.5" />
              Last Mile
            </TabsTrigger>
          </TabsList>

          <TabsContent value="naps" className="mt-4 space-y-4">
            <div className="rounded-lg border border-cyan-500/30 bg-gradient-to-r from-cyan-500/10 to-blue-500/10 p-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-cyan-300">Mapa de NAPs</h2>
                <p className="text-xs text-muted-foreground">
                  Visualização geográfica leve das caixas NAP.
                </p>
              </div>
              <Button asChild className="bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold shadow-lg shadow-cyan-500/30">
                <Link to="/dev/mapa-leve">
                  <Map className="h-4 w-4 mr-2" />
                  Abrir Mapa de NAPs
                </Link>
              </Button>
            </div>

            <DevMonitorNap embedded />
          </TabsContent>

          <TabsContent value="torre" className="mt-4">
            <div className="mb-3 rounded-lg border border-cyan-500/30 bg-gradient-to-r from-cyan-500/10 to-blue-500/10 p-4">
              <h2 className="text-base font-semibold text-cyan-300 flex items-center gap-2">
                <Radio className="h-4 w-4" /> Torre de Controle
              </h2>
              <p className="text-xs text-muted-foreground">
                Monitoramento da equipe técnica em campo — frota Mobiltracker cruzada com OSs do IXC.
              </p>
            </div>
            <TorreControlePanel />
          </TabsContent>

          <TabsContent value="last-mile" className="mt-4">
            <div className="mb-3 rounded-lg border border-cyan-500/30 bg-gradient-to-r from-cyan-500/10 to-blue-500/10 p-4">
              <h2 className="text-base font-semibold text-cyan-300 flex items-center gap-2">
                <Cable className="h-4 w-4" /> Last Mile
              </h2>
              <p className="text-xs text-muted-foreground">
                Parque de equipamentos em comodato na casa do cliente (ONT, roteador) cruzado com OS, atendimentos e cancelamentos. Sincronização automática às 03:00 SP.
              </p>
            </div>
            <LastMilePanel />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
};

export default TI;
