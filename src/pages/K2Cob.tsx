import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import DashboardSidebar from "@/components/DashboardSidebar";
import DashboardHeader from "@/components/DashboardHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Headset,
  LogIn,
  LogOut,
  Users,
  Circle,
  Coffee,
  ShieldCheck,
  Loader2,
  BookOpen,
  MessagesSquare,
  LayoutDashboard,
  Activity,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useK2CobPresence, AgentStatus } from "@/hooks/useK2CobPresence";
import { useK2CobOnlineAgents } from "@/hooks/useK2Cob";
import { useIsK2TalksQueueSupervisor } from "@/hooks/useIsK2TalksAgent";
import K2CobAgentWorkspace from "@/components/k2cob/K2CobAgentWorkspace";
import K2CobSupervisorDashboard from "@/components/k2cob/K2CobSupervisorDashboard";
import K2CobRegrasNegocioDialog from "@/components/k2cob/K2CobRegrasNegocioDialog";
import K2CobAutoDispatchToggle from "@/components/k2cob/K2CobAutoDispatchToggle";
import K2CobDispatchFlowModal from "@/components/k2cob/K2CobDispatchFlowModal";
import K2CobAnalyticsDashboard from "@/components/k2cob/K2CobAnalyticsDashboard";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { DEV_USER_EMAIL } from "@/config/devFlags";

const agentStatusMeta: Record<AgentStatus, { label: string; dot: string; text: string }> = {
  online: { label: "Online", dot: "bg-emerald-500", text: "text-emerald-400" },
  pausa: { label: "Em pausa", dot: "bg-amber-500", text: "text-amber-400" },
  offline: { label: "Offline", dot: "bg-slate-500", text: "text-slate-400" },
};

