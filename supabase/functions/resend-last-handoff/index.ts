// resend-last-handoff: reenvia último briefing comercial via texto livre.
// IMPORTANTE: só funciona se houver janela de 24h aberta com o destinatário.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { sendHandoffText, evolutionConfigured } from "../_shared/handoff-sender.ts";
import { sanitizePhone } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const COMMERCIAL = Deno.env.get("COMMERCIAL_HANDOFF_NUMBER");

    if (!COMMERCIAL) {
      return new Response(JSON.stringify({ error: "COMMERCIAL_HANDOFF_NUMBER não configurado" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ error: "WhatsApp Cloud not configured" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const { data: campaign, error } = await admin
      .from("churn_campaigns")
      .select("id, client_name, phone, handoff_briefing, handoff_sent_at")
      .not("handoff_briefing", "is", null)
      .order("handoff_sent_at", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();

    if (error) throw new Error(`db: ${error.message}`);
    if (!campaign?.handoff_briefing) {
      return new Response(JSON.stringify({ error: "nenhum briefing encontrado" }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const number = sanitizePhone(COMMERCIAL);
    const text = `🧪 *TESTE — reenvio do último handoff*\n\n${campaign.handoff_briefing}`;

    const sent = await sendText({ creds, phone: number, text });

    return new Response(JSON.stringify({
      ok: sent.ok,
      status: sent.status,
      number,
      campaign_id: campaign.id,
      client_name: campaign.client_name,
      response: sent.response,
      error: sent.error,
      note: sent.ok ? null : "Texto livre só funciona se houver janela de 24h aberta com o número.",
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
