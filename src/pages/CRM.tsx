// src/pages/CRM.tsx — Hub CRM (WhatsApp + IA + Win-back + IXC)
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MessageSquare, Bot, BookOpen, UserMinus, Sparkles } from "lucide-react";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";

import { AdminWhatsApp } from "@/components/crm/AdminWhatsApp";
import { AdminBotIA } from "@/components/crm/AdminBotIA";
import { AdminKnowledgeBase } from "@/components/crm/AdminKnowledgeBase";
import { AdminChurnCampaign } from "@/components/crm/AdminChurnCampaign";
import { AdminRemarketing } from "@/components/crm/AdminRemarketing";

const TABS = [
  { value: "whatsapp", label: "WhatsApp", icon: MessageSquare, Component: AdminWhatsApp },
  { value: "bot-ia", label: "Bot IA", icon: Bot, Component: AdminBotIA },
  { value: "conhecimento", label: "Conhecimento", icon: BookOpen, Component: AdminKnowledgeBase },
  { value: "winback", label: "Win-back", icon: UserMinus, Component: AdminChurnCampaign },
  { value: "remarketing", label: "Remarketing", icon: Sparkles, Component: AdminRemarketing },
] as const;

export default function CRM() {
  const [searchParams] = useSearchParams();
  const initialTab = (TABS.find((t) => t.value === searchParams.get("tab"))?.value ?? "whatsapp") as typeof TABS[number]["value"];
  const [tab, setTab] = useState<typeof TABS[number]["value"]>(initialTab);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const t = searchParams.get("tab");
    if (t && TABS.some((x) => x.value === t)) setTab(t as any);
  }, [searchParams]);

  return (
    <div className="crm-scope min-h-screen bg-[#02060f] text-slate-100">
      <DashboardHeader onMenuToggle={() => setMobileOpen(true)} />
      <DashboardSidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />

      <main className="md:pl-16 pt-14 relative">
        {/* Ambient glow background */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -top-40 -left-40 h-96 w-96 rounded-full bg-k2-cyan/10 blur-3xl" />
          <div className="absolute top-1/3 -right-40 h-96 w-96 rounded-full bg-k2-blue-accent/10 blur-3xl" />
        </div>

        <div className="relative max-w-7xl mx-auto px-4 md:px-8 py-6">
        <header className="mb-8 animate-fade-in">
          <div className="flex items-center gap-3 mb-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-k2-cyan/20 to-k2-blue-accent/10 border border-k2-cyan/30 shadow-[0_0_20px_rgba(0,217,163,0.15)]">
              <MessageSquare className="h-5 w-5 text-k2-cyan" />
            </div>
            <h1 className="font-display text-2xl md:text-3xl tracking-tight bg-gradient-to-r from-slate-50 to-slate-300 bg-clip-text text-transparent">
              CRM K2 Network
            </h1>
          </div>
          <p className="text-sm text-slate-400 ml-13 pl-1">
            Atendimento WhatsApp, Bot IA, base de conhecimento e win-back de cancelados.
          </p>
        </header>

        <Tabs value={tab} onValueChange={(v) => setTab(v as any)}>
          <TabsList
            className="grid grid-cols-5 w-full mb-6 h-auto p-1.5 gap-1 bg-slate-900/60 border border-white/10 backdrop-blur rounded-2xl animate-fade-in"
            style={{ animationDelay: "0.05s" }}
          >
            {TABS.map(({ value, label, icon: Icon }) => (
              <TabsTrigger
                key={value}
                value={value}
                className="gap-2 rounded-xl py-2.5 text-slate-400 transition-all duration-200 hover:text-slate-200
                  data-[state=active]:bg-k2-cyan/10 data-[state=active]:text-k2-cyan
                  data-[state=active]:shadow-[0_0_18px_rgba(0,217,163,0.18)]
                  data-[state=active]:border data-[state=active]:border-k2-cyan/30"
              >
                <Icon className="h-4 w-4" />
                <span className="hidden sm:inline text-sm font-medium">{label}</span>
              </TabsTrigger>
            ))}
          </TabsList>

          {TABS.map(({ value, Component }) => (
            <TabsContent
              key={value}
              value={value}
              className="mt-0 animate-fade-in"
              style={{ animationDelay: "0.1s" }}
            >
              <Component />
            </TabsContent>
          ))}
        </Tabs>
        </div>
      </main>
    </div>
  );
}
