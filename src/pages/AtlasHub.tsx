import { lazy, Suspense, useState } from "react";
import { useSearchParams, Navigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import { Bot, Radar, Music, Rocket, Database } from "lucide-react";
import { cn } from "@/lib/utils";

const CopilotPage = lazy(() => import("@/modules/atlas/copilot/CopilotPage"));
const RadarComercialPage = lazy(() => import("@/modules/atlas/radar-comercial/RadarComercialPage"));
const MaestroPage = lazy(() => import("@/modules/atlas/maestro/MaestroPage"));
const AtlasPilotoPageInner = lazy(() => import("@/pages/AtlasPiloto"));
const AtlasBaseDataStonePage = lazy(() => import("@/pages/AtlasBaseDataStone"));

const TABS = [
  { id: "copilot", label: "Copilot", icon: Bot },
  { id: "radar", label: "Radar", icon: Radar },
  { id: "maestro", label: "Maestro", icon: Music },
  { id: "piloto", label: "Piloto", icon: Rocket },
  { id: "datastone", label: "Base Data Stone", icon: Database },
] as const;

type TabId = typeof TABS[number]["id"];

const ATLAS_ALLOWED_EMAIL = "edson@k2network.com.br";

export default function AtlasHub() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [mobileOpen, setMobileOpen] = useState(false);

  const raw = (params.get("tab") as TabId) || "copilot";
  const active: TabId = TABS.some((t) => t.id === raw) ? raw : "copilot";

  if (!user || user.email?.toLowerCase() !== ATLAS_ALLOWED_EMAIL) {
    return <Navigate to="/dashboard" replace />;
  }

  const setActive = (id: TabId) => {
    const next = new URLSearchParams(params);
    next.set("tab", id);
    setParams(next, { replace: true });
  };

  return (
    <div className="min-h-screen bg-[#040c20] text-slate-100">
      <DashboardHeader onMenuToggle={() => setMobileOpen((v) => !v)} />
      <DashboardSidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />

      <div className="md:pl-16 pt-14">
        <div className="border-b border-white/5 bg-[#040c20]/95 sticky top-14 z-20 backdrop-blur">
          <div className="flex items-center gap-1 overflow-x-auto px-3">
            {TABS.map((t) => {
              const Icon = t.icon;
              const isActive = active === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setActive(t.id)}
                  className={cn(
                    "flex items-center gap-2 px-3 py-2.5 text-sm border-b-2 whitespace-nowrap transition-colors",
                    isActive
                      ? "border-cyan-400 text-cyan-300"
                      : "border-transparent text-slate-400 hover:text-white",
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        <Suspense fallback={<div className="p-6 text-sm text-slate-400">Carregando...</div>}>
          {active === "copilot" && <CopilotPage />}
          {active === "radar" && <RadarComercialPage />}
          {active === "maestro" && <MaestroPage />}
          {active === "piloto" && <AtlasPilotoPageInner embedded />}
          {active === "datastone" && <AtlasBaseDataStonePage embedded />}
        </Suspense>
      </div>
    </div>
  );
}
