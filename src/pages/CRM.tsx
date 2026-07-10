// src/pages/CRM.tsx — Hub CRM (Winback + Configurações)
import { useState, useMemo } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MessageSquare, Bot, BookOpen, UserMinus, Sparkles, ShieldOff, Settings, LifeBuoy, RefreshCw, ExternalLink, Inbox } from "lucide-react";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import { useAuth } from "@/contexts/AuthContext";

import { AdminWhatsApp } from "@/components/crm/AdminWhatsApp";
import { AdminBotIA } from "@/components/crm/AdminBotIA";
import { AdminKnowledgeBase } from "@/components/crm/AdminKnowledgeBase";
import { AdminChurnCampaign } from "@/components/crm/AdminChurnCampaign";
import { AdminRemarketing } from "@/components/crm/AdminRemarketing";
import { AdminBlacklist } from "@/components/crm/AdminBlacklist";
import { AdminRedirectLog } from "@/components/crm/AdminRedirectLog";
import { AdminRetencaoFinal } from "@/components/crm/AdminRetencaoFinal";
import { AdminRenovacaoContratos } from "@/components/crm/AdminRenovacaoContratos";
import { AdminKommo } from "@/components/crm/AdminKommo";

const TOP_TABS = [
  { value: "winback", label: "Winback", icon: UserMinus },
  { value: "retencao-final", label: "Retenção Final", icon: LifeBuoy },
  { value: "renovacao", label: "Renovação", icon: RefreshCw },
  { value: "kommo", label: "Kommo", icon: Inbox },
  { value: "configuracoes", label: "Configurações", icon: Settings },
] as const;

const WINBACK_SUBTABS = [
  { value: "campanha", label: "Campanha", icon: UserMinus, Component: AdminChurnCampaign },
  { value: "remarketing", label: "Remarketing", icon: Sparkles, Component: AdminRemarketing },
] as const;

const CONFIG_SUBTABS = [
  { value: "whatsapp", label: "WhatsApp", icon: MessageSquare, Component: AdminWhatsApp },
  { value: "bot-ia", label: "Bot IA", icon: Bot, Component: AdminBotIA },
  { value: "conhecimento", label: "Conhecimento", icon: BookOpen, Component: AdminKnowledgeBase },
  { value: "blacklist", label: "Blacklist", icon: ShieldOff, Component: AdminBlacklist },
  { value: "redirects", label: "Redirecionamentos", icon: ExternalLink, Component: AdminRedirectLog },
] as const;

