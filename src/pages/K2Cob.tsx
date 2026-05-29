import { useState } from "react";
import DashboardSidebar from "@/components/DashboardSidebar";
import DashboardHeader from "@/components/DashboardHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DollarSign, Power, PowerOff, Users, MessageSquareDashed } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useK2CobPresence } from "@/hooks/useK2CobPresence";
import { useK2CobConversations, useK2CobOnlineAgents } from "@/hooks/useK2Cob";

const statusLabel: Record<string, { label: string; cls: string }> = {
  aguardando: { label: "Aguardando", cls: "bg-amber-500/15 text-amber-400 border-amber-500/30" },
  em_atendimento: { label: "Em atendimento", cls: "bg-cyan-500/15 text-cyan-400 border-cyan-500/30" },
  encerrada: { label: "Encerrada", cls: "bg-muted text-muted-foreground" },
};

const K2Cob = () => {
  const { user } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { isOnline, loading, enter, leave } = useK2CobPresence(true);
  const { conversations, loading: loadingConv } = useK2CobConversations();
  const agents = useK2CobOnlineAgents();

  const aguardando = conversations.filter((c) => c.status === "aguardando");
  const minhas = conversations.filter(
    (c) => c.status === "em_atendimento" && c.assigned_to === user?.id,
  );
  const outras = conversations.filter(
    (c) => c.status === "em_atendimento" && c.assigned_to !== user?.id,
  );

  return (
    <div className="min-h-screen bg-background">
      <DashboardHeader onMenuToggle={() => setMobileOpen(true)} />
      <DashboardSidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />

      <main className="md:pl-16 pt-14">
        <div className="max-w-7xl mx-auto p-4 md:p-8">
          {/* Header */}
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-6">
            <div>
              <h1 className="text-2xl md:text-3xl font-bold text-foreground flex items-center gap-3">
                <DollarSign className="h-7 w-7 text-cyan-400" />
                K2Cob
              </h1>
              <p className="text-muted-foreground text-sm mt-1">
                Central de cobrança ativa — recuperação de clientes em atraso
              </p>
            </div>

            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-md border border-border/50 bg-card/50 text-xs">
                <Users className="h-3.5 w-3.5 text-muted-foreground" />
                <span className="text-muted-foreground">Online:</span>
                <span className="font-semibold">{agents.length}</span>
              </div>

              {isOnline ? (
                <Button
                  variant="outline"
                  className="border-red-500/30 text-red-400 hover:bg-red-500/10"
                  onClick={leave}
                  disabled={loading}
                >
                  <PowerOff className="h-4 w-4 mr-2" />
                  Sair da fila
                </Button>
              ) : (
                <Button
                  className="bg-cyan-500 hover:bg-cyan-600 text-white"
                  onClick={enter}
                  disabled={loading}
                >
                  <Power className="h-4 w-4 mr-2" />
                  Entrar na fila
                </Button>
              )}
            </div>
          </div>

          {/* Status banner */}
          {!isOnline && (
            <Card className="p-4 mb-6 border-amber-500/30 bg-amber-500/5">
              <p className="text-sm text-amber-200">
                Você não está na fila. Entre para receber clientes em atendimento.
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
            />
            <ConvColumn
              title="Meus atendimentos"
              empty="Você não tem conversas ativas"
              items={minhas}
              loading={loadingConv}
              accent="cyan"
            />
            <ConvColumn
              title="Em atendimento (outros)"
              empty="Sem outros atendimentos no momento"
              items={outras}
              loading={loadingConv}
              accent="slate"
              dim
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
        </div>
      </main>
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
}: {
  title: string;
  empty: string;
  items: any[];
  loading: boolean;
  accent: "amber" | "cyan" | "slate";
  dim?: boolean;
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
                  className={`px-1.5 py-0.5 rounded border ${statusLabel[c.status]?.cls ?? ""}`}
                >
                  {statusLabel[c.status]?.label ?? c.status}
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