const K2Cob = () => {
  const { user } = useAuth();
  const isK2TalksAgent = useIsK2TalksQueueSupervisor("k2cob");
  // Supervisores/admins globais OU agentes de qualquer fila do K2Talks recebem
  // o mesmo nível de permissão (atender, transferir, ver supervisão, etc.).
  const isSupervisorRole =
    user?.role === "supervisor" || user?.role === "admin" || user?.role === "cobranca" || isK2TalksAgent;
  const [searchParams, setSearchParams] = useSearchParams();
  const [supervisorAsAgent, setSupervisorAsAgent] = useState(
    () => searchParams.get("view") === "agente",
  );
  const isSupervisorView = isSupervisorRole && !supervisorAsAgent;

  const [mobileOpen, setMobileOpen] = useState(false);
  const [sessionActive, setSessionActive] = useState(false);
  const [regrasOpen, setRegrasOpen] = useState(false);
  const [fluxoOpen, setFluxoOpen] = useState(false);
  const { status, loading, setStatus } = useK2CobPresence(sessionActive && !isSupervisorView);
  const agents = useK2CobOnlineAgents();

  // Supervisor entrando como agente via deep-link (?view=agente): apenas ativa a sessão;
  // o status persistido (online/pausa) é restaurado pelo próprio hook useK2CobPresence.
  useEffect(() => {
    if (isSupervisorRole && supervisorAsAgent && !sessionActive) {
      setSessionActive(true);
    }
  }, [isSupervisorRole, supervisorAsAgent, sessionActive]);

  const toggleSupervisorMode = async (asAgent: boolean) => {
    setSupervisorAsAgent(asAgent);
    const next = new URLSearchParams(searchParams);
    if (asAgent) next.set("view", "agente"); else next.delete("view");
    setSearchParams(next, { replace: true });
    if (asAgent) {
      if (!sessionActive) setSessionActive(true);
      // Não força "pausa": se já existe presença online no banco, ela é mantida.
    } else {
      await setStatus("offline").catch(() => {});
      setSessionActive(false);
    }
  };


  const [loginEmail, setLoginEmail] = useState(user?.email ?? "");
  const [loginPassword, setLoginPassword] = useState("");
  const [authLoading, setAuthLoading] = useState(false);

  const startSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const email = loginEmail.trim().toLowerCase();
    if (email !== user.email.toLowerCase()) {
      toast.error("Use o e-mail da sua conta da intranet.");
      return;
    }
    if (!loginPassword) {
      toast.error("Informe a senha.");
      return;
    }
    setAuthLoading(true);
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password: loginPassword,
    });
    setAuthLoading(false);
    if (error) {
      toast.error("Credenciais inválidas.");
      return;
    }
    setLoginPassword("");
    setSessionActive(true);
    await setStatus("pausa");
    toast.success("Sessão iniciada. Mude para Online para receber atendimentos.");
  };

  const handleStatusChange = async (next: AgentStatus) => {
    if (next === "offline") {
      await setStatus("offline");
      setSessionActive(false);
    } else {
      await setStatus(next);
    }
  };

  return (
    <div className="crm-scope min-h-screen bg-[#02060f] text-slate-100">
      <DashboardHeader onMenuToggle={() => setMobileOpen(true)} />
      <DashboardSidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />

      <main className="md:pl-16 pt-14">
        <div className="max-w-[1600px] mx-auto p-3 md:p-6">
          {/* Header */}
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-4">
            <div>
              <h1 className="text-2xl md:text-3xl font-bold text-foreground flex items-center gap-3">
                <Headset className="h-7 w-7 text-cyan-400" />
                Cobrança
                {isSupervisorView && (
                  <Badge variant="secondary" className="text-[10px] uppercase tracking-wide">
                    Supervisão
                  </Badge>
                )}
              </h1>
              <p className="text-muted-foreground text-sm mt-1">
                {isSupervisorView
                  ? "Visão de supervisão — fila, performance e status por agente"
                  : "Central de cobrança ativa — recuperação de clientes em atraso"}
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap w-full md:w-auto">
              {user?.role === "admin" && <K2CobAutoDispatchToggle />}

              {(user?.role === "admin" || user?.role === "supervisor" || user?.role === "cobranca" || isK2TalksAgent) && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setFluxoOpen(true)}
                  className="border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10 hover:text-emerald-200"
                >
                  <Activity className="h-4 w-4 mr-2" />
                  Fluxo de disparos
                </Button>
              )}


              <Button
                variant="outline"
                size="sm"
                onClick={() => setRegrasOpen(true)}
                className="border-cyan-500/30 text-cyan-300 hover:bg-cyan-500/10 hover:text-cyan-200"
              >
                <BookOpen className="h-4 w-4 mr-2" />
                Regras de negócio
              </Button>

              {isSupervisorRole && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => toggleSupervisorMode(!supervisorAsAgent)}
                  className="border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10 hover:text-emerald-200"
                >
                  {supervisorAsAgent ? (
                    <>
                      <LayoutDashboard className="h-4 w-4 mr-2" />
                      Voltar à supervisão
                    </>
                  ) : (
                    <>
                      <MessagesSquare className="h-4 w-4 mr-2" />
                      Atender como agente
                    </>
                  )}
                </Button>
              )}


              {sessionActive && !isSupervisorView && (
                <>
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 text-xs">
                    <Users className="h-3.5 w-3.5 text-emerald-300" />
                    <span className="text-emerald-200">Online:</span>
                    <span className="font-semibold text-emerald-100">{agents.length}</span>
                  </div>

                  <Select
                    value={status}
                    onValueChange={(v) => handleStatusChange(v as AgentStatus)}
                    disabled={loading}
                  >
                    <SelectTrigger className="w-[150px] md:w-[180px]">
                      <span className="flex items-center gap-2">
                        <Circle
                          className={`h-2.5 w-2.5 fill-current ${agentStatusMeta[status].text}`}
                        />
                        <SelectValue />
                      </span>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="online">
                        <span className="flex items-center gap-2">
                          <Circle className="h-2.5 w-2.5 fill-current text-emerald-400" />
                          Online
                        </span>
                      </SelectItem>
                      <SelectItem value="pausa">
                        <span className="flex items-center gap-2">
                          <Coffee className="h-3.5 w-3.5 text-amber-400" />
                          Em pausa
                        </span>
                      </SelectItem>
                      <SelectItem value="offline">
                        <span className="flex items-center gap-2">
                          <LogOut className="h-3.5 w-3.5 text-red-400" />
                          Deslogar
                        </span>
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </>
              )}
            </div>
          </div>

          {isSupervisorView ? (
            (user?.role === "admin" || user?.email?.toLowerCase() === DEV_USER_EMAIL) ? (
              (() => {
                const hidden = new Set(user?.hiddenTabs?.k2cob ?? []);
                const showAnalytics = !hidden.has("analytics");
                const showSupervisao = !hidden.has("supervisao");
                if (!showAnalytics && showSupervisao) return <K2CobSupervisorDashboard />;
                return (
                  <Tabs defaultValue="supervisao" className="w-full">
                    <TabsList className="mb-3">
                      {showSupervisao && <TabsTrigger value="supervisao">Supervisão</TabsTrigger>}
                      {showAnalytics && <TabsTrigger value="analytics">Analytics</TabsTrigger>}
                    </TabsList>
                    {showSupervisao && (
                      <TabsContent value="supervisao" className="mt-0">
                        <K2CobSupervisorDashboard />
                      </TabsContent>
                    )}
                    {showAnalytics && (
                      <TabsContent value="analytics" className="mt-0">
                        <K2CobAnalyticsDashboard />
                      </TabsContent>
                    )}
                  </Tabs>
                );
              })()
            ) : (
              <K2CobSupervisorDashboard />
            )
          ) : !sessionActive ? (
            <div className="flex items-center justify-center min-h-[60vh]">
              <Card className="p-8 w-full max-w-md">
                <div className="text-center">
                  <div className="mx-auto h-14 w-14 rounded-full bg-cyan-500/10 flex items-center justify-center mb-4">
                    <ShieldCheck className="h-7 w-7 text-cyan-400" />
                  </div>
                  <h2 className="text-xl font-semibold mb-1">Iniciar sessão de atendimento</h2>
                  <p className="text-sm text-muted-foreground mb-6">
                    Confirme suas credenciais para entrar como agente.
                  </p>
                </div>
                <form onSubmit={startSession} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="k2cob-email">Usuário (e-mail)</Label>
                    <Input
                      id="k2cob-email"
                      type="email"
                      autoComplete="username"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      required
                      maxLength={255}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="k2cob-password">Senha</Label>
                    <Input
                      id="k2cob-password"
                      type="password"
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      required
                      maxLength={128}
                    />
                  </div>
                  <Button
                    type="submit"
                    size="lg"
                    className="w-full bg-cyan-500 hover:bg-cyan-600 text-white"
                    disabled={authLoading || loading}
                  >
                    {authLoading ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <LogIn className="h-4 w-4 mr-2" />
                    )}
                    Entrar como agente
                  </Button>
                </form>
                <p className="text-[11px] text-muted-foreground mt-4 text-center">
                  Ao entrar, seu status inicia em <span className="text-amber-400">Em pausa</span>.
                  Mude para Online quando estiver pronto para receber clientes.
                </p>
              </Card>
            </div>
          ) : (
            <>
              {status === "pausa" && (
                <Card className="p-3 mb-3 border-amber-500/30 bg-amber-500/5">
                  <p className="text-xs text-amber-200">
                    Você está em pausa. Novos clientes não serão atribuídos a você até voltar para
                    Online.
                  </p>
                </Card>
              )}

              <K2CobAgentWorkspace />
            </>
          )}
        </div>
      </main>

      <K2CobRegrasNegocioDialog open={regrasOpen} onOpenChange={setRegrasOpen} />
      <K2CobDispatchFlowModal open={fluxoOpen} onClose={() => setFluxoOpen(false)} />
    </div>
  );
};

export default K2Cob;
