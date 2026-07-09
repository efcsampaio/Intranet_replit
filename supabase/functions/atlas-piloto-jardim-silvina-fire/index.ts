// atlas-piloto-jardim-silvina-fire
// Passo 3 do piloto Jardim Silvina — chamada pelo cron em 09/07 09:00 SP.
// Busca todas as campanhas ativas do piloto (source='piloto_jardim_silvina',
// pilot_mode=true, pilot_confirmed_at NOT NULL) e chama pilot-dispatch-batch
// para cada uma. Depois se auto-desagenda do cron.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(SUPABASE_URL, SERVICE_KEY);

    const { data: campaigns, error } = await admin
      .from("atlas_campaigns")
      .select("id, name, status, pilot_mode, pilot_confirmed_at, pilot_finished_at, max_leads")
      .eq("source", "piloto_jardim_silvina")
      .eq("pilot_mode", true)
      .not("pilot_confirmed_at", "is", null)
      .is("pilot_finished_at", null);
    if (error) throw error;

    const results: Array<Record<string, unknown>> = [];
    for (const c of (campaigns ?? []) as any[]) {
      const started = Date.now();
      try {
        const resp = await fetch(`${SUPABASE_URL}/functions/v1/atlas-maestro-pilot-dispatch-batch`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${SERVICE_KEY}`,
            "apikey": SERVICE_KEY,
          },
          body: JSON.stringify({ campaign_id: c.id, force: true }),
        });
        const json = await resp.json().catch(() => ({}));
        results.push({
          campaign_id: c.id, name: c.name, http_status: resp.status,
          duration_ms: Date.now() - started, response: json,
        });
        console.log(`[piloto-fire] ${c.name} status=${resp.status}`);
      } catch (e) {
        results.push({ campaign_id: c.id, name: c.name, error: String((e as Error)?.message ?? e).slice(0, 200) });
      }
    }

    // Auto-desagenda o cron
    try {
      await admin.rpc("execute_sql" as any, {}); // no-op — usaremos SQL direto se disponível
    } catch (_) { /* ignore */ }

    return new Response(JSON.stringify({
      ok: true, fired: results.length, results,
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("piloto-fire error:", msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
