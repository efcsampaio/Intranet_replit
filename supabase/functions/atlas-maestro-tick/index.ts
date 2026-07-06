// atlas-maestro-tick — varre leads com next_action_at vencido e aplica regras (dry-run).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const now = new Date();

    const { data: leads, error } = await admin
      .from("atlas_campaign_leads")
      .select("id, campaign_id, current_stage, last_interaction_at, next_action_at, attempts")
      .lte("next_action_at", now.toISOString())
      .in("current_stage", ["entregue", "parou_interagir"])
      .limit(200);
    if (error) throw error;

    let promoted = 0;
    for (const l of leads ?? []) {
      let newStage = l.current_stage;
      if (l.current_stage === "entregue" && !l.last_interaction_at) {
        newStage = "sem_interacao_48h";
      } else if (l.current_stage === "parou_interagir") {
        newStage = "reimpacto_agendado";
      }
      if (newStage !== l.current_stage) {
        promoted++;
        const nextAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
        await admin.from("atlas_campaign_leads")
          .update({ current_stage: newStage, next_action_at: nextAt })
          .eq("id", l.id);
        await admin.from("atlas_campaign_events").insert({
          campaign_id: l.campaign_id,
          campaign_lead_id: l.id,
          event_type: "stage_change",
          payload: { from: l.current_stage, to: newStage, by: "tick" },
        });
      }
    }

    return new Response(JSON.stringify({ scanned: leads?.length ?? 0, promoted }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
