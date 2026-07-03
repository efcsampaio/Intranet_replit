// Inscreve o app dono do token na WABA para receber webhooks.
// Aditivo: não afeta outras inscrições existentes.
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const token = Deno.env.get("WHATSAPP_LEMBRETE_ACCESS_TOKEN");
  const wabaId = Deno.env.get("WHATSAPP_LEMBRETE_WABA_ID") || "1796414748036907";

  if (!token) {
    return new Response(JSON.stringify({ error: "no_token" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const url = new URL(req.url);
  const method = url.searchParams.get("action") === "unsubscribe" ? "DELETE" : "POST";

  const subRes = await fetch(
    `https://graph.facebook.com/v21.0/${wabaId}/subscribed_apps`,
    { method, headers: { Authorization: `Bearer ${token}` } },
  );
  const subBody = await subRes.json().catch(() => ({}));

  const listRes = await fetch(
    `https://graph.facebook.com/v21.0/${wabaId}/subscribed_apps`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  const listBody = await listRes.json().catch(() => ({}));

  return new Response(
    JSON.stringify({
      action: method,
      waba_id: wabaId,
      subscribe_result: { status: subRes.status, body: subBody },
      subscribed_apps: listBody,
    }, null, 2),
    { status: subRes.ok ? 200 : 502, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
});
