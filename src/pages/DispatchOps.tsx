import { useState, useMemo } from "react";
import { Loader2, RefreshCw, Radio } from "lucide-react";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import { useAuth } from "@/contexts/AuthContext";
import { useDispatchOps, type CampaignRow } from "@/hooks/useDispatchOps";
import DispatchTimeline from "@/components/dispatch-ops/DispatchTimeline";
import CampaignCard from "@/components/dispatch-ops/CampaignCard";
import AlertBanner from "@/components/dispatch-ops/AlertBanner";
import SpamOverlapCard from "@/components/dispatch-ops/SpamOverlapCard";
import ExecutiveSummary from "@/components/dispatch-ops/ExecutiveSummary";
import { CalendarMonthView } from "@/components/dispatch-ops/calendar/CalendarMonthView";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { pageBgClass } from "@/lib/theme";

const GRUPOS: Array<{ key: CampaignRow["grupo"]; label: string }> = [
  { key: "renovacao", label: "Renovação" },
  { key: "lembrete", label: "Lembrete" },
  { key: "k2cob", label: "K2Cob" },
  { key: "winback", label: "Winback / Churn" },
  { key: "agenda", label: "Agenda Instalação" },
  { key: "atlas", label: "Atlas" },
  { key: "outros", label: "Outros" },
];

export default function DispatchOps() {
  const { user } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { data, isLoading, isError, error, refetch, isFetching } = useDispatchOps();

  const isAllowed = user?.role === "admin" || user?.role === "supervisor";

  const campaigns = useMemo(() => data?.campaigns ?? [], [data]);
  const byGrupo = useMemo(() => {
    const map = new Map<string, CampaignRow[]>();
    for (const c of campaigns) {
      const arr = map.get(c.grupo) ?? [];
      arr.push(c);
      map.set(c.grupo, arr);
    }
    return map;
  }, [campaigns]);

  if (!isAllowed) {
    return (
      <div className={`min-h-screen ${pageBgClass} flex items-center justify-center`}>
        <div className="text-white/70 text-sm">Acesso restrito a admin/supervisor.</div>
      </div>
    );
  }

  return (
    <div className={pageBgClass}>
      <DashboardHeader onMenuToggle={() => setSidebarOpen(!sidebarOpen)} />
      <DashboardSidebar
        mobileOpen={sidebarOpen}
        onMobileClose={() => setSidebarOpen(false)}
      />
      <main className="md:ml-16 pt-14 min-h-screen">
        <div className="p-4 md:p-6 space-y-4 max-w-[1600px] w-full mx-auto">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h1 className="text-xl md:text-2xl font-bold text-white flex items-center gap-2">
                <Radio className="h-5 w-5 text-k2-cyan" />
                Dispatch Ops
              </h1>
              <p className="text-xs text-white/50">
                Painel unificado das campanhas de WhatsApp — atualização a cada 30s
              </p>
            </div>
            <button
              onClick={() => refetch()}
              className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white/70 hover:bg-white/10 flex items-center gap-2"
              disabled={isFetching}
            >
              <RefreshCw className={`h-3 w-3 ${isFetching ? "animate-spin" : ""}`} />
              Atualizar
            </button>
          </div>

          {isLoading && (
            <div className="flex items-center gap-2 text-white/60 text-sm">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando painel…
            </div>
          )}
          {isError && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-200">
              Erro ao carregar: {(error as Error)?.message}
            </div>
          )}

          <Tabs defaultValue="painel" className="space-y-4">
            <TabsList className="bg-white/5 border border-white/10">
              <TabsTrigger value="painel">Painel</TabsTrigger>
              <TabsTrigger value="resumo">Resumo Executivo</TabsTrigger>
              <TabsTrigger value="calendario">Calendário de disparos</TabsTrigger>
            </TabsList>


            <TabsContent value="painel" className="space-y-4 mt-0">
              {data && (
                <>
                  <AlertBanner campaigns={campaigns} />

                  <section>
                    <h2 className="text-sm font-semibold text-white/80 mb-2">Timeline do dia</h2>
                    <DispatchTimeline campaigns={campaigns} />
                  </section>

                  {GRUPOS.map(({ key, label }) => {
                    const list = byGrupo.get(key) ?? [];
                    if (list.length === 0) return null;
                    return (
                      <section key={key}>
                        <h2 className="text-sm font-semibold text-white/80 mb-2">
                          {label} <span className="text-white/40 font-normal">· {list.length}</span>
                        </h2>
                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                          {list.map((c) => (
                            <CampaignCard key={c.key} c={c} />
                          ))}
                        </div>
                      </section>
                    );
                  })}

                  <section>
                    <SpamOverlapCard />
                  </section>

                  <div className="text-[10px] text-white/30 text-right">
                    Gerado em {new Date(data.generated_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}
                  </div>
                </>
              )}
            </TabsContent>

            <TabsContent value="resumo" className="mt-0">
              <ExecutiveSummary />
            </TabsContent>

            <TabsContent value="calendario" className="mt-0">
              <CalendarMonthView />
            </TabsContent>
          </Tabs>
        </div>
      </main>
    </div>
  );
}

