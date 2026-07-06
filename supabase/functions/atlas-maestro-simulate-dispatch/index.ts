// atlas-maestro-simulate-dispatch — simula envio (dry-run) para leads elegíveis.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { campaign_id, deliver_rate = 1.0 } = await req.json();
    if (!campaign_id) throw new Error("campaign_id required");

    const { data: leads, error } = await admin
      .from("atlas_campaign_leads")
      .select("id, current_stage, whatsapp, phone")
      .eq("campaign_id", campaign_id)
      .in("current_stage", ["selecionado", "reimpacto_agendado"]);
    if (error) throw error;

    let entregues = 0, falhas = 0;
    const events: any[] = [];
    const nextAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();

    for (const l of leads ?? []) {
      const hasNumber = !!(l.whatsapp || l.phone);
      const delivered = hasNumber && Math.random() < deliver_rate;
      const stage = delivered ? "entregue" : "falha";
      if (delivered) entregues++; else falhas++;

      await admin.from("atlas_campaign_leads")
        .update({
          current_stage: stage,
          status: delivered ? "active" : "pending",
          attempts: 1,
          fail_reason: delivered ? null : hasNumber ? "sim_falha_temp" : "numero_ausente",
          next_action_at: delivered ? nextAt : null,
        })
        .eq("id", l.id);

      events.push({
        campaign_id, campaign_lead_id: l.id,
        event_type: "dry_send",
        payload: { simulated: true, delivered, stage },
      });
    }
    if (events.length) await admin.from("atlas_campaign_events").insert(events);

    // atualiza métricas + status campanha
    await admin.from("atlas_campaigns")
      .update({
        status: "running",
        started_at: new Date().toISOString(),
        metrics_cache: { entregues, falhas, disparados: (leads?.length ?? 0) },
      })
      .eq("id", campaign_id);

    return new Response(JSON.stringify({ disparados: leads?.length ?? 0, entregues, falhas }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
