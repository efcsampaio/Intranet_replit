// atlas-maestro-create-campaign — cria campanha (dry_run) a partir de oportunidades do Radar.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { requireRole } from "../_shared/require-role.ts";


const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface Opportunity {
  address_key: string;
  logradouro?: string;
  numero?: string;
  bairro?: string;
  cidade?: string;
  uf?: string;
  cep?: string;
  latitude?: number | null;
  longitude?: number | null;
  score?: number;
  phone?: string | null;
  whatsapp?: string | null;
}

interface Payload {
  name: string;
  source?: string;
  source_nap_id?: string | null;
  flow_id?: string | null;
  template_id?: string | null;
  assigned_to?: string | null;
  rules?: Record<string, unknown>;
  opportunities: Opportunity[];
  created_by?: string | null;
  pilot_mode?: boolean;
  batch_size?: number;
  batch_interval_minutes?: number;
  max_leads?: number;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const auth = await requireRole(req, ["admin", "supervisor", "comercial"]);
    if (!auth.ok) return auth.response;
    const admin = auth.admin;
    const body = (await req.json()) as Payload;

    if (!body.name || !Array.isArray(body.opportunities) || body.opportunities.length === 0) {
      return new Response(JSON.stringify({ error: "name and opportunities required" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const pilotMode = !!body.pilot_mode;
    const maxLeads = body.max_leads ?? 200;
    if (pilotMode && body.opportunities.length > maxLeads) {
      return new Response(JSON.stringify({ error: `piloto aceita no máximo ${maxLeads} leads (recebido: ${body.opportunities.length})` }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: campaign, error: cErr } = await admin
      .from("atlas_campaigns")
      .insert({
        name: body.name,
        source: body.source ?? "radar_nap",
        source_nap_id: body.source_nap_id ?? null,
        flow_id: body.flow_id ?? null,
        template_id: body.template_id ?? null,
        assigned_to: body.assigned_to ?? null,
        rules: body.rules ?? {},
        dry_run: true,
        status: "draft",
        created_by: body.created_by ?? null,
        metrics_cache: { leads_selecionados: body.opportunities.length },
        pilot_mode: pilotMode,
        batch_size: body.batch_size ?? 25,
        batch_interval_minutes: body.batch_interval_minutes ?? 10,
        max_leads: maxLeads,
      })
      .select()
      .single();
    if (cErr) throw cErr;

    const leadRows = body.opportunities.map((o) => ({
      campaign_id: campaign.id,
      address_key: o.address_key,
      lead_ref: o,
      phone: o.phone ?? null,
      whatsapp: o.whatsapp ?? null,
      current_stage: "selecionado" as const,
      status: "pending" as const,
    }));
    const { data: leads, error: lErr } = await admin
      .from("atlas_campaign_leads")
      .insert(leadRows)
      .select("id");
    if (lErr) throw lErr;

    await admin.from("atlas_campaign_events").insert({
      campaign_id: campaign.id,
      campaign_lead_id: null,
      event_type: "created",
      payload: { total: leads?.length ?? 0, source: body.source ?? "radar_nap", source_nap_id: body.source_nap_id ?? null },
      created_by: body.created_by ?? null,
    });

    return new Response(JSON.stringify({ campaign, leads_count: leads?.length ?? 0 }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("atlas-maestro-create-campaign error:", msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
