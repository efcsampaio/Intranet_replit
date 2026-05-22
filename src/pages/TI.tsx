import { useState } from "react";
import { Link } from "react-router-dom";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Map } from "lucide-react";
import { pageBgClass } from "@/lib/theme";
import DevMonitorNap from "@/pages/DevMonitorNap";

const TI = () => {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className={pageBgClass}>
      <DashboardHeader onMenuToggle={() => setSidebarOpen(!sidebarOpen)} />
      <DashboardSidebar mobileOpen={sidebarOpen} onMobileClose={() => setSidebarOpen(false)} />
      <main className="container mx-auto px-4 py-6 max-w-6xl">
        <div className="mb-4">
          <h1 className="text-xl font-semibold">TI</h1>
          <p className="text-sm text-muted-foreground">
            Ferramentas internas de TI e infraestrutura.
          </p>
        </div>

        <Tabs defaultValue="naps" className="w-full">
          <TabsList>
            <TabsTrigger value="naps">NAPs</TabsTrigger>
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
        </Tabs>
      </main>
    </div>
  );
};

export default TI;
