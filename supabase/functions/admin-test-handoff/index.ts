// Rota administrativa para testar o template handoff_k2.
// POST body: { installation_contact_id: string, context: string }
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { getCloudCredentials, sendHandoffByContact } from "../_shared/whatsapp-cloud.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const body = await req.json().catch(() => ({}));
    const installationContactId: string | undefined =
      body.installation_contact_id ?? body.installationContactId;
    const contexto: string | undefined = body.context ?? body.contexto;

    if (!installationContactId || !contexto) {
      return new Response(
        JSON.stringify({ error: "installation_contact_id e context são obrigatórios" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(
        JSON.stringify({ error: "WhatsApp Cloud não configurado (WHATSAPP_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID)" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const r = await sendHandoffByContact({
      admin, creds, installationContactId, contexto,
    });

    console.log("[admin-test-handoff] result", {
      contact_id: r.contact_id, ok: r.ok, status: r.status, error: r.error,
    });

    return new Response(
      JSON.stringify({
        ok: r.ok,
        status: r.status,
        message_id: r.messageId ?? null,
        contact_id: r.contact_id,
        contexto,
        error: r.error ?? null,
      }),
      {
        status: r.ok ? 200 : 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (e) {
    console.error("[admin-test-handoff] error:", e);
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
