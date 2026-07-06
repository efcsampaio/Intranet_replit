// atlas-copilot-timeline-collector — materializa eventos recentes em atlas_timeline_events.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

async function collectCampaigns(admin: any, tenantId: string, sinceISO: string) {
  const { data } = await admin.from("atlas_campaigns")
    .select("id, name, created_at").gte("created_at", sinceISO).limit(50);
  const rows = (data ?? []).map((c: any) => ({
    tenant_id: tenantId, event_type: "campaign_created", modulo: "maestro", severity: "info",
    titulo: `Campanha criada: ${c.name}`,
    descricao: null,
    entity_ref: { type: "campaign", id: c.id },
    payload: {}, created_at: c.created_at,
  }));
  return rows;
}
async function collectInsights(admin: any, tenantId: string, sinceISO: string) {
  const { data } = await admin.from("atlas_insights")
    .select("id, titulo, prioridade, created_at").eq("tenant_id", tenantId).gte("created_at", sinceISO).limit(50);
  return (data ?? []).map((i: any) => ({
    tenant_id: tenantId, event_type: "insight_generated", modulo: "copilot",
    severity: i.prioridade === "critica" ? "warn" : "info",
    titulo: i.titulo, descricao: `Prioridade ${i.prioridade}`,
    entity_ref: { type: "insight", id: i.id }, payload: {}, created_at: i.created_at,
  }));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const started = Date.now();
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const tenantId = (body?.tenant_id as string) || "k2";
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();

    const rows = [
      ...(await collectCampaigns(admin, tenantId, since)),
      ...(await collectInsights(admin, tenantId, since)),
    ];

    // dedupe: só insere se não existir evento com mesmo (event_type, entity_ref.id, created_at)
    let inserted = 0;
    for (const r of rows) {
      const entityId = (r.entity_ref as any)?.id;
      const { count } = await admin.from("atlas_timeline_events")
        .select("id", { count: "exact", head: true })
        .eq("event_type", r.event_type)
        .eq("tenant_id", tenantId)
        .contains("entity_ref", { id: entityId });
      if ((count ?? 0) > 0) continue;
      await admin.from("atlas_timeline_events").insert(r);
      inserted++;
    }

    await admin.from("atlas_copilot_runs").insert({
      tenant_id: tenantId, run_type: "timeline",
      finished_at: new Date().toISOString(),
      insights_generated: inserted, insights_updated: 0,
      errors: [], duration_ms: Date.now() - started,
    });

    return new Response(JSON.stringify({ inserted }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
