// lembrete-vencimento-send-message
// Envio de texto pelo operador humano da fila Lembrete D-1 usando as
// credenciais do 2º número (Sofia). Espelha whatsapp-operator-send.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getLembreteCredentials, sendText } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const supa = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const creds = getLembreteCredentials();
  if (!creds) return new Response(JSON.stringify({ error: "lembrete creds ausente" }),
    { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  const body = await req.json().catch(() => ({}));
  const conversationId = String(body?.conversation_id ?? "");
  const text = String(body?.text ?? "").trim();
  if (!conversationId || !text) {
    return new Response(JSON.stringify({ error: "conversation_id e text obrigatórios" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const { data: conv } = await supa
    .from("whatsapp_conversations")
    .select("id, phone, queue_key")
    .eq("id", conversationId)
    .maybeSingle();
  if (!conv?.phone) {
    return new Response(JSON.stringify({ error: "conversa não encontrada" }),
      { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const send = await sendText({ creds, phone: conv.phone, text });
  await supa.from("whatsapp_messages").insert({
    conversation_id: conversationId,
    role: "assistant",
    content: text,
    metadata: { kind: "lembrete_d1_operator", wa_message_id: send.messageId, ok: send.ok, error: send.error },
  });
  await supa.from("whatsapp_conversations").update({ status: "open" }).eq("id", conversationId);

  return new Response(JSON.stringify({ ok: send.ok, messageId: send.messageId, error: send.error }),
    { status: send.ok ? 200 : 502, headers: { ...corsHeaders, "Content-Type": "application/json" } });
});
