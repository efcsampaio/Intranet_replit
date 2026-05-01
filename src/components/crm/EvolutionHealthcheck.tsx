import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Activity, RefreshCw, AlertTriangle, CheckCircle2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";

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
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <Activity className="h-4 w-4" /> Saúde da Evolution API
        </CardTitle>
        <Button size="sm" onClick={run} disabled={loading}>
          <RefreshCw className={`h-3 w-3 mr-2 ${loading ? "animate-spin" : ""}`} />
          Verificar agora
        </Button>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!result && (
          <p className="text-muted-foreground">
            Clique em "Verificar agora" para validar conexão, instância ativa e secrets.
          </p>
        )}
        {result && (
          <>
            <div
              className={`flex items-start gap-2 rounded-md border p-3 ${
                ok ? "border-emerald-500/40 bg-emerald-500/5" : "border-amber-500/40 bg-amber-500/5"
              }`}
            >
              {ok ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-500 mt-0.5" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-amber-500 mt-0.5" />
              )}
              <span className="leading-snug">{result.recommendation}</span>
            </div>

            <div>
              <div className="font-medium mb-1">Instâncias detectadas</div>
              {result.instances.length === 0 && (
                <p className="text-muted-foreground text-xs">Nenhuma encontrada.</p>
              )}
              <ul className="space-y-1">
                {result.instances.map((i) => (
                  <li
                    key={i.name}
                    className="flex items-center justify-between rounded bg-muted/30 px-2 py-1"
                  >
                    <span className="font-mono text-xs">{i.name}</span>
                    <div className="flex items-center gap-2">
                      {i.number && (
                        <span className="text-xs text-muted-foreground">+{i.number}</span>
                      )}
                      <Badge variant={i.status === "open" ? "default" : "secondary"}>
                        {i.status}
                      </Badge>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded bg-muted/30 p-2">
                <div className="text-muted-foreground">EVOLUTION_API_URL</div>
                <div className="font-mono">{result.url_host || "não configurado"}</div>
              </div>
              <div className="rounded bg-muted/30 p-2">
                <div className="text-muted-foreground">EVOLUTION_API_KEY</div>
                <div className="font-mono">
                  {result.configured.key ? `${result.key_length} chars` : "não configurado"}
                </div>
              </div>
              <div className="rounded bg-muted/30 p-2">
                <div className="text-muted-foreground">EVOLUTION_INSTANCE</div>
                <div className="font-mono">
                  {result.configured.instance_secret
                    ? `${result.secret_value_length} chars${
                        result.secret_looks_like_token ? " ⚠ parece token" : ""
                      }`
                    : "não configurado"}
                </div>
              </div>
              <div className="rounded bg-muted/30 p-2">
                <div className="text-muted-foreground">Último envio</div>
                <div className="font-mono">
                  {result.last_outreach
                    ? `${result.last_outreach.status} • ${new Date(
                        result.last_outreach.created_at,
                      ).toLocaleString("pt-BR")}`
                    : "—"}
                </div>
              </div>
            </div>

            {result.fetch_error && (
              <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-xs">
                <div className="font-medium mb-1">Erro ao consultar Evolution</div>
                <div className="font-mono break-all">{result.fetch_error}</div>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
