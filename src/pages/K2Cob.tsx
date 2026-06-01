import { useState } from "react";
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
  MessageSquareDashed,
  Circle,
  Coffee,
  ShieldCheck,
  Loader2,
  BookOpen,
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
import { useK2CobConversations, useK2CobOnlineAgents, type K2CobConversation } from "@/hooks/useK2Cob";
import K2CobChatPanel from "@/components/k2cob/K2CobChatPanel";
import K2CobAlvoKpis from "@/components/k2cob/K2CobAlvoKpis";
import K2CobSupervisorDashboard from "@/components/k2cob/K2CobSupervisorDashboard";
import K2CobRegrasNegocioDialog from "@/components/k2cob/K2CobRegrasNegocioDialog";

const convStatusLabel: Record<string, { label: string; cls: string }> = {
  aguardando: { label: "Aguardando", cls: "bg-amber-500/15 text-amber-400 border-amber-500/30" },
  em_atendimento: { label: "Em atendimento", cls: "bg-cyan-500/15 text-cyan-400 border-cyan-500/30" },
  encerrada: { label: "Encerrada", cls: "bg-muted text-muted-foreground" },
};

const agentStatusMeta: Record<AgentStatus, { label: string; dot: string; text: string }> = {
  online: { label: "Online", dot: "bg-emerald-500", text: "text-emerald-400" },
  pausa: { label: "Em pausa", dot: "bg-amber-500", text: "text-amber-400" },
  offline: { label: "Offline", dot: "bg-slate-500", text: "text-slate-400" },
};

const K2Cob = () => {
  const { user } = useAuth();
  const isSupervisorView = user?.role === "supervisor" || user?.role === "admin";
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sessionActive, setSessionActive] = useState(false);
  const [openConvId, setOpenConvId] = useState<string | null>(null);
  const [regrasOpen, setRegrasOpen] = useState(false);
  const { status, loading, setStatus } = useK2CobPresence(sessionActive && !isSupervisorView);
  const { conversations, loading: loadingConv } = useK2CobConversations();
  const agents = useK2CobOnlineAgents();
  const openConv = conversations.find((c) => c.id === openConvId) ?? null;

  const aguardando = conversations.filter((c) => c.status === "aguardando");
  const minhas = conversations.filter(
    (c) => c.status === "em_atendimento" && c.assigned_to === user?.id,
  );
  const outras = conversations.filter(
    (c) => c.status === "em_atendimento" && c.assigned_to !== user?.id,
  );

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
    // entra em pausa: operador precisa mudar para Online manualmente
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
        <div className="max-w-7xl mx-auto p-4 md:p-8">
          {/* Header */}
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-6">
            <div>
              <h1 className="text-2xl md:text-3xl font-bold text-foreground flex items-center gap-3">
                <Headset className="h-7 w-7 text-cyan-400" />
                K2Cob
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

            <div className="flex items-center gap-3 flex-wrap">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setRegrasOpen(true)}
                className="border-cyan-500/30 text-cyan-300 hover:bg-cyan-500/10 hover:text-cyan-200"
              >
                <BookOpen className="h-4 w-4 mr-2" />
                Regras de negócio
              </Button>

              {sessionActive && !isSupervisorView && (
                <>
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-md border border-border/50 bg-card/50 text-xs">
                    <Users className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="text-muted-foreground">Online:</span>
                    <span className="font-semibold">{agents.length}</span>
                  </div>

                  <Select
                    value={status}
                    onValueChange={(v) => handleStatusChange(v as AgentStatus)}
                    disabled={loading}
                  >
                    <SelectTrigger className="w-[180px]">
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
            <K2CobSupervisorDashboard />
          ) : !sessionActive ? (
            // Gate de login do agente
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
              {/* KPIs da carteira de cobrança */}
              <K2CobAlvoKpis />

              {/* Status banner */}
              {status === "pausa" && (
                <Card className="p-4 mb-6 border-amber-500/30 bg-amber-500/5">
                  <p className="text-sm text-amber-200">
                    Você está em pausa. Novos clientes não serão atribuídos a você até voltar para
                    Online.
                  </p>
                </Card>
              )}

              {/* 3 colunas */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <ConvColumn
                  title="Aguardando"
                  empty="Nenhum cliente aguardando"
                  items={aguardando}
                  loading={loadingConv}
                  accent="amber"
                  onSelect={(c) => setOpenConvId(c.id)}
                />
                <ConvColumn
                  title="Meus atendimentos"
                  empty="Você não tem conversas ativas"
                  items={minhas}
                  loading={loadingConv}
                  accent="cyan"
                  onSelect={(c) => setOpenConvId(c.id)}
                />
                <ConvColumn
                  title="Em atendimento (outros)"
                  empty="Sem outros atendimentos no momento"
                  items={outras}
                  loading={loadingConv}
                  accent="slate"
                  dim
                  onSelect={(c) => setOpenConvId(c.id)}
                />
              </div>

              {conversations.length === 0 && !loadingConv && (
                <Card className="p-8 mt-6 border-dashed bg-card/30 text-center">
                  <MessageSquareDashed className="h-10 w-10 text-muted-foreground mx-auto mb-3" />
                  <h3 className="font-semibold mb-1">Sem conversas ainda</h3>
                  <p className="text-sm text-muted-foreground">
                    Os clientes aparecerão aqui após o disparo do mailing IXC e quando responderem
                    no WhatsApp.
                  </p>
                </Card>
              )}
            </>
          )}
        </div>
      </main>

      <K2CobChatPanel
        conversation={openConv}
        onClose={() => setOpenConvId(null)}
      />

      <K2CobRegrasNegocioDialog open={regrasOpen} onOpenChange={setRegrasOpen} />
    </div>
  );
};

function ConvColumn({
  title,
  empty,
  items,
  loading,
  accent,
  dim,
  onSelect,
}: {
  title: string;
  empty: string;
  items: any[];
  loading: boolean;
  accent: "amber" | "cyan" | "slate";
  dim?: boolean;
  onSelect?: (c: any) => void;
}) {
  const dot =
    accent === "amber" ? "bg-amber-400" : accent === "cyan" ? "bg-cyan-400" : "bg-slate-500";
  return (
    <Card className={`p-4 ${dim ? "opacity-70" : ""}`}>
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${dot}`} />
          <h2 className="font-semibold text-sm">{title}</h2>
        </div>
        <Badge variant="secondary" className="text-xs">
          {items.length}
        </Badge>
      </div>

      {loading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-14 rounded-md bg-muted/30 animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <p className="text-xs text-muted-foreground py-6 text-center">{empty}</p>
      ) : (
        <ul className="space-y-2">
          {items.map((c) => (
            <li
              key={c.id}
              onClick={() => onSelect?.(c)}
              className="rounded-md border border-border/50 bg-background/40 p-3 hover:border-cyan-500/40 cursor-pointer transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium text-sm truncate">
                    {c.client_name || c.phone}
                  </div>
                  <div className="text-[11px] text-muted-foreground truncate">{c.phone}</div>
                </div>
                {c.unread_count > 0 && (
                  <span className="shrink-0 text-[10px] bg-cyan-500 text-white rounded-full px-1.5 py-0.5">
                    {c.unread_count}
                  </span>
                )}
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[10px] text-muted-foreground">
                <span>
                  {c.last_message_at
                    ? new Date(c.last_message_at).toLocaleString("pt-BR", {
                        day: "2-digit",
                        month: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "—"}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded border ${convStatusLabel[c.status]?.cls ?? ""}`}
                >
                  {convStatusLabel[c.status]?.label ?? c.status}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export default K2Cob;
