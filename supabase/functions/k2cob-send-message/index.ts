// k2cob-send-message: envia mensagem do agente para o cliente via Evolution e registra em k2cob_messages
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { resolveEvolutionInstance, sendEvolutionText } from "../_shared/evolution.ts";
import { notifyAdminsPush } from "../_shared/notify-admins-push.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
    } = await userClient.auth.getUser();
    if (!user) {
      return new Response(JSON.stringify({ error: "unauthenticated" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const conversation_id = String(body?.conversation_id ?? "").trim();
    const text = String(body?.body ?? "").trim();
    if (!conversation_id || !text) {
      return new Response(JSON.stringify({ error: "missing_params" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (text.length > 4000) {
      return new Response(JSON.stringify({ error: "text_too_long" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    // role check (admin/cobranca)
    const { data: roles } = await admin
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id);
    const allowed = (roles ?? []).some((r: any) =>
      ["admin", "cobranca"].includes(String(r.role)),
    );
    if (!allowed) {
      return new Response(JSON.stringify({ error: "forbidden" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: conv, error: convErr } = await admin
      .from("k2cob_conversations")
      .select("id, phone, assigned_to, status")
      .eq("id", conversation_id)
      .single();
    if (convErr || !conv) {
      return new Response(JSON.stringify({ error: "conversation_not_found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (conv.assigned_to && conv.assigned_to !== user.id) {
      return new Response(JSON.stringify({ error: "not_assigned_to_you" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const EVO_URL = Deno.env.get("EVOLUTION_API_URL")!;
    const EVO_KEY = Deno.env.get("EVOLUTION_API_KEY")!;
    const EVO_HINT = Deno.env.get("EVOLUTION_INSTANCE");

    let evoResp: any = null;
    let evoOk = false;
    try {
      const { instance } = await resolveEvolutionInstance({
        url: EVO_URL,
        apiKey: EVO_KEY,
        hint: EVO_HINT,
      });
      const r = await sendEvolutionText({
        url: EVO_URL,
        apiKey: EVO_KEY,
        instance,
        phone: conv.phone,
        text,
      });
      evoOk = r.ok;
      evoResp = r.response;
    } catch (e) {
      evoResp = { error: String(e) };
    }

    if (!evoOk) {
      await notifyAdminsPush(admin, {
        title: "K2Cob: falha ao enviar WhatsApp",
        body: `Conversa ${conv.id.slice(0, 8)} — ${conv.phone}`,
        dedupeKey: `k2cob-send-fail:${conv.id}`,
        url: "/k2cob",
      }).catch(() => {});
      return new Response(
        JSON.stringify({ error: "evolution_failed", details: evoResp }),
        {
          status: 502,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const waMessageId = evoResp?.key?.id ?? evoResp?.messageId ?? null;

    const { data: inserted, error: insErr } = await admin
      .from("k2cob_messages")
      .insert({
        conversation_id: conv.id,
        direction: "outbound",
        body: text,
        sent_by: user.id,
        wa_message_id: waMessageId,
        wa_status: "sent",
      })
      .select("*")
      .single();

    if (insErr) {
      return new Response(
        JSON.stringify({ error: "insert_failed", details: insErr.message }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    await admin
      .from("k2cob_conversations")
      .update({
        last_message_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        status: "em_atendimento",
        assigned_to: conv.assigned_to ?? user.id,
      })
      .eq("id", conv.id);

    return new Response(JSON.stringify({ ok: true, message: inserted }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(
      JSON.stringify({ error: "internal", details: String(e) }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});
