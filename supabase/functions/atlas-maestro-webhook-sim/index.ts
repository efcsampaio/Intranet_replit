// atlas-maestro-webhook-sim — simula eventos Meta contra um lead (QA/dev).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const STAGE_BY_EVENT: Record<string, string> = {
  delivered: "entregue",
  read: "entregue",
  reply: "interagiu",
  failed: "falha",
  opt_out: "opt_out",
  won: "venceu",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { campaign_lead_id, event, payload = {} } = await req.json();
    if (!campaign_lead_id || !event) throw new Error("campaign_lead_id and event required");

    const { data: lead, error } = await admin
      .from("atlas_campaign_leads")
      .select("id, campaign_id, current_stage")
      .eq("id", campaign_lead_id)
      .single();
    if (error) throw error;

    const newStage = STAGE_BY_EVENT[event];
    const patch: Record<string, unknown> = { last_interaction_at: new Date().toISOString() };
    if (newStage) patch.current_stage = newStage;
    if (event === "reply") patch.status = "active";
    if (event === "won") { patch.status = "won"; patch.next_action_at = null; }
    if (event === "opt_out") { patch.status = "opt_out"; patch.next_action_at = null; }

    await admin.from("atlas_campaign_leads").update(patch).eq("id", lead.id);
    await admin.from("atlas_campaign_events").insert({
      campaign_id: lead.campaign_id,
      campaign_lead_id: lead.id,
      event_type: "webhook_in",
      payload: { event, ...payload, simulated: true },
    });

    return new Response(JSON.stringify({ ok: true, stage: newStage ?? lead.current_stage }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
