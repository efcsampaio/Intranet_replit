import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Switch } from "@/components/ui/switch";
import { Loader2, Zap } from "lucide-react";
import { toast } from "sonner";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface CfgRow {
  id: string;
  enabled: boolean;
  per_round: Record<string, number>;
  hour_start: number;
  hour_end: number;
  weekdays: number[];
  last_run_at: string | null;
  last_run_summary: any;
}

export default function K2CobAutoDispatchToggle() {
  const [cfg, setCfg] = useState<CfgRow | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const { data } = await supabase
      .from("k2cob_auto_dispatch_config" as any)
      .select("*")
      .limit(1)
      .maybeSingle();
    setCfg((data as any) ?? null);
  };

  useEffect(() => {
    load();
    const channel = supabase
      .channel("k2cob_auto_dispatch_cfg")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "k2cob_auto_dispatch_config" },
        () => load(),
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, []);

  const toggle = async (next: boolean) => {
    if (!cfg) return;
    setBusy(true);
    const { error } = await supabase
      .from("k2cob_auto_dispatch_config" as any)
      .update({ enabled: next, updated_at: new Date().toISOString() })
      .eq("id", cfg.id);
    setBusy(false);
    if (error) {
      toast.error("Não foi possível atualizar o auto-disparo.");
      return;
    }
    toast.success(next ? "Auto-disparo ATIVADO" : "Auto-disparo PAUSADO");
  };

  if (!cfg) return null;

  const total = Object.values(cfg.per_round ?? {}).reduce((s, n) => s + Number(n || 0), 0);
  const lastSummary = cfg.last_run_summary;
  const lastSent = lastSummary?.totalSent ?? null;
  const lastAt = cfg.last_run_at
    ? new Date(cfg.last_run_at).toLocaleString("pt-BR", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })
    : null;

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <div
            className={`flex items-center gap-2 px-3 py-1.5 rounded-md border text-xs cursor-help ${
              cfg.enabled
                ? "border-emerald-500/50 bg-emerald-950/70"
                : "border-slate-600/50 bg-slate-900/70"
            }`}
          >
            <Zap className={`h-3.5 w-3.5 ${cfg.enabled ? "text-emerald-300" : "text-slate-400"}`} />
            <span className={cfg.enabled ? "text-emerald-200" : "text-slate-300"}>
              Auto-disparo
            </span>
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-300" />
            ) : (
              <Switch checked={cfg.enabled} onCheckedChange={toggle} disabled={busy} />
            )}
          </div>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="max-w-xs text-xs">
          <div className="space-y-1">
            <div className="font-semibold">Disparo automático K2Cob</div>
            <div className="text-muted-foreground">
              Janela: {cfg.hour_start}h–{cfg.hour_end}h · seg–sex (TZ SP)
            </div>
            <div className="text-muted-foreground">
              Cap por rodada: <span className="font-mono">{total}</span> · rodada a cada 15min
            </div>
            {lastAt && (
              <div className="text-muted-foreground">
                Última: {lastAt} · enviados: <span className="font-mono">{lastSent ?? 0}</span>
              </div>
            )}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
