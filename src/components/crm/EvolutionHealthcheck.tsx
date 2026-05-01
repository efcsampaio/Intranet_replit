import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Activity, RefreshCw, AlertTriangle, CheckCircle2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

interface HealthResult {
  configured: { url: boolean; key: boolean; instance_secret: boolean };
  url_host?: string | null;
  key_length?: number;
  secret_value_length: number;
  secret_looks_like_token: boolean;
  instances: Array<{ name: string; status: string; number?: string | null; profile?: string | null }>;
  matched_instance: { name: string; status: string } | null;
  open_instance: { name: string; status: string } | null;
  recommendation: string | null;
  last_outreach: { phone: string; status: string; error: string | null; created_at: string } | null;
  fetch_error?: string;
}

export function EvolutionHealthcheck() {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<HealthResult | null>(null);

  const run = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("evolution-healthcheck");
      if (error) throw error;
      setResult(data as HealthResult);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      toast({ title: "Healthcheck falhou", description: msg, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const ok = result?.recommendation?.startsWith("OK");

  return (
    <Card className="rounded-2xl bg-slate-900/60 border-white/10 backdrop-blur transition-all duration-300 hover:border-k2-cyan/20 animate-fade-in">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-k2-cyan/10 border border-k2-cyan/20 shadow-[0_0_16px_rgba(0,217,163,0.15)]">
            <Activity className="h-5 w-5 text-k2-cyan" />
          </div>
          <div>
            <CardTitle className="text-base text-slate-100">Saúde da Evolution API</CardTitle>
            <p className="text-xs text-slate-400 mt-0.5">Status de conexão e instâncias WhatsApp</p>
          </div>
        </div>
        <Button
          size="sm"
          onClick={run}
          disabled={loading}
          className="bg-gradient-to-r from-k2-cyan to-cyan-600 hover:from-cyan-400 hover:to-cyan-500 text-slate-900 font-medium shadow-[0_0_20px_rgba(0,217,163,0.25)] hover:shadow-[0_0_28px_rgba(0,217,163,0.4)] transition-all duration-200 active:scale-95 disabled:opacity-50"
        >
          <RefreshCw className={cn("h-3 w-3 mr-2", loading && "animate-spin")} />
          Verificar agora
        </Button>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {!result && !loading && (
          <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-8 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-800/60 border border-white/10">
              <Activity className="h-6 w-6 text-slate-500" />
            </div>
            <p className="text-sm font-medium text-slate-200">Nenhum diagnóstico ainda</p>
            <p className="text-xs text-slate-400 mt-1">
              Clique em "Verificar agora" para validar conexão, instância ativa e secrets.
            </p>
          </div>
        )}

        {loading && !result && (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-12 bg-slate-900/40 rounded-xl skeleton-shimmer border border-white/5"
              />
            ))}
          </div>
        )}

        {result && (
          <>
            <div
              className={cn(
                "flex items-start gap-3 rounded-xl border p-4 transition-all animate-fade-in",
                ok
                  ? "border-k2-cyan/30 bg-k2-cyan/5 shadow-[0_0_24px_rgba(0,217,163,0.08)]"
                  : "border-amber-500/30 bg-amber-500/5",
              )}
            >
              <div
                className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                  ok ? "bg-k2-cyan/15" : "bg-amber-500/15",
                )}
              >
                {ok ? (
                  <CheckCircle2 className="h-4 w-4 text-k2-cyan" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-amber-400" />
                )}
              </div>
              <span className="leading-snug text-slate-200 pt-1">{result.recommendation}</span>
            </div>

            <div className="animate-fade-in" style={{ animationDelay: "0.05s" }}>
              <div className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400 mb-2">
                Instâncias detectadas
              </div>
              {result.instances.length === 0 && (
                <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] px-3 py-4 text-center">
                  <p className="text-xs text-slate-500">Nenhuma instância encontrada.</p>
                </div>
              )}
              <ul className="space-y-1.5">
                {result.instances.map((i) => {
                  const isOpen = i.status === "open";
                  return (
                    <li
                      key={i.name}
                      className="flex items-center justify-between rounded-xl bg-slate-900/40 border border-white/5 px-3 py-2.5 hover:bg-slate-900/60 hover:border-k2-cyan/20 transition-all duration-200"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          className={cn(
                            "h-2 w-2 rounded-full shrink-0",
                            isOpen ? "bg-k2-cyan animate-pulse shadow-[0_0_8px_rgba(0,217,163,0.6)]" : "bg-slate-500",
                          )}
                        />
                        <span className="font-mono text-xs text-slate-200 truncate">{i.name}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {i.number && (
                          <span className="text-xs text-slate-500">+{i.number}</span>
                        )}
                        <Badge
                          className={cn(
                            "font-medium border text-[10px] px-2",
                            isOpen
                              ? "bg-k2-cyan/10 border-k2-cyan/30 text-k2-cyan"
                              : "bg-slate-800/60 border-white/10 text-slate-400",
                          )}
                        >
                          {i.status}
                        </Badge>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs animate-fade-in" style={{ animationDelay: "0.1s" }}>
              <div className="rounded-xl bg-slate-900/40 border border-white/5 p-3 hover:border-k2-cyan/20 transition-all">
                <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">EVOLUTION_API_URL</div>
                <div className="font-mono text-slate-200 truncate">{result.url_host || "não configurado"}</div>
              </div>
              <div className="rounded-xl bg-slate-900/40 border border-white/5 p-3 hover:border-k2-cyan/20 transition-all">
                <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">EVOLUTION_API_KEY</div>
                <div className="font-mono text-slate-200">
                  {result.configured.key ? `${result.key_length} chars` : "não configurado"}
                </div>
              </div>
              <div className="rounded-xl bg-slate-900/40 border border-white/5 p-3 hover:border-k2-cyan/20 transition-all">
                <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">EVOLUTION_INSTANCE</div>
                <div className="font-mono text-slate-200">
                  {result.configured.instance_secret
                    ? `${result.secret_value_length} chars${
                        result.secret_looks_like_token ? " ⚠ parece token" : ""
                      }`
                    : "não configurado"}
                </div>
              </div>
              <div className="rounded-xl bg-slate-900/40 border border-white/5 p-3 hover:border-k2-cyan/20 transition-all">
                <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">Último envio</div>
                <div className="font-mono text-slate-200 text-[11px]">
                  {result.last_outreach
                    ? `${result.last_outreach.status} • ${new Date(
                        result.last_outreach.created_at,
                      ).toLocaleString("pt-BR")}`
                    : "—"}
                </div>
              </div>
            </div>

            {result.fetch_error && (
              <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-xs animate-fade-in">
                <div className="font-medium mb-1 text-destructive flex items-center gap-2">
                  <AlertTriangle className="h-3 w-3" />
                  Erro ao consultar Evolution
                </div>
                <div className="font-mono break-all text-slate-400">{result.fetch_error}</div>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
