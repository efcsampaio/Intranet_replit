// atlas-piloto-jardim-silvina-refresh
// Passo 1 do piloto Jardim Silvina (09/07).
// Roda atlas-nap-opportunities para cada um dos 8 NAPs com target_age_range=[35,65]
// para popular a fila atlas_opportunities.
// Auth: admin (chama atlas-nap-opportunities usando o JWT do requester).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const NAPS = ["3704", "3708", "3711", "3713", "3714", "3720", "3721", "3724"];
const AGE_RANGE = [35, 65];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "missing authorization" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SUPABASE_ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
    const admin = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // valida admin
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData } = await userClient.auth.getUser();
    const uid = userData?.user?.id;
    if (!uid) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    const { data: role } = await admin.from("user_roles").select("role").eq("user_id", uid).eq("role", "admin").maybeSingle();
    if (!role) return new Response(JSON.stringify({ error: "admin only" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const results: Array<Record<string, unknown>> = [];
    for (const prefixo of NAPS) {
      const started = Date.now();
      try {
        const resp = await fetch(`${SUPABASE_URL}/functions/v1/atlas-nap-opportunities`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": authHeader,
            "apikey": SUPABASE_ANON,
          },
          body: JSON.stringify({ prefixo_nap: prefixo, target_age_range: AGE_RANGE }),
        });
        const json = await resp.json().catch(() => ({}));
        const duration_ms = Date.now() - started;
        results.push({
          nap_id: prefixo,
          http_status: resp.status,
          duration_ms,
          leads_returned: json?.leads_returned ?? null,
          opportunities_created: json?.opportunities_created ?? null,
          opportunities_updated: json?.opportunities_updated ?? null,
          opportunities_total_in_nap: json?.opportunities_total_in_nap ?? null,
          reason: json?.reason ?? null,
          error: json?.error ?? null,
        });
      } catch (e) {
        results.push({ nap_id: prefixo, error: String((e as Error)?.message ?? e).slice(0, 200), duration_ms: Date.now() - started });
      }
    }

    // Resumo agregado
    const { count: totalOppNovo } = await admin
      .from("atlas_opportunities" as any)
      .select("id", { count: "exact", head: true })
      .in("nap_id", NAPS)
      .eq("status", "NOVO");

    return new Response(JSON.stringify({
      ok: true,
      naps: NAPS,
      age_range: AGE_RANGE,
      per_nap: results,
      total_opportunities_novo: totalOppNovo ?? 0,
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("piloto-jardim-silvina-refresh error:", msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
