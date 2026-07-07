import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  getCloudCredentials,
  sendTemplate,
  sanitizePhone,
  templatesFromSettings,
  firstName,
  renderTemplatePreview,
} from "../_shared/whatsapp-cloud.ts";
import { checkOutboundAndLog as checkOutbound, logOutbound } from "../_shared/outbound-guard.ts";
import { requireRole } from "../_shared/require-role.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

interface Payload {
  lead_id?: string;
  phone?: string;
  mode?: "auto" | "manual";
  variables?: Record<string, string | number | undefined | null>;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const auth = await requireRole(req, ["admin", "supervisor", "comercial"]);
    if (!auth.ok) return auth.response;

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(
        JSON.stringify({ error: "WhatsApp Cloud API not configured" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const body = (await req.json()) as Payload;
    const mode = body.mode ?? "auto";

    const { data: settings } = await admin
      .from("whatsapp_settings")
      .select("*")
      .limit(1)
      .maybeSingle();

    if (!settings) {
      return new Response(JSON.stringify({ error: "Settings missing" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (mode === "auto" && !settings.auto_send_enabled) {
      return new Response(JSON.stringify({ skipped: "auto_disabled" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const tplCfg = templatesFromSettings(settings);

    let lead: any = null;
    if (body.lead_id) {
      const { data } = await admin
        .from("leads")
        .select("*")
        .eq("id", body.lead_id)
        .maybeSingle();
      lead = data;
    }

    const rawPhone = body.phone ?? lead?.whatsapp;
    if (!rawPhone) {
      return new Response(JSON.stringify({ error: "phone missing" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const phone = sanitizePhone(rawPhone);

    const { data: canSend } = await admin.rpc("can_send_whatsapp", {
      _phone: phone,
      _days: settings.cooldown_days,
    });
    if (canSend === false) {
      return new Response(JSON.stringify({ skipped: "cooldown" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Guarda global (Meta spam alert): blacklist + opt-out + throttle.
    const guard = await checkOutbound(admin, {
      phone,
      queueKey: "outreach",
    });
    if (!guard.allowed) {
      await admin.from("whatsapp_outreach").insert({
        lead_id: lead?.id ?? body.lead_id ?? null,
        phone,
        message: "[blocked]",
        mode,
        status: "skipped",
        error: `${guard.reason}: ${guard.message ?? ""}`.trim(),
      });
      return new Response(
        JSON.stringify({ skipped: guard.reason, message: guard.message }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const nome = firstName(lead?.name ?? body.variables?.nome ?? "");
    const provedor = String(lead?.provider ?? body.variables?.provedor ?? "").trim();
    const download = String(lead?.download ?? body.variables?.download ?? "").trim();

    let templateName: string;
    let variables: Array<string | number> = [];
    let namedVariables: Record<string, string | number> | undefined;
    let headerNamedVariables: Record<string, string | number> | undefined;
    const safeName = nome || "tudo bem";
    if (provedor && download) {
      templateName = tplCfg.outreach_speedtest;
      namedVariables = { nome: safeName, numero_mb2: String(download), provedor };
      headerNamedVariables = { numero_mb1: String(download) };
      variables = [safeName, download, provedor];
    } else {
      templateName = tplCfg.outreach_default;
      headerNamedVariables = { nome: safeName };
    }

    const sent = await sendTemplate({
      creds, phone, templateName, language: tplCfg.language, variables, namedVariables, headerNamedVariables,
    });

    const message = renderTemplatePreview(templateName, variables);

    if (sent.ok) {
      await logOutbound(admin, {
        phone,
        queueKey: "outreach",
        functionName: "whatsapp-outreach",
      });
    }

    await admin.from("whatsapp_outreach").insert({
      lead_id: lead?.id ?? body.lead_id ?? null,
      phone,
      message,
      mode,
      status: sent.ok ? "success" : "failed",
      error: sent.ok ? null : sent.error,
      evolution_response: { provider: "whatsapp_cloud", template: templateName, ...sent.response },
    });

    return new Response(
      JSON.stringify({ success: sent.ok, template: templateName, response: sent.response }),
      {
        status: sent.ok ? 200 : 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("whatsapp-outreach error:", msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
