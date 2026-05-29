import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Ban, AlertTriangle, DollarSign, CalendarClock, RefreshCw, Loader2 } from "lucide-react";
import { useK2CobAlvoStats } from "@/hooks/useK2CobAlvoStats";
import { useState } from "react";
import { toast } from "sonner";

const fmtMoney = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

export default function K2CobAlvoKpis() {
  const { stats, loading, triggerSync } = useK2CobAlvoStats();
  const [syncing, setSyncing] = useState(false);

  const handleSync = async () => {
    setSyncing(true);
    toast.info("Sincronizando contratos do IXC...");
    const ok = await triggerSync();
    setSyncing(false);
    if (ok) toast.success("Sync iniciado. Atualize em alguns segundos.");
    else toast.error("Falha ao iniciar sync.");
  };

  const snapshot = stats?.snapshot_em
    ? new Date(stats.snapshot_em).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

  return (
    <div className="mb-6">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Carteira de cobrança</h2>
          <p className="text-[11px] text-muted-foreground">
            Snapshot do IXC · atualizado {snapshot}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={handleSync}
          disabled={syncing}
          className="h-8 text-xs"
        >
          {syncing ? (
            <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
          )}
          Sincronizar agora
        </Button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          icon={<Ban className="h-4 w-4" />}
          label="Bloqueio automático"
          value={loading ? "…" : (stats?.bloqueio_auto ?? 0).toLocaleString("pt-BR")}
          color="text-red-400"
          ring="border-red-500/20 bg-red-500/5"
        />
        <KpiCard
          icon={<AlertTriangle className="h-4 w-4" />}
          label="Em atraso"
          value={loading ? "…" : (stats?.em_atraso ?? 0).toLocaleString("pt-BR")}
          color="text-amber-400"
          ring="border-amber-500/20 bg-amber-500/5"
        />
        <KpiCard
          icon={<DollarSign className="h-4 w-4" />}
          label="Valor em aberto"
          value={loading ? "…" : fmtMoney(stats?.valor_total ?? 0)}
          sub={
            stats
              ? `Ticket médio ${fmtMoney(stats.ticket_medio)}`
              : undefined
          }
          color="text-emerald-400"
          ring="border-emerald-500/20 bg-emerald-500/5"
        />
        <KpiCard
          icon={<CalendarClock className="h-4 w-4" />}
          label="Atraso médio"
          value={loading ? "…" : `${Math.round(stats?.dias_atraso_medio ?? 0)} dias`}
          sub={
            stats ? `Total alvo ${stats.total.toLocaleString("pt-BR")}` : undefined
          }
          color="text-cyan-400"
          ring="border-cyan-500/20 bg-cyan-500/5"
        />
      </div>
    </div>
  );
}

function KpiCard({
  icon,
  label,
  value,
  sub,
  color,
  ring,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub?: string;
  color: string;
  ring: string;
}) {
  return (
    <Card className={`p-4 border ${ring}`}>
      <div className={`flex items-center gap-2 text-xs ${color}`}>
        {icon}
        <span className="font-medium">{label}</span>
      </div>
      <div className="mt-2 text-2xl font-bold text-foreground">{value}</div>
      {sub && <div className="text-[11px] text-muted-foreground mt-1">{sub}</div>}
    </Card>
  );
}
