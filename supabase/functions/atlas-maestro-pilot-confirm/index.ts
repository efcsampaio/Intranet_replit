// atlas-maestro-pilot-confirm — registra confirmação explícita antes do 1º envio real.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

export const CONFIRM_PHRASE =
  "Confirmo que desejo iniciar envio real via API oficial da Meta.";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;

    const auth = req.headers.get("Authorization") ?? "";
    const userClient = createClient(SUPABASE_URL, ANON, {
      global: { headers: { Authorization: auth } },
    });
    const { data: userRes } = await userClient.auth.getUser();
    const userId = userRes?.user?.id;
    if (!userId) {
      return new Response(JSON.stringify({ error: "unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const body = (await req.json()) as { campaign_id: string; phrase: string };
    if (!body.campaign_id || (body.phrase ?? "").trim() !== CONFIRM_PHRASE) {
      return new Response(JSON.stringify({ error: "invalid_phrase", expected: CONFIRM_PHRASE }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: campaign, error } = await admin
      .from("atlas_campaigns")
      .update({
        pilot_confirmed_at: new Date().toISOString(),
        pilot_confirmed_by: userId,
        dry_run: false,
        status: "ready",
      })
      .eq("id", body.campaign_id)
      .eq("pilot_mode", true)
      .select()
      .single();
    if (error) throw error;

    await admin.from("atlas_campaign_events").insert({
      campaign_id: body.campaign_id,
      event_type: "pilot_confirmed",
      payload: { by: userId, at: new Date().toISOString() },
      created_by: userId,
    });

    // Auto-publica o piloto no calendário de disparos (amanhã em America/Sao_Paulo).
    try {
      const nowSP = new Date(Date.now() - 3 * 3600 * 1000);
      nowSP.setUTCDate(nowSP.getUTCDate() + 1);
      const tomorrow = nowSP.toISOString().slice(0, 10);
      const cap = Math.max(1, Number((campaign as any)?.max_leads ?? 50));
      await admin.from("dispatch_calendar_schedule").upsert({
        campaign_key: "atlas_piloto",
        scheduled_date: tomorrow,
        cap,
        window_start: "09:00:00",
        window_end: "18:00:00",
        status: "planned",
        auto_generated: true,
        notes: `Piloto Atlas: ${(campaign as any)?.name ?? body.campaign_id}`,
      }, { onConflict: "campaign_key,scheduled_date" });
    } catch (e) {
      console.error("calendar auto-publish failed", e);
    }

    return new Response(JSON.stringify({ ok: true, campaign }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
