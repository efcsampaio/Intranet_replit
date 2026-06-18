import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Clock,
  Users,
  Timer,
  Inbox,
  CheckCircle2,
  Circle,
  Coffee,
  CircleOff,
  Headset,
} from "lucide-react";
import { useK2CobSupervisorStats, type AgentBreakdown } from "@/hooks/useK2CobSupervisorStats";
import { useK2CobPaidWatcher } from "@/hooks/useK2CobPaidWatcher";
import K2CobAlvoKpis from "./K2CobAlvoKpis";
import K2CobProjecoesCards from "./K2CobProjecoesCards";
import K2CobSupervisorCardModal, {
  type SupervisorBucket,
} from "./K2CobSupervisorCardModal";

const fmtDuration = (m: number | null) => {
  if (m == null) return "—";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h}h ${r}m` : `${h}h`;
};

const statusIcon = (s: AgentBreakdown["status"]) => {
  if (s === "online")
    return <Circle className="h-2.5 w-2.5 fill-current text-emerald-400" />;
  if (s === "pausa") return <Coffee className="h-3.5 w-3.5 text-amber-400" />;
  return <CircleOff className="h-3.5 w-3.5 text-slate-500" />;
};

const statusLabel: Record<AgentBreakdown["status"], string> = {
  online: "Online",
  pausa: "Em pausa",
  offline: "Offline",
};

export default function K2CobSupervisorDashboard() {
  const s = useK2CobSupervisorStats();
  const [bucket, setBucket] = useState<SupervisorBucket | null>(null);
  const watchedIds = useMemo(
    () => [...s.em_atendimento_ids, ...s.aguardando_pagamento_ids],
    [s.em_atendimento_ids, s.aguardando_pagamento_ids],
  );
  const { paidIds, clearPaid } = useK2CobPaidWatcher(watchedIds);
  const paidInAtendimento = useMemo(() => {
    const ids = new Set(s.em_atendimento_ids);
    let n = 0;
    paidIds.forEach((id) => { if (ids.has(id)) n++; });
    return n;
  }, [paidIds, s.em_atendimento_ids]);
  const paidInAguardando = useMemo(() => {
    const ids = new Set(s.aguardando_pagamento_ids);
    let n = 0;
    paidIds.forEach((id) => { if (ids.has(id)) n++; });
    return n;
  }, [paidIds, s.aguardando_pagamento_ids]);

  const online = s.agentes.filter((a) => a.status === "online").length;
  const pausa = s.agentes.filter((a) => a.status === "pausa").length;

  return (
    <div className="space-y-6">
      {/* Projeções de cancelamento e retidos */}
      <K2CobProjecoesCards />

      {/* Carteira de cobrança */}
      <K2CobAlvoKpis />

      {/* KPIs operacionais */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-7 gap-3">
        <KpiCard
          icon={<Inbox className="h-4 w-4" />}
          label="Fila"
          value={s.fila}
          tone="amber"
          onClick={() => setBucket("fila")}
        />
        <KpiCard
          icon={<Headset className="h-4 w-4" />}
          label="Em atendimento"
          value={s.em_atendimento}
          tone="cyan"
          onClick={() => setBucket("em_atendimento")}
          pulse={paidInAtendimento > 0}
          badge={paidInAtendimento > 0 ? `${paidInAtendimento} pago${paidInAtendimento > 1 ? "s" : ""} · encerrar` : undefined}
        />
        <KpiCard
          icon={<Clock className="h-4 w-4" />}
          label="Aguardando pagamento"
          value={s.aguardando_pagamento}
          tone="amber"
          hint="PIX enviado, aguardando confirmação"
          onClick={() => setBucket("aguardando_pagamento")}
          pulse={paidInAguardando > 0}
          badge={paidInAguardando > 0 ? `${paidInAguardando} pago${paidInAguardando > 1 ? "s" : ""} · encerrar` : undefined}
        />
        <KpiCard
          icon={<CheckCircle2 className="h-4 w-4" />}
          label="Encerradas no período"
          value={s.encerradas_periodo}
          tone="emerald"
          hint="Finalizadas no mês atual"
          onClick={() => setBucket("encerradas_periodo")}
        />
        <KpiCard
          icon={<CheckCircle2 className="h-4 w-4" />}
          label="Encerradas pelo bot hoje"
          value={s.encerradas_bot_hoje}
          tone="emerald"
          hint="PIX confirmado, sem interação humana"
          onClick={() => setBucket("encerradas_bot_hoje")}
        />
        <KpiCard
          icon={<Timer className="h-4 w-4" />}
          label="TMA"
          value={fmtDuration(s.tempo_medio_min)}
          tone="violet"
          hint="Tempo médio de atendimento"
        />
        <KpiCard
          icon={<Clock className="h-4 w-4" />}
          label="1ª resposta"
          value={fmtDuration(s.tempo_primeira_resposta_min)}
          tone="sky"
          hint="Da entrada à atribuição"
        />
      </div>


      <K2CobSupervisorCardModal
        open={bucket !== null}
        onOpenChange={(o) => !o && setBucket(null)}
        bucket={bucket}
        paidIds={paidIds}
        onPaidActed={clearPaid}
      />

      {/* Status por agente */}
      <Card className="p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-cyan-400" />
            <h2 className="font-semibold text-base">Status por agente</h2>
          </div>
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <span className="flex items-center gap-1">
              <Circle className="h-2 w-2 fill-current text-emerald-400" />
              {online} online
            </span>
            <span className="flex items-center gap-1">
              <Coffee className="h-3 w-3 text-amber-400" />
              {pausa} em pausa
            </span>
            <Badge variant="secondary" className="text-xs">
              {s.agentes.length} total
            </Badge>
          </div>
        </div>

        {s.loading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 rounded-md bg-muted/30 animate-pulse" />
            ))}
          </div>
        ) : s.agentes.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">
            Nenhum agente com sessão registrada.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground border-b border-border/40">
                  <th className="py-2 font-medium">Agente</th>
                  <th className="py-2 font-medium">Status</th>
                  <th className="py-2 font-medium text-right">Ativas</th>
                  <th className="py-2 font-medium text-right">Encerradas hoje</th>
                  <th className="py-2 font-medium">Desde</th>
                  <th className="py-2 font-medium">Último sinal</th>
                </tr>
              </thead>
              <tbody>
                {s.agentes.map((a) => (
                  <tr key={a.user_id} className="border-b border-border/20 last:border-0">
                    <td className="py-2 font-medium">{a.name}</td>
                    <td className="py-2">
                      <span className="inline-flex items-center gap-1.5">
                        {statusIcon(a.status)}
                        <span className="text-sm">{statusLabel[a.status]}</span>
                      </span>
                    </td>
                    <td className="py-2 text-right">
                      {a.ativas > 0 ? (
                        <span className="text-cyan-400 font-medium">{a.ativas}</span>
                      ) : (
                        <span className="text-muted-foreground">0</span>
                      )}
                    </td>
                    <td className="py-2 text-right text-muted-foreground">
                      {a.encerradas_hoje}
                    </td>
                    <td className="py-2 text-sm text-muted-foreground">
                      {a.entered_at
                        ? new Date(a.entered_at).toLocaleTimeString("pt-BR", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "—"}
                    </td>
                    <td className="py-2 text-sm text-muted-foreground">
                      {a.last_heartbeat
                        ? new Date(a.last_heartbeat).toLocaleTimeString("pt-BR", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function KpiCard({
  icon,
  label,
  value,
  tone,
  hint,
  onClick,
  pulse,
  badge,
}: {
  icon: React.ReactNode;
  label: string;
  value: string | number;
  tone: "amber" | "cyan" | "emerald" | "violet" | "sky";
  hint?: string;
  onClick?: () => void;
  pulse?: boolean;
  badge?: string;
}) {
  const toneCls: Record<string, string> = {
    amber: "text-amber-400 bg-amber-500/10 border-amber-500/20",
    cyan: "text-cyan-400 bg-cyan-500/10 border-cyan-500/20",
    emerald: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
    violet: "text-violet-400 bg-violet-500/10 border-violet-500/20",
    sky: "text-sky-400 bg-sky-500/10 border-sky-500/20",
  };
  return (
    <Card
      className={`p-3 relative ${onClick ? "cursor-pointer hover:border-cyan-500/40 hover:bg-cyan-500/5 transition-colors" : ""} ${pulse ? "border-emerald-400/80 ring-2 ring-emerald-400/60 shadow-[0_0_24px_rgb(52_211_153_/_0.55)] animate-pulse bg-emerald-500/10" : ""}`}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={(e) => {
        if (onClick && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onClick();
        }
      }}
    >
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-xs text-muted-foreground uppercase tracking-wide">
          {label}
        </span>
        <span
          className={`h-7 w-7 rounded-md border flex items-center justify-center ${pulse ? "text-emerald-300 bg-emerald-500/20 border-emerald-400/60" : toneCls[tone]}`}
        >
          {icon}
        </span>
      </div>
      <div className={`text-2xl font-bold ${pulse ? "text-emerald-300" : "text-foreground"}`}>{value}</div>
      {badge ? (
        <div className="text-[10px] mt-0.5 font-semibold text-emerald-300 uppercase tracking-wide">
          ✓ {badge}
        </div>
      ) : hint ? (
        <div className="text-xs text-muted-foreground mt-0.5">{hint}</div>
      ) : null}
    </Card>
  );
}
