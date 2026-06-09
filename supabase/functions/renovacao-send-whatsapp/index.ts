// renovacao-send-whatsapp: envia mensagem individual de renovação via Meta Cloud
// (mesmas credenciais do CRM, persona Elis). Respeita crm_blacklist.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText, sanitizePhone } from "../_shared/whatsapp-cloud.ts";
import { loadBlacklist } from "../_shared/blacklist.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" },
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
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) {
      return new Response(JSON.stringify({ error: "unauthenticated" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", user.id);
    const allowed = (roles ?? []).some((r: any) => ["admin", "cobranca", "comercial", "supervisor"].includes(String(r.role)));
    if (!allowed) {
      return new Response(JSON.stringify({ error: "forbidden" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const renovacaoId = String(body?.renovacao_id ?? "").trim();
    const text = String(body?.text ?? "").trim();
    if (!renovacaoId || !text) {
      return new Response(JSON.stringify({ error: "missing_params" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (text.length > 4000) {
      return new Response(JSON.stringify({ error: "text_too_long" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: row, error: rowErr } = await admin
      .from("contratos_renovacao")
      .select("id, ixc_cliente_id, ixc_contrato_id, cliente_telefone, cliente_nome")
      .eq("id", renovacaoId)
      .maybeSingle();
    if (rowErr || !row) {
      return new Response(JSON.stringify({ error: "renovacao_not_found" }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!row.cliente_telefone) {
      return new Response(JSON.stringify({ error: "no_phone" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Blacklist
    const bl = await loadBlacklist(admin);
    if (bl.has({ phone: row.cliente_telefone, clientId: row.ixc_cliente_id, contractId: row.ixc_contrato_id })) {
      return new Response(JSON.stringify({ error: "blacklisted" }), {
        status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ error: "whatsapp_credentials_missing" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const phone = sanitizePhone(row.cliente_telefone);
    const result = await sendText(creds, phone, text);

    // Log em client_outreach_log
    try {
      await admin.from("client_outreach_log").insert({
        channel: "whatsapp_cloud",
        campaign: "renovacao_contrato",
        ixc_client_id: row.ixc_cliente_id,
        ixc_contract_id: row.ixc_contrato_id,
        phone,
        client_name: row.cliente_nome,
        message_body: text,
        status: result.ok ? "sent" : "failed",
        provider_message_id: result.messageId ?? null,
        provider_response: result.response ?? null,
        error_message: result.error ?? null,
        sent_by: user.id,
      });
    } catch (e) {
      console.warn("[renovacao-send-whatsapp] outreach log error:", e);
    }

    if (result.ok) {
      await admin
        .from("contratos_renovacao")
        .update({
          status_negociacao: "em_negociacao",
          ultimo_contato_at: new Date().toISOString(),
          responsavel_user_id: user.id,
        })
        .eq("id", renovacaoId);
    }

    return new Response(JSON.stringify({
      ok: result.ok,
      message_id: result.messageId ?? null,
      error: result.error ?? null,
    }), {
      status: result.ok ? 200 : 502,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("[renovacao-send-whatsapp] error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
