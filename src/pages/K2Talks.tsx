import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import DashboardSidebar from "@/components/DashboardSidebar";
import DashboardHeader from "@/components/DashboardHeader";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { MessagesSquare, ArrowRight, Headset, ShieldCheck, Loader2, LayoutGrid, BarChart3, Sparkles, Settings2, Users, CalendarDays, PhoneOff } from "lucide-react";
import { CalendarMonthView } from "@/components/dispatch-ops/calendar/CalendarMonthView";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { K2TalksDashboard } from "@/components/k2talks/K2TalksDashboard";
import { K2TalksPersonas } from "@/components/k2talks/K2TalksPersonas";
import { K2TalksQueuesAdmin } from "@/components/k2talks/K2TalksQueuesAdmin";
import K2TalksAgentWorkspace from "@/components/k2talks/K2TalksAgentWorkspace";
import IxcEnriquecerPage from "@/components/k2talks/IxcEnriquecerPage";
import K2TalksGlobalSearch from "@/components/k2talks/K2TalksGlobalSearch";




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

interface AgentInfo {
  user_id: string;
  full_name: string | null;
  avatar_url: string | null;
  online: boolean;
}

const K2Talks = () => {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const canManageQueues = user?.role === "admin" || user?.role === "supervisor" || user?.role === "cobranca";
  const isAdmin = user?.role === "admin";
  const hiddenTabs = new Set(user?.role !== "admin" ? (user?.hiddenTabs?.k2talks ?? []) : []);
  const showTab = {
    dashboard: canManageQueues && !hiddenTabs.has("dashboard"),
    atendimento: canManageQueues && !hiddenTabs.has("atendimento"),
    filas: !hiddenTabs.has("filas"),
    calendario: canManageQueues && !hiddenTabs.has("calendario"),
    ixc_enriquecer: canManageQueues && !hiddenTabs.has("ixc_enriquecer"),
    personas: isAdmin && !hiddenTabs.has("personas"),
    admin: isAdmin && !hiddenTabs.has("admin"),
  };
  const defaultTab =
    showTab.dashboard ? "dashboard"
    : showTab.atendimento ? "atendimento"
    : showTab.filas ? "filas"
    : showTab.calendario ? "calendario"
    : showTab.personas ? "personas"
    : "admin";
  const activeTab = searchParams.get("tab") || defaultTab;
  const onTabChange = (v: string) => {
    const next = new URLSearchParams(searchParams);
    next.set("tab", v);
    setSearchParams(next, { replace: true });
  };
  const [mobileOpen, setMobileOpen] = useState(false);
  const [queues, setQueues] = useState<Queue[]>([]);
  const [loading, setLoading] = useState(true);
  const [agentsByQueue, setAgentsByQueue] = useState<Record<string, AgentInfo[]>>({});
  const [filaByQueue, setFilaByQueue] = useState<Record<string, number>>({});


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
      const qs = ((data as any) ?? []) as Queue[];
      setQueues(qs);

      // Load agents per queue: explicit (k2talks_queue_agents) + presence-based fallback
      const ONLINE_WINDOW_MS = 5 * 60 * 1000;
      const cutoff = new Date(Date.now() - ONLINE_WINDOW_MS).toISOString();

      const [{ data: qa }, { data: presence }] = await Promise.all([
        supabase
          .from("k2talks_queue_agents" as any)
          .select("queue_key, user_id")
          .eq("active", true),
        supabase
          .from("k2cob_agent_presence" as any)
          .select("user_id, last_heartbeat, status")
          .eq("status", "online")
          .gte("last_heartbeat", cutoff),
      ]);

      const userIds = new Set<string>();
      ((qa as any[]) ?? []).forEach((r) => userIds.add(r.user_id));
      ((presence as any[]) ?? []).forEach((r) => userIds.add(r.user_id));

      const profilesById: Record<string, { full_name: string | null; avatar_url: string | null }> = {};
      if (userIds.size > 0) {
        const { data: profs } = await (supabase as any)
          .from("profiles_public")
          .select("user_id, name, avatar_url")
          .in("user_id", Array.from(userIds));
        ((profs as any[]) ?? []).forEach((p) => {
          profilesById[p.user_id] = { full_name: p.name, avatar_url: p.avatar_url };
        });
      }

      const onlineSet = new Set(((presence as any[]) ?? []).map((p) => p.user_id));
      const map: Record<string, AgentInfo[]> = {};
      const explicitAssignedKeys = new Set<string>();

      // Explicit assignments
      ((qa as any[]) ?? []).forEach((r) => {
        if (user?.id && r.user_id === user.id) explicitAssignedKeys.add(r.queue_key);
        const p = profilesById[r.user_id] || { full_name: null, avatar_url: null };
        (map[r.queue_key] ??= []).push({
          user_id: r.user_id,
          full_name: p.full_name,
          avatar_url: p.avatar_url,
          online: onlineSet.has(r.user_id),
        });
      });

      // Presence fallback for queues bound to k2cob backend (k2cob, retencao_final, ...)
      qs.forEach((q) => {
        const usesK2cobPresence =
          q.key === "k2cob" ||
          q.key === "retencao_final" ||
          (q as any).conversations_table?.startsWith?.("k2cob_") ||
          (q as any).send_function?.includes?.("k2cob") ||
          (q as any).send_function?.includes?.("renovacao");
        if (!usesK2cobPresence) return;
        const existing = new Set((map[q.key] ?? []).map((a) => a.user_id));
        onlineSet.forEach((uid) => {
          if (existing.has(uid)) return;
          const p = profilesById[uid] || { full_name: null, avatar_url: null };
          (map[q.key] ??= []).push({
            user_id: uid,
            full_name: p.full_name,
            avatar_url: p.avatar_url,
            online: true,
          });
        });
      });

      if (mounted) {
        setAgentsByQueue(map);
        setLoading(false);
      }

      // Carrega contagem de "em fila" por fila (clientes aguardando atendimento)
      try {
        const counts: Record<string, number> = {};
        const countQueues = canManageQueues ? qs : qs.filter((q) => explicitAssignedKeys.has(q.key));
        await Promise.all(
          countQueues.map(async (q: any) => {
            try {
              if (q.conversations_table === "k2cob_conversations") {
                const { count } = await (supabase as any)
                  .from("k2cob_conversations")
                  .select("id", { count: "exact", head: true })
                  .is("assigned_to", null)
                  .in("status", ["em_atendimento", "open", "pending", "waiting", "aguardando"]);
                counts[q.key] = count ?? 0;
              } else if (q.conversations_table === "contratos_renovacao") {
                const { count } = await (supabase as any)
                  .from("contratos_renovacao")
                  .select("id", { count: "exact", head: true })
                  .is("responsavel_user_id", null)
                  .in("status_negociacao", ["em_negociacao", "pendente", "iniciado"]);
                counts[q.key] = count ?? 0;
              } else if (q.conversations_table === "retencao_final_alvo") {
                // Alinhado com a aba Atendimento: conta conversas ativas em k2cob_conversations
                // (origem='retencao_final'), não alvos de disparo ainda sem resposta.
                const { count } = await (supabase as any)
                  .from("k2cob_conversations")
                  .select("id", { count: "exact", head: true })
                  .eq("origem", "retencao_final")
                  .is("assigned_to", null)
                  .in("status", ["em_atendimento", "open", "pending", "waiting", "aguardando"]);
                counts[q.key] = count ?? 0;
              } else {
                const { count } = await (supabase as any)
                  .from("whatsapp_conversations")
                  .select("id", { count: "exact", head: true })
                  .eq("queue_key", q.key)
                  .is("assigned_to", null)
                  .in("status", ["open", "handoff", "pending", "waiting"]);
                counts[q.key] = count ?? 0;
              }
            } catch {
              counts[q.key] = 0;
            }
          }),
        );
        if (mounted) setFilaByQueue(counts);
      } catch (e) {
        console.warn("loadFilaCounts failed", e);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [canManageQueues, user?.id]);

  const canAccess = (q: Queue) => {
    if (user?.role === "admin") return true;
    return q.allowed_roles.some((r) => user?.role === r);
  };

  const visible = queues.filter(canAccess);
  const initials = (name: string | null, uid: string) =>
    (name || uid).split(" ").map((p) => p[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();

  const assignedQueueKeys = useMemo(
    () => Object.entries(agentsByQueue)
      .filter(([, list]) => user?.id && list.some((a) => a.user_id === user.id))
      .map(([key]) => key),
    [agentsByQueue, user?.id],
  );

  if (!loading && !canManageQueues && assignedQueueKeys.length > 0) {
    return (
      <div className="crm-scope min-h-screen bg-[#02060f] text-slate-100">
        <DashboardHeader onMenuToggle={() => setMobileOpen(true)} />
        <DashboardSidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />
        <main className="md:pl-16 pt-14">
          <div className="max-w-[1800px] mx-auto p-3 md:p-6">
            <K2TalksAgentWorkspace
              initialQueueKey={assignedQueueKeys.length === 1 ? assignedQueueKeys[0] : undefined}
            />
          </div>
        </main>
      </div>
    );
  }


  return (
    <div className="crm-scope min-h-screen bg-[#02060f] text-slate-100">
      <DashboardHeader onMenuToggle={() => setMobileOpen(true)} />
      <DashboardSidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />

      <main className="md:pl-16 pt-14">
        <div className="max-w-[1800px] mx-auto p-3 md:p-6">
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

          <Tabs value={activeTab} onValueChange={onTabChange} className="w-full">
            <div className="-mx-3 md:mx-0 overflow-x-auto mb-4">
              <TabsList className="w-max">
                {showTab.dashboard && (
                  <TabsTrigger value="dashboard" className="gap-2">
                    <BarChart3 className="h-4 w-4" />
                    <span className="hidden sm:inline">Dashboard</span>
                  </TabsTrigger>
                )}
                {showTab.atendimento && (
                  <TabsTrigger value="atendimento" className="gap-2">
                    <MessagesSquare className="h-4 w-4" />
                    <span className="hidden sm:inline">Atendimento</span>
                  </TabsTrigger>
                )}
                {showTab.filas && (
                  <TabsTrigger value="filas" className="gap-2">
                    <LayoutGrid className="h-4 w-4" />
                    <span className="hidden sm:inline">Filas</span>
                  </TabsTrigger>
                )}
                {showTab.calendario && (
                  <TabsTrigger value="calendario" className="gap-2">
                    <CalendarDays className="h-4 w-4" />
                    <span className="hidden sm:inline">Calendário</span>
                  </TabsTrigger>
                )}
                {showTab.ixc_enriquecer && (
                  <TabsTrigger value="ixc-enriquecer" className="gap-2">
                    <PhoneOff className="h-4 w-4" />
                    <span className="hidden sm:inline">IXC Enriquecer</span>
                  </TabsTrigger>
                )}
                {showTab.personas && (
                  <TabsTrigger value="personas" className="gap-2">
                    <Sparkles className="h-4 w-4" />
                    <span className="hidden sm:inline">Personas</span>
                  </TabsTrigger>
                )}
                {showTab.admin && (
                  <TabsTrigger value="admin" className="gap-2">
                    <Settings2 className="h-4 w-4" />
                    <span className="hidden sm:inline">Admin</span>
                  </TabsTrigger>
                )}
              </TabsList>
            </div>

            {showTab.atendimento && (
              <TabsContent value="atendimento" className="-mx-3 md:-mx-6">
                <div className="px-3 md:px-4">
                  <K2TalksAgentWorkspace allowQueueFilter />
                </div>
              </TabsContent>
            )}

            {showTab.calendario && (
              <TabsContent value="calendario">
                <CalendarMonthView />
              </TabsContent>
            )}

            {showTab.ixc_enriquecer && (
              <TabsContent value="ixc-enriquecer">
                <IxcEnriquecerPage />
              </TabsContent>
            )}

            <TabsContent value="filas">
              {!loading && visible.length > 0 && <K2TalksGlobalSearch queues={visible as any} />}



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
                    const agents = agentsByQueue[q.key] ?? [];
                    const onlineCount = agents.filter((a) => a.online).length;
                    const shown = agents.slice(0, 5);
                    return (
                      <Link key={q.key} to={route} className="group">
                        <Card
                          className="relative p-5 h-full bg-slate-900/70 border border-slate-700/60 hover:bg-slate-900 transition-all overflow-hidden"
                          style={{
                            borderTopColor: color,
                            borderTopWidth: 4,
                            boxShadow: `0 1px 0 0 ${color}22 inset`,
                          }}
                        >
                          <div
                            className="absolute inset-x-0 top-0 h-24 opacity-40 pointer-events-none"
                            style={{
                              background: `radial-gradient(120% 80% at 0% 0%, ${color}33, transparent 60%)`,
                            }}
                          />

                          <div className="relative flex items-start justify-between mb-3">
                            <div
                              className="h-12 w-12 rounded-xl flex items-center justify-center ring-1"
                              style={{
                                backgroundColor: `${color}26`,
                                color: color,
                                boxShadow: `inset 0 0 0 1px ${color}55`,
                              }}
                            >
                              <Icon className="h-6 w-6" />
                            </div>
                            <div className="flex items-center gap-2">
                              <Badge
                                className="text-[10px] font-semibold border-0 px-2 py-0.5"
                                style={{ backgroundColor: `${color}26`, color: color, boxShadow: `inset 0 0 0 1px ${color}55` }}
                                title="Clientes aguardando atendimento"
                              >
                                {(filaByQueue[q.key] ?? 0).toLocaleString("pt-BR")} em fila
                              </Badge>
                              <ArrowRight
                                className="h-4 w-4 text-slate-500 group-hover:translate-x-1 transition-all"
                              />
                            </div>
                          </div>

                          <h3 className="relative text-lg font-bold tracking-tight text-white flex items-center gap-2">
                            {q.name}
                            {q.is_default && (
                              <Badge
                                className="text-[9px] uppercase font-semibold border-0"
                                style={{ backgroundColor: `${color}33`, color: color }}
                              >
                                Default
                              </Badge>
                            )}
                          </h3>
                          <p className="relative text-sm text-slate-300 mt-1.5 line-clamp-2 min-h-[2.5rem] leading-snug">
                            {q.description}
                          </p>

                          {agents.length > 0 && (
                            <div className="relative mt-4 pt-3 border-t border-slate-700/60">
                              <div className="flex items-center justify-between mb-2">
                                <span className="text-xs font-medium text-slate-200 flex items-center gap-1.5">
                                  <Users className="h-3.5 w-3.5" />
                                  Agentes
                                </span>
                                <span className="text-xs text-slate-400">
                                  <span className="text-emerald-400 font-bold">{onlineCount}</span>
                                  <span className="text-slate-500"> online · </span>
                                  <span className="text-slate-300 font-medium">{agents.length}</span>
                                  <span className="text-slate-500"> total</span>
                                </span>
                              </div>
                              <div className="flex items-center -space-x-2">
                                {shown.map((a) => (
                                  <div key={a.user_id} className="relative" title={a.full_name || a.user_id}>
                                    <Avatar className="h-8 w-8 border-2 border-slate-900 ring-1 ring-slate-700">
                                      {a.avatar_url && <AvatarImage src={a.avatar_url} />}
                                      <AvatarFallback className="text-[11px] font-semibold bg-slate-700 text-slate-100">
                                        {initials(a.full_name, a.user_id)}
                                      </AvatarFallback>
                                    </Avatar>
                                    <span
                                      className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-slate-900 ${
                                        a.online ? "bg-emerald-400" : "bg-slate-500"
                                      }`}
                                    />
                                  </div>
                                ))}
                                {agents.length > shown.length && (
                                  <div className="h-8 w-8 rounded-full bg-slate-700 border-2 border-slate-900 flex items-center justify-center text-[11px] font-semibold text-slate-100">
                                    +{agents.length - shown.length}
                                  </div>
                                )}
                              </div>
                            </div>
                          )}

                          <div className="relative mt-4 pt-3 border-t border-slate-700/60 flex items-center justify-between text-xs">
                            <span className="text-slate-400">
                              Persona:{" "}
                              <span className="text-white font-semibold">{q.persona_name}</span>
                            </span>
                            {q.persona_role && (
                              <Badge
                                className="text-[10px] font-semibold border-0"
                                style={{ backgroundColor: `${color}26`, color: color }}
                              >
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

            {canManageQueues && (
              <>
                <TabsContent value="dashboard">
                  <K2TalksDashboard />
                </TabsContent>
              </>
            )}
            {user?.role === "admin" && (
              <>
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
