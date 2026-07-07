// One-off: envia mensagem de correção/desculpa para retomar o trilho Atlas.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getLembreteCredentials, getCloudCredentials, sendText, sanitizePhone } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const { phone, text } = await req.json();
  const creds = getLembreteCredentials() ?? getCloudCredentials();
  if (!creds) return new Response(JSON.stringify({ error: "no_creds" }), { status: 500, headers: corsHeaders });
  const p = sanitizePhone(phone);
  const res = await sendText({ creds, phone: p, text });

  // Log no histórico
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: conv } = await admin
    .from("whatsapp_conversations")
    .select("id")
    .eq("phone", p)
    .order("last_message_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (conv?.id) {
    await admin.from("whatsapp_messages").insert({
      conversation_id: conv.id,
      role: "assistant",
      content: text,
      status: res.ok ? "sent" : "failed",
    });
  }
  return new Response(JSON.stringify(res), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
});
