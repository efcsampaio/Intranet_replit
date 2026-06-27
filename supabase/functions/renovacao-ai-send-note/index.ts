// renovacao-ai-send-note
// Envia um texto avulso pra uma conversa do fluxo renov_ia (free-form, dentro
// da janela de 24h) e registra como mensagem do assistente. Usado quando o
// supervisor quer reforçar uma informação sem tirar o cliente do bot.
//
// POST { phone: string, text: string, persona?: string }
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const creds = getCloudCredentials();
    if (!creds) return new Response(JSON.stringify({ error: "no_creds" }), { status: 500, headers: corsHeaders });
    const body = await req.json();
    const phone = String(body.phone || "").trim();
    const text = String(body.text || "").trim();
    const persona = String(body.persona || "cecilia");
    if (!phone || !text) return new Response(JSON.stringify({ error: "phone_text_required" }), { status: 400, headers: corsHeaders });

    const { data: conv } = await admin
      .from("whatsapp_conversations").select("id").eq("phone", phone)
      .order("last_message_at", { ascending: false }).limit(1).maybeSingle();

    const r = await sendText({ creds, phone, text });
    if (!r.ok) return new Response(JSON.stringify({ error: "send_failed", detail: r.error }), { status: 500, headers: corsHeaders });

    if (conv?.id) {
      await admin.from("whatsapp_messages").insert({
        conversation_id: conv.id, role: "assistant", content: text,
        wa_message_id: r.messageId ?? null,
        metadata: { kind: "renovacao_ai_supervisor_note", persona },
      });
      await admin.from("whatsapp_conversations").update({ last_message_at: new Date().toISOString() }).eq("id", conv.id);
    }
    return new Response(JSON.stringify({ ok: true, message_id: r.messageId, conversation_id: conv?.id ?? null }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), { status: 500, headers: corsHeaders });
  }
});
