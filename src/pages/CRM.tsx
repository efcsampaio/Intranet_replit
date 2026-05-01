// src/pages/CRM.tsx
// ============================================================================
// PÁGINA CRM — Hub de atendimento, automação WhatsApp e win-back
// ============================================================================
// Cole este arquivo em K2 Connect: src/pages/CRM.tsx
//
// Substitui o "AdminDashboard" do VerificaNet, adaptado ao padrão K2 Connect:
// - Usa AuthContext + ProtectedRoute (já feito no App.tsx)
// - Usa DashboardSidebar (item "CRM" novo)
// - Tabs internas para cada módulo
// ============================================================================

import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  MessageSquare,
  Bot,
  BookOpen,
  UserMinus,
  Database,
  Activity,
  Inbox,
} from "lucide-react";

// ⚠️ Copiar estes componentes do pacote (frontend/components e frontend/components/admin):
import AdminWhatsApp from "@/components/crm/AdminWhatsApp";
import AdminBotIA from "@/components/crm/AdminBotIA";
import AdminMessages from "@/components/crm/AdminMessages";
import AdminKnowledgeBase from "@/components/crm/AdminKnowledgeBase";
import AdminChurnCampaign from "@/components/crm/AdminChurnCampaign";
import AdminIXC from "@/components/crm/AdminIXC";
import EvolutionHealthcheck from "@/components/crm/EvolutionHealthcheck";

const TABS = [
  { value: "whatsapp", label: "WhatsApp", icon: MessageSquare, Component: AdminWhatsApp },
  { value: "bot-ia", label: "Bot IA", icon: Bot, Component: AdminBotIA },
  { value: "mensagens", label: "Mensagens", icon: Inbox, Component: AdminMessages },
  { value: "conhecimento", label: "Conhecimento", icon: BookOpen, Component: AdminKnowledgeBase },
  { value: "winback", label: "Win-back", icon: UserMinus, Component: AdminChurnCampaign },
  { value: "ixc", label: "IXC", icon: Database, Component: AdminIXC },
  { value: "healthcheck", label: "Healthcheck", icon: Activity, Component: EvolutionHealthcheck },
] as const;

export default function CRM() {
  const [tab, setTab] = useState<typeof TABS[number]["value"]>("whatsapp");

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-7xl mx-auto px-4 py-6">
        <header className="mb-6">
          <h1 className="font-display text-2xl tracking-tight">CRM K2 Network</h1>
          <p className="text-sm text-muted-foreground">
            Atendimento WhatsApp, Bot IA, base de conhecimento e win-back de cancelados.
          </p>
        </header>

        <Tabs value={tab} onValueChange={(v) => setTab(v as any)}>
          <TabsList className="grid grid-cols-7 w-full mb-4">
            {TABS.map(({ value, label, icon: Icon }) => (
              <TabsTrigger key={value} value={value} className="gap-2">
                <Icon className="h-4 w-4" />
                <span className="hidden sm:inline">{label}</span>
              </TabsTrigger>
            ))}
          </TabsList>

          {TABS.map(({ value, Component }) => (
            <TabsContent key={value} value={value} className="mt-0">
              <Component />
            </TabsContent>
          ))}
        </Tabs>
      </div>
    </div>
  );
}
