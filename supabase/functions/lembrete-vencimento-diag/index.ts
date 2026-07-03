// Diagnóstico da WABA de lembrete: mostra qual phone_id o env está usando,
// dados do número na Meta, e lista todos os números da WABA nova.
import { getLembreteCredentials } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const GRAPH = "v21.0";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const creds = getLembreteCredentials();
  if (!creds) {
    return new Response(JSON.stringify({ error: "creds missing" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  const wabaId = Deno.env.get("WHATSAPP_LEMBRETE_WABA_ID") || "";
  const displayNumber = Deno.env.get("WHATSAPP_LEMBRETE_DISPLAY_NUMBER") || "";

  const h = { Authorization: `Bearer ${creds.token}` };

  // 1) info do phone_id configurado
  const phoneInfo = await fetch(
    `https://graph.facebook.com/${GRAPH}/${creds.phoneNumberId}?fields=id,display_phone_number,verified_name,quality_rating,name_status,code_verification_status,messaging_limit_tier,platform_type`,
    { headers: h },
  ).then((r) => r.json()).catch((e) => ({ error: String(e) }));

  // 2) lista todos os phone numbers da WABA nova
  let wabaPhones: any = null;
  if (wabaId) {
    wabaPhones = await fetch(
      `https://graph.facebook.com/${GRAPH}/${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name,quality_rating,messaging_limit_tier,code_verification_status,platform_type`,
      { headers: h },
    ).then((r) => r.json()).catch((e) => ({ error: String(e) }));
  }

  // 3) escopos/debug do token
  const debug = await fetch(
    `https://graph.facebook.com/${GRAPH}/debug_token?input_token=${creds.token}&access_token=${creds.token}`,
    { headers: h },
  ).then((r) => r.json()).catch((e) => ({ error: String(e) }));

  return new Response(JSON.stringify({
    env: {
      WHATSAPP_LEMBRETE_PHONE_ID: creds.phoneNumberId,
      WHATSAPP_LEMBRETE_WABA_ID: wabaId,
      WHATSAPP_LEMBRETE_DISPLAY_NUMBER: displayNumber,
    },
    phone_info_meta: phoneInfo,
    waba_phone_numbers: wabaPhones,
    token_debug: debug,
  }, null, 2), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
});
