import { useState } from "react";
import DashboardSidebar from "@/components/DashboardSidebar";
import DashboardHeader from "@/components/DashboardHeader";
import { Card } from "@/components/ui/card";
import { DollarSign, MessageSquare, Phone, Users } from "lucide-react";

const K2Cob = () => {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen bg-background">
      <DashboardHeader onMenuToggle={() => setMobileOpen(true)} />
      <DashboardSidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />

      <main className="md:pl-16 pt-14">
        <div className="max-w-7xl mx-auto p-4 md:p-8">
          <div className="mb-6">
            <h1 className="text-2xl md:text-3xl font-bold text-foreground flex items-center gap-3">
              <DollarSign className="h-7 w-7 text-k2-cyan" />
              K2Cob
            </h1>
            <p className="text-muted-foreground text-sm mt-1">
              Central de cobrança ativa — recuperação de clientes em atraso
            </p>
          </div>

          <Card className="p-8 bg-card/50 border-dashed">
            <div className="text-center max-w-xl mx-auto">
              <h2 className="text-lg font-semibold mb-3">Módulo em construção</h2>
              <p className="text-sm text-muted-foreground mb-6">
                Em breve esta página terá mailing de inadimplentes do IXC, disparos via WhatsApp
                (Meta Cloud API), fila de atendimento dual-channel (chat + telefonia Algar) e
                roteamento das interações aos cobradores logados.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
                <div className="rounded-lg border border-border/50 p-3 bg-background/40">
                  <Users className="h-5 w-5 text-k2-cyan mb-2" />
                  <div className="text-sm font-medium">Mailing IXC</div>
                  <div className="text-xs text-muted-foreground">Clientes em atraso</div>
                </div>
                <div className="rounded-lg border border-border/50 p-3 bg-background/40">
                  <MessageSquare className="h-5 w-5 text-k2-cyan mb-2" />
                  <div className="text-sm font-medium">WhatsApp (Meta)</div>
                  <div className="text-xs text-muted-foreground">Disparo + atendimento</div>
                </div>
                <div className="rounded-lg border border-border/50 p-3 bg-background/40">
                  <Phone className="h-5 w-5 text-k2-cyan mb-2" />
                  <div className="text-sm font-medium">PABX Algar</div>
                  <div className="text-xs text-muted-foreground">Dual channel</div>
                </div>
              </div>
            </div>
          </Card>
        </div>
      </main>
    </div>
  );
};

export default K2Cob;
