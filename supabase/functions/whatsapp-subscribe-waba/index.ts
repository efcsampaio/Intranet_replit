// Inscreve o app dono do token na WABA para receber webhooks.
// Aditivo: não afeta outras inscrições existentes.
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

const WABA_ID = "1796414748036907";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const token =
    Deno.env.get("WHATSAPP_LEMBRETE_TOKEN") ||
    Deno.env.get("WHATSAPP_CLOUD_TOKEN") ||
    Deno.env.get("WHATSAPP_ACCESS_TOKEN");

  if (!token) {
    return new Response(
      JSON.stringify({ error: "no_token", tried: ["WHATSAPP_LEMBRETE_TOKEN", "WHATSAPP_CLOUD_TOKEN", "WHATSAPP_ACCESS_TOKEN"] }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  const url = new URL(req.url);
  const method = url.searchParams.get("action") === "unsubscribe" ? "DELETE" : "POST";

  // 1) Subscribe/Unsubscribe
  const subRes = await fetch(
    `https://graph.facebook.com/v21.0/${WABA_ID}/subscribed_apps`,
    { method, headers: { Authorization: `Bearer ${token}` } },
  );
  const subBody = await subRes.json().catch(() => ({}));

  // 2) List current subscribed apps
  const listRes = await fetch(
    `https://graph.facebook.com/v21.0/${WABA_ID}/subscribed_apps`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  const listBody = await listRes.json().catch(() => ({}));

  return new Response(
    JSON.stringify({
      action: method,
      waba_id: WABA_ID,
      subscribe_result: { status: subRes.status, body: subBody },
      subscribed_apps: listBody,
    }, null, 2),
    { status: subRes.ok ? 200 : 502, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
});
