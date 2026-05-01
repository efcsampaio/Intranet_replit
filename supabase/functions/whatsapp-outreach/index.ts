import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { resolveEvolutionInstance, sendEvolutionText } from "../_shared/evolution.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

interface Payload {
  lead_id?: string;
  phone?: string;
  message?: string;
  mode?: "auto" | "manual";
  // optional context for template variables when invoked from client
  variables?: Record<string, string | number | undefined | null>;
}

function sanitizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  // Brazil: ensure country code 55
  if (digits.startsWith("55")) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

function renderTemplate(
  tpl: string,
  vars: Record<string, string | number | undefined | null>,
): string {
  return tpl.replace(/\{(\w+)\}/g, (_m, k) => {
    const v = vars[k];
    return v === undefined || v === null ? "" : String(v);
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const EVO_URL = Deno.env.get("EVOLUTION_API_URL");
    const EVO_KEY = Deno.env.get("EVOLUTION_API_KEY");
    const EVO_INSTANCE_HINT = Deno.env.get("EVOLUTION_INSTANCE");

    if (!EVO_URL || !EVO_KEY) {
      return new Response(
        JSON.stringify({ error: "Evolution API not configured" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const body = (await req.json()) as Payload;
    const mode = body.mode ?? "auto";

    // Load settings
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

    // Resolve lead context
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

    // Anti-spam: cooldown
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

    // Build message
    const vars = {
      nome: lead?.name ?? body.variables?.nome ?? "",
      provedor: lead?.provider ?? body.variables?.provedor ?? "",
      download: lead?.download ?? body.variables?.download ?? "",
      upload: lead?.upload ?? body.variables?.upload ?? "",
      ping: lead?.ping ?? body.variables?.ping ?? "",
      plano: lead?.plan ?? body.variables?.plano ?? "",
      score: body.variables?.score ?? "",
    };
    const message =
      body.message ?? renderTemplate(settings.message_template, vars);

    // Resolve instância (com fallback de auto-discovery se secret estiver inválido)
    let instanceName: string;
    let instanceSource: string;
    try {
      const resolved = await resolveEvolutionInstance({
        url: EVO_URL, apiKey: EVO_KEY, hint: EVO_INSTANCE_HINT,
      });
      instanceName = resolved.instance;
      instanceSource = resolved.source;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return new Response(JSON.stringify({ error: `Evolution: ${msg}` }), {
        status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    console.log(`[outreach] using instance="${instanceName}" source=${instanceSource}`);

    const sent = await sendEvolutionText({
      url: EVO_URL, apiKey: EVO_KEY, instance: instanceName, phone, text: message,
    });
    const evoJson = sent.response;
    const success = sent.ok;

    await admin.from("whatsapp_outreach").insert({
      lead_id: lead?.id ?? body.lead_id ?? null,
      phone,
      message,
      mode,
      status: success ? "success" : "failed",
      error: success ? null : `HTTP ${sent.status}: ${JSON.stringify(evoJson)}`,
      evolution_response: evoJson,
    });

    return new Response(
      JSON.stringify({ success, response: evoJson }),
      {
        status: success ? 200 : 502,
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
