// Healthcheck da Evolution API: lista instâncias, indica conexão atual,
// valida o secret EVOLUTION_INSTANCE e mostra último envio.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { evoBaseUrl } from "../_shared/evolution.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const EVO_URL = Deno.env.get("EVOLUTION_API_URL") ?? "";
    const EVO_KEY = Deno.env.get("EVOLUTION_API_KEY") ?? "";
    const EVO_INSTANCE = Deno.env.get("EVOLUTION_INSTANCE") ?? "";

    const result: any = {
      configured: { url: !!EVO_URL, key: !!EVO_KEY, instance_secret: !!EVO_INSTANCE },
      url_host: EVO_URL ? (() => { try { return new URL(/^https?:\/\//.test(EVO_URL) ? EVO_URL : `https://${EVO_URL}`).host; } catch { return "invalid"; } })() : null,
      key_length: EVO_KEY.length,
      secret_value_length: EVO_INSTANCE.length,
      secret_looks_like_token: /^[A-Fa-f0-9]{32,}$/.test(EVO_INSTANCE),
      instances: [] as any[],
      matched_instance: null as any,
      open_instance: null as any,
      recommendation: null as string | null,
      last_outreach: null as any,
    };

    if (EVO_URL && EVO_KEY) {
      const base = evoBaseUrl(EVO_URL);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      try {
        const r = await fetch(`${base}/instance/fetchInstances`, {
          headers: { apikey: EVO_KEY },
          signal: ctrl.signal,
        });
        if (r.ok) {
          const list = await r.json();
          if (Array.isArray(list)) {
            result.instances = list.map((i: any) => ({
              name: i.name,
              status: i.connectionStatus,
              number: i.ownerJid?.replace(/@.*$/, "") ?? null,
              profile: i.profileName ?? null,
            }));
            result.open_instance = result.instances.find((i: any) => i.status === "open") ?? null;
            result.matched_instance =
              result.instances.find((i: any) => i.name === EVO_INSTANCE) ?? null;
          }
        } else {
          const body = await r.text().catch(() => "");
          result.fetch_error = `HTTP ${r.status}: ${body.slice(0, 200)}`;
        }
      } catch (err) {
        result.fetch_error = `Network: ${err instanceof Error ? err.message : String(err)}`;
      } finally {
        clearTimeout(timer);
      }
    } else {
      result.fetch_error = "EVOLUTION_API_URL ou EVOLUTION_API_KEY não configurados";
    }

    if (!result.matched_instance && result.open_instance) {
      result.recommendation = `Atualize o secret EVOLUTION_INSTANCE para "${result.open_instance.name}".`;
    } else if (result.matched_instance && result.matched_instance.status !== "open") {
      result.recommendation = `Instância "${result.matched_instance.name}" está "${result.matched_instance.status}". Reconecte o WhatsApp no painel da Evolution.`;
    } else if (!result.open_instance) {
      result.recommendation = `Nenhuma instância conectada. Acesse o painel da Evolution e escaneie o QR.`;
    } else {
      result.recommendation = "OK — instância conectada e secret consistente.";
    }

    // Último envio bem-sucedido
    try {
      const admin = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      );
      const { data } = await admin
        .from("whatsapp_outreach")
        .select("phone, status, error, created_at")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      result.last_outreach = data;
    } catch {/* ignore */}

    const httpStatus = result.recommendation?.startsWith("OK") ? 200 : 200;
    return new Response(JSON.stringify(result, null, 2), {
      status: httpStatus,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : String(e) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