export default function CRM() {
  const { user } = useAuth();
  const winbackOnly = !!user?.permissions?.includes("crm_winback_only");
  const visibleTopTabs = useMemo(
    () => (winbackOnly ? TOP_TABS.filter((t) => t.value === "winback") : [...TOP_TABS]),
    [winbackOnly]
  );
  const readPersisted = <T extends string>(key: string, fallback: T, allowed: readonly T[]): T => {
    if (typeof window === "undefined") return fallback;
    const v = window.localStorage.getItem(key) as T | null;
    return v && (allowed as readonly string[]).includes(v) ? v : fallback;
  };
  const topAllowed = visibleTopTabs.map((t) => t.value) as typeof TOP_TABS[number]["value"][];
  const [tab, setTab] = useState<typeof TOP_TABS[number]["value"]>(() =>
    readPersisted("crm:tab", "winback" as typeof TOP_TABS[number]["value"], topAllowed)
  );
  const [winbackTab, setWinbackTab] = useState<typeof WINBACK_SUBTABS[number]["value"]>(() =>
    readPersisted("crm:winbackTab", "campanha", WINBACK_SUBTABS.map((t) => t.value))
  );
  const [configTab, setConfigTab] = useState<typeof CONFIG_SUBTABS[number]["value"]>(() =>
    readPersisted("crm:configTab", "whatsapp", CONFIG_SUBTABS.map((t) => t.value))
  );
  const setTabPersist = (v: typeof TOP_TABS[number]["value"]) => {
    setTab(v);
    try { window.localStorage.setItem("crm:tab", v); } catch {}
  };
  const setWinbackTabPersist = (v: typeof WINBACK_SUBTABS[number]["value"]) => {
    setWinbackTab(v);
    try { window.localStorage.setItem("crm:winbackTab", v); } catch {}
  };
  const setConfigTabPersist = (v: typeof CONFIG_SUBTABS[number]["value"]) => {
    setConfigTab(v);
    try { window.localStorage.setItem("crm:configTab", v); } catch {}
  };
  const [mobileOpen, setMobileOpen] = useState(false);

  const subTabsTriggerClass =
    "gap-2 rounded-xl py-2.5 text-slate-400 transition-all duration-200 hover:text-slate-200 " +
    "data-[state=active]:bg-k2-cyan/10 data-[state=active]:text-k2-cyan " +
    "data-[state=active]:shadow-[0_0_18px_rgba(0,217,163,0.18)] " +
    "data-[state=active]:border data-[state=active]:border-k2-cyan/30";

  return (
    <div className="crm-scope min-h-screen bg-[#02060f] text-slate-100">
      <DashboardHeader onMenuToggle={() => setMobileOpen(true)} />
      <DashboardSidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />

      <main className="md:pl-16 pt-14 relative">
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
              Win-back, remarketing e configurações de atendimento.
            </p>
          </header>

          <Tabs value={tab} onValueChange={(v) => setTabPersist(v as any)}>
            <TabsList
              className="inline-flex w-auto mb-6 h-auto p-1.5 gap-1 bg-slate-900/60 border border-white/10 backdrop-blur rounded-2xl animate-fade-in"
              style={{ animationDelay: "0.05s" }}
            >
              {visibleTopTabs.map(({ value, label, icon: Icon }) => (
                <TabsTrigger key={value} value={value} className={subTabsTriggerClass}>
                  <Icon className="h-4 w-4" />
                  <span className="hidden sm:inline text-sm font-medium">{label}</span>
                </TabsTrigger>
              ))}
            </TabsList>

            <TabsContent value="winback" className="mt-0 animate-fade-in">
              <Tabs value={winbackTab} onValueChange={(v) => setWinbackTabPersist(v as any)}>
                <TabsList className="inline-flex w-auto mb-6 h-auto p-1.5 gap-1 bg-slate-900/40 border border-white/10 backdrop-blur rounded-2xl">
                  {WINBACK_SUBTABS.map(({ value, label, icon: Icon }) => (
                    <TabsTrigger key={value} value={value} className={subTabsTriggerClass}>
                      <Icon className="h-4 w-4" />
                      <span className="hidden sm:inline text-sm font-medium">{label}</span>
                    </TabsTrigger>
                  ))}
                </TabsList>
                {WINBACK_SUBTABS.map(({ value, Component }) => (
                  <TabsContent key={value} value={value} className="mt-0 animate-fade-in">
                    <Component />
                  </TabsContent>
                ))}
              </Tabs>
            </TabsContent>

            <TabsContent value="renovacao" className="mt-0 animate-fade-in">
              <AdminRenovacaoContratos />
            </TabsContent>

            <TabsContent value="retencao-final" className="mt-0 animate-fade-in">
              <AdminRetencaoFinal />
            </TabsContent>

            <TabsContent value="kommo" className="mt-0 animate-fade-in">
              <AdminKommo />
            </TabsContent>


            <TabsContent value="configuracoes" className="mt-0 animate-fade-in">
              <Tabs value={configTab} onValueChange={(v) => setConfigTabPersist(v as any)}>
                <TabsList className="inline-flex w-auto mb-6 h-auto p-1.5 gap-1 bg-slate-900/40 border border-white/10 backdrop-blur rounded-2xl">
                  {CONFIG_SUBTABS.map(({ value, label, icon: Icon }) => (
                    <TabsTrigger key={value} value={value} className={subTabsTriggerClass}>
                      <Icon className="h-4 w-4" />
                      <span className="hidden sm:inline text-sm font-medium">{label}</span>
                    </TabsTrigger>
                  ))}
                </TabsList>
                {CONFIG_SUBTABS.map(({ value, Component }) => (
                  <TabsContent key={value} value={value} className="mt-0 animate-fade-in">
                    <Component />
                  </TabsContent>
                ))}
              </Tabs>
            </TabsContent>
          </Tabs>
        </div>
      </main>
    </div>
  );
}
