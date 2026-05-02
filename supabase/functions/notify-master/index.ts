// notify-master: envia notificações via WhatsApp para o(s) contato(s) master da Elis
// Chamado internamente por outras edge functions (whatsapp-ai-respond, outreach-log-generate, etc).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type Kind = "client_response" | "outreach_summary" | "ai_help";

interface Payload {
  kind: Kind;
  message: string;
  conversation_id?: string;
  phone?: string;
  client_name?: string;
  meta?: Record<string, unknown>;
}

const EVOLUTION_API_URL = Deno.env.get("EVOLUTION_API_URL")!;
const EVOLUTION_API_KEY = Deno.env.get("EVOLUTION_API_KEY")!;
const EVOLUTION_INSTANCE = Deno.env.get("EVOLUTION_INSTANCE")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

async function sendWhatsApp(to: string, text: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const url = `${EVOLUTION_API_URL.replace(/\/$/, "")}/message/sendText/${EVOLUTION_INSTANCE}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: EVOLUTION_API_KEY },
      body: JSON.stringify({ number: to, text }),
    });
    if (!res.ok) {
      const t = await res.text().catch(() => "");
      return { ok: false, error: `evolution ${res.status}: ${t.slice(0, 200)}` };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const body = (await req.json()) as Payload;
    if (!body?.kind || !body?.message) {
      return new Response(JSON.stringify({ error: "kind and message required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    const { data: contacts } = await supabase
      .from("crm_master_contact")
      .select("*")
      .eq("active", true);

    if (!contacts || contacts.length === 0) {
      return new Response(JSON.stringify({ ok: true, sent: 0, reason: "no active master" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const flagByKind: Record<Kind, keyof typeof contacts[number]> = {
      client_response: "notify_on_client_response",
      outreach_summary: "notify_on_outreach_summary",
      ai_help: "notify_on_ai_help_request",
    };

    let sent = 0;
    for (const c of contacts) {
      if (!c[flagByKind[body.kind]]) continue;
      const result = await sendWhatsApp(c.phone, body.message);
      await supabase.from("crm_master_notifications").insert({
        kind: body.kind,
        conversation_id: body.conversation_id ?? null,
        phone: body.phone ?? null,
        client_name: body.client_name ?? null,
        payload: { message: body.message, meta: body.meta ?? {} },
        sent_ok: result.ok,
        error: result.error ?? null,
      });
      if (result.ok) sent++;
    }

    return new Response(JSON.stringify({ ok: true, sent }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
