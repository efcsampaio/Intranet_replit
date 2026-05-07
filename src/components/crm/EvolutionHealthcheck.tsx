import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Activity, RefreshCw, AlertTriangle, CheckCircle2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

interface HealthResult {
  provider: string;
  configured: { token: boolean; phone_number_id: boolean; waba_id: boolean };
  token_length: number;
  phone_number_id: string | null;
  phone_info: {
    display_phone_number?: string;
    verified_name?: string;
    quality_rating?: string;
    code_verification_status?: string;
  } | null;
  templates: Array<{ name: string; status: string; language: string }>;
  recommendation: string | null;
  last_outreach: { phone: string; status: string; error: string | null; created_at: string } | null;
  fetch_error: string | null;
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
            <CardTitle className="text-base text-slate-100">Saúde do WhatsApp Cloud</CardTitle>
            <p className="text-xs text-slate-400 mt-0.5">Status do número, token e templates aprovados</p>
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
              Clique em "Verificar agora" para validar token, número e templates.
            </p>
          </div>
        )}

        {loading && !result && (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 bg-slate-900/40 rounded-xl skeleton-shimmer border border-white/5" />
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

            {result.phone_info && (
              <div className="grid grid-cols-2 gap-2 text-xs animate-fade-in">
                <div className="rounded-xl bg-slate-900/40 border border-white/5 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">Número conectado</div>
                  <div className="font-mono text-slate-200">{result.phone_info.display_phone_number || "—"}</div>
                </div>
                <div className="rounded-xl bg-slate-900/40 border border-white/5 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">Nome verificado</div>
                  <div className="font-mono text-slate-200">{result.phone_info.verified_name || "—"}</div>
                </div>
                <div className="rounded-xl bg-slate-900/40 border border-white/5 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">Quality rating</div>
                  <div className="font-mono text-slate-200">{result.phone_info.quality_rating || "—"}</div>
                </div>
                <div className="rounded-xl bg-slate-900/40 border border-white/5 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">Verificação</div>
                  <div className="font-mono text-slate-200">{result.phone_info.code_verification_status || "—"}</div>
                </div>
              </div>
            )}

            {result.templates.length > 0 && (
              <div className="animate-fade-in">
                <div className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400 mb-2">
                  Templates ({result.templates.length})
                </div>
                <ul className="space-y-1.5 max-h-64 overflow-y-auto">
                  {result.templates.map((t) => {
                    const approved = t.status === "APPROVED";
                    return (
                      <li
                        key={`${t.name}-${t.language}`}
                        className="flex items-center justify-between rounded-xl bg-slate-900/40 border border-white/5 px-3 py-2.5"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className={cn(
                              "h-2 w-2 rounded-full shrink-0",
                              approved ? "bg-k2-cyan shadow-[0_0_8px_rgba(0,217,163,0.6)]" : "bg-amber-500",
                            )}
                          />
                          <span className="font-mono text-xs text-slate-200 truncate">{t.name}</span>
                          <span className="text-[10px] text-slate-500">{t.language}</span>
                        </div>
                        <Badge
                          className={cn(
                            "font-medium border text-[10px] px-2",
                            approved
                              ? "bg-k2-cyan/10 border-k2-cyan/30 text-k2-cyan"
                              : "bg-amber-500/10 border-amber-500/30 text-amber-300",
                          )}
                        >
                          {t.status}
                        </Badge>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 text-xs animate-fade-in">
              <div className="rounded-xl bg-slate-900/40 border border-white/5 p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">WHATSAPP_ACCESS_TOKEN</div>
                <div className="font-mono text-slate-200">
                  {result.configured.token ? `${result.token_length} chars` : "não configurado"}
                </div>
              </div>
              <div className="rounded-xl bg-slate-900/40 border border-white/5 p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">PHONE_NUMBER_ID</div>
                <div className="font-mono text-slate-200 truncate">{result.phone_number_id || "não configurado"}</div>
              </div>
              <div className="rounded-xl bg-slate-900/40 border border-white/5 p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">WABA_ID</div>
                <div className="font-mono text-slate-200">
                  {result.configured.waba_id ? "configurado" : "não configurado"}
                </div>
              </div>
              <div className="rounded-xl bg-slate-900/40 border border-white/5 p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">Último envio</div>
                <div className="font-mono text-slate-200 text-[11px]">
                  {result.last_outreach
                    ? `${result.last_outreach.status} • ${new Date(result.last_outreach.created_at).toLocaleString("pt-BR")}`
                    : "—"}
                </div>
              </div>
            </div>

            {result.fetch_error && (
              <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-xs animate-fade-in">
                <div className="font-medium mb-1 text-destructive flex items-center gap-2">
                  <AlertTriangle className="h-3 w-3" />
                  Erro ao consultar Graph API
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
