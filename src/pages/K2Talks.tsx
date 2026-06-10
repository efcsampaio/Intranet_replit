import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import DashboardSidebar from "@/components/DashboardSidebar";
import DashboardHeader from "@/components/DashboardHeader";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { MessagesSquare, ArrowRight, Headset, ShieldCheck, Loader2, LayoutGrid, BarChart3, Sparkles, Settings2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { K2TalksDashboard } from "@/components/k2talks/K2TalksDashboard";
import { K2TalksPersonas } from "@/components/k2talks/K2TalksPersonas";
import { K2TalksQueuesAdmin } from "@/components/k2talks/K2TalksQueuesAdmin";



interface Queue {
  key: string;
  name: string;
  description: string | null;
  persona_name: string;
  persona_role: string | null;
  allowed_roles: string[];
  route_path: string | null;
  icon: string | null;
  color: string | null;
  is_default: boolean;
}

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  Headset,
  ShieldCheck,
  MessagesSquare,
};

const K2Talks = () => {
  const { user } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [queues, setQueues] = useState<Queue[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const { data } = await supabase
        .from("k2talks_queues" as any)
        .select("*")
        .eq("active", true)
        .order("is_default", { ascending: false })
        .order("name");
      if (!mounted) return;
      setQueues(((data as any) ?? []) as Queue[]);
      setLoading(false);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const canAccess = (q: Queue) => {
    if (user?.role === "admin") return true;
    return q.allowed_roles.some((r) => user?.role === r);
  };

  const visible = queues.filter(canAccess);

  return (
    <div className="crm-scope min-h-screen bg-[#02060f] text-slate-100">
      <DashboardHeader onMenuToggle={() => setMobileOpen(true)} />
      <DashboardSidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />

      <main className="md:pl-16 pt-14">
        <div className="max-w-[1400px] mx-auto p-3 md:p-6">
          <div className="mb-6">
            <h1 className="text-2xl md:text-3xl font-bold text-foreground flex items-center gap-3">
              <MessagesSquare className="h-7 w-7 text-cyan-400" />
              K2Talks
              <Badge variant="secondary" className="text-[10px] uppercase tracking-wide">
                Hub WhatsApp
              </Badge>
            </h1>
            <p className="text-muted-foreground text-sm mt-1">
              Central de atendimento WhatsApp por fila — Meta Cloud API unificada
            </p>
          </div>

          <Tabs defaultValue="filas" className="w-full">
            <TabsList className="mb-4">
              <TabsTrigger value="filas" className="gap-2">
                <LayoutGrid className="h-4 w-4" />
                Filas
              </TabsTrigger>
              {user?.role === "admin" && (
                <>
                  <TabsTrigger value="dashboard" className="gap-2">
                    <BarChart3 className="h-4 w-4" />
                    Dashboard
                  </TabsTrigger>
                  <TabsTrigger value="personas" className="gap-2">
                    <Sparkles className="h-4 w-4" />
                    Personas
                  </TabsTrigger>
                  <TabsTrigger value="admin" className="gap-2">
                    <Settings2 className="h-4 w-4" />
                    Admin
                  </TabsTrigger>
                </>
              )}

            </TabsList>

            <TabsContent value="filas">
              {loading ? (
                <div className="flex items-center justify-center py-16 text-muted-foreground">
                  <Loader2 className="h-5 w-5 animate-spin mr-2" />
                  Carregando filas...
                </div>
              ) : visible.length === 0 ? (
                <Card className="p-8 text-center text-muted-foreground">
                  Nenhuma fila disponível para o seu perfil.
                </Card>
              ) : (
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {visible.map((q) => {
                    const Icon = (q.icon && ICONS[q.icon]) || MessagesSquare;
                    const color = q.color || "#06b6d4";
                    const route = `/k2talks/${q.key}`;
                    return (
                      <Link key={q.key} to={route} className="group">
                        <Card
                          className="p-5 h-full border-slate-800 bg-slate-900/40 hover:border-cyan-500/40 hover:bg-slate-900/60 transition-all"
                          style={{ borderTopColor: color, borderTopWidth: 3 }}
                        >
                          <div className="flex items-start justify-between mb-3">
                            <div
                              className="h-11 w-11 rounded-lg flex items-center justify-center"
                              style={{ backgroundColor: `${color}1a` }}
                            >
                              <Icon className="h-6 w-6" />
                            </div>
                            <ArrowRight className="h-4 w-4 text-muted-foreground group-hover:text-cyan-400 group-hover:translate-x-1 transition-all" />
                          </div>
                          <h3 className="text-base font-semibold flex items-center gap-2">
                            {q.name}
                            {q.is_default && (
                              <Badge variant="outline" className="text-[9px] uppercase">
                                Default
                              </Badge>
                            )}
                          </h3>
                          <p className="text-xs text-muted-foreground mt-1 line-clamp-2 min-h-[2rem]">
                            {q.description}
                          </p>
                          <div className="mt-3 pt-3 border-t border-slate-800 flex items-center justify-between text-[11px] text-muted-foreground">
                            <span>
                              Persona:{" "}
                              <span className="text-slate-300 font-medium">{q.persona_name}</span>
                            </span>
                            {q.persona_role && (
                              <Badge variant="secondary" className="text-[9px]">
                                {q.persona_role}
                              </Badge>
                            )}
                          </div>
                        </Card>
                      </Link>
                    );
                  })}
                </div>
              )}
            </TabsContent>

            {user?.role === "admin" && (
              <>
                <TabsContent value="dashboard">
                  <K2TalksDashboard />
                </TabsContent>
                <TabsContent value="personas">
                  <K2TalksPersonas />
                </TabsContent>
                <TabsContent value="admin">
                  <K2TalksQueuesAdmin />
                </TabsContent>
              </>
            )}
          </Tabs>



          <Card className="mt-6 p-4 border-cyan-500/20 bg-cyan-500/5">
            <h3 className="text-sm font-semibold text-cyan-200 mb-1">Sobre o K2Talks</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Hub unificado para todas as filas de atendimento WhatsApp da intranet.
              Compartilha um único número Meta Cloud API entre filas, com guarda global de
              compliance (blacklist, opt-out, throttle). Cada fila mantém sua persona e
              tabelas próprias — sem impacto nas operações já existentes do K2Cob e
              Retenção Final.
            </p>
          </Card>
        </div>
      </main>
    </div>
  );
};

export default K2Talks;
