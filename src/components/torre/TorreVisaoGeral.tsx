import { useEffect, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Activity, Car, Clock, MapPin, RefreshCw, Loader2 } from "lucide-react";
import TorreMapaFrota from "./TorreMapaFrota";

export default function TorreVisaoGeral() {
  const { toast } = useToast();
  const [syncing, setSyncing] = useState(false);
  const [stats, setStats] = useState({
    veiculosCadastrados: 0,
    veiculosAtivos: 0,
    eventosHoje: 0,
    ultimoSync: null as string | null,
  });

  const load = async () => {
    const [m, e, s] = await Promise.all([
      supabase.from("torre_veiculos_mapeamento" as any).select("ativo"),
      supabase
        .from("torre_telemetria_eventos" as any)
        .select("id", { count: "exact", head: true })
        .gte("ts", new Date(new Date().setHours(0, 0, 0, 0)).toISOString()),
      supabase.from("torre_sync_runs" as any).select("finished_at").order("started_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    const map = (m.data as any[]) ?? [];
    setStats({
      veiculosCadastrados: map.length,
      veiculosAtivos: map.filter((x) => x.ativo).length,
      eventosHoje: e.count ?? 0,
      ultimoSync: (s.data as any)?.finished_at ?? null,
    });
  };

  useEffect(() => { load(); }, []);

  const runSync = async () => {
    setSyncing(true);
    const { data, error } = await supabase.functions.invoke("torre-mobiltracker-sync");
    setSyncing(false);
    if (error || (data as any)?.ok === false) {
      toast({ title: "Falha no sync", description: error?.message || (data as any)?.error, variant: "destructive" });
    } else {
      toast({ title: "Sync executado", description: `${(data as any)?.eventosInseridos ?? 0} eventos novos` });
      load();
    }
  };

  const cards = [
    { icon: Car, label: "Veículos cadastrados", value: stats.veiculosCadastrados, color: "text-cyan-400" },
    { icon: Activity, label: "Veículos ativos", value: stats.veiculosAtivos, color: "text-emerald-400" },
    { icon: MapPin, label: "Eventos hoje", value: stats.eventosHoje.toLocaleString("pt-BR"), color: "text-blue-400" },
    {
      icon: Clock,
      label: "Último sync",
      value: stats.ultimoSync ? new Date(stats.ultimoSync).toLocaleString("pt-BR") : "—",
      color: "text-amber-400",
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button size="sm" onClick={runSync} disabled={syncing} className="bg-cyan-500 hover:bg-cyan-400 text-slate-950">
          {syncing ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-1.5" />}
          Sincronizar agora
        </Button>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {cards.map((c) => (
          <Card key={c.label}>
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <c.icon className={`h-5 w-5 ${c.color}`} />
                <div>
                  <p className="text-xs text-muted-foreground">{c.label}</p>
                  <p className="text-lg font-semibold">{c.value}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <TorreMapaFrota />

      <Card>
        <CardContent className="p-5">
          <p className="text-sm text-muted-foreground">
            🚧 Indicadores avançados (km/dia, almoço, ociosidade, tempo médio de OS, aderência de rota) ficam
            disponíveis assim que o cron de sincronização com Mobiltracker e o cruzamento com o IXC estiverem ativos.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
