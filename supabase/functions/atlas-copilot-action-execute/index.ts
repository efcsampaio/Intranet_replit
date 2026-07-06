// atlas-copilot-action-execute — marca action como em_andamento e devolve target_url.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { action_id } = await req.json();
    if (!action_id) return new Response(JSON.stringify({ error: "action_id required" }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

    const { data: act, error } = await admin.from("atlas_actions").select("*").eq("id", action_id).maybeSingle();
    if (error || !act) return new Response(JSON.stringify({ error: "not found" }), {
      status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

    await admin.from("atlas_actions").update({
      status: "em_andamento", executed_at: new Date().toISOString(),
    }).eq("id", action_id);

    await admin.from("atlas_timeline_events").insert({
      tenant_id: act.tenant_id, event_type: "action_executed", modulo: act.modulo,
      severity: "success", titulo: `Ação executada: ${act.titulo}`,
      entity_ref: { type: "action", id: action_id }, payload: {},
    });

    return new Response(JSON.stringify({ target_url: act.target_url ?? null }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
