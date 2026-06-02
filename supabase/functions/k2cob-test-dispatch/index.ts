// k2cob-test-dispatch: dispara um template K2Cob (Isabela) para UM alvo,
// com possibilidade de sobrescrever o telefone (para testes internos).
// Requer admin OU cobranca. Usa Meta WhatsApp Cloud API.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  getCloudCredentials,
  sendTemplate,
  renderTemplatePreview,
  firstName,
  formatDateBR,
} from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ALLOWED_TEMPLATES = new Set([
  "k2cob_lembrete_suave_d2",
  "k2cob_aviso_corte_d6",
  "k2cob_corte_d7",
  "k2cob_reengajamento_d11",
  "k2cob_retencao_d21",
]);

function brl(v: number | string | null | undefined): string {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(",", "."));
  if (!Number.isFinite(n)) return "0,00";
  return n.toFixed(2).replace(".", ",");
}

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

    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) {
      return new Response(JSON.stringify({ error: "unauthenticated" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const { data: roles } = await admin
      .from("user_roles").select("role").eq("user_id", user.id);
    const allowed = (roles ?? []).some((r: any) =>
      ["admin", "cobranca"].includes(String(r.role)),
    );
    if (!allowed) {
      return new Response(JSON.stringify({ error: "forbidden" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const alvoId = String(body?.alvo_id ?? "").trim();
    const templateName = String(body?.template ?? "").trim();
    const overridePhone = String(body?.phone ?? "").replace(/\D/g, "");

    if (!alvoId || !templateName) {
      return new Response(JSON.stringify({ error: "missing_params" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!ALLOWED_TEMPLATES.has(templateName)) {
      return new Response(JSON.stringify({ error: "template_not_allowed", templateName }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: alvo, error: alvoErr } = await admin
      .from("k2cob_contratos_alvo")
      .select("id, client_name, phone, valor_em_aberto, vencimento_mais_antigo")
      .eq("id", alvoId).single();
    if (alvoErr || !alvo) {
      return new Response(JSON.stringify({ error: "alvo_not_found" }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const phone = overridePhone || String(alvo.phone || "").replace(/\D/g, "");
    if (!phone) {
      return new Response(JSON.stringify({ error: "phone_empty" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Persiste o telefone usado no alvo — sem isso o webhook não consegue
    // casar a resposta inbound ("Quero receber o PIX") com este contrato e
    // a mensagem cai no bot padrão do CRM (persona Janiel/winback).
    if (overridePhone && overridePhone !== String(alvo.phone || "").replace(/\D/g, "")) {
      await admin
        .from("k2cob_contratos_alvo")
        .update({ phone: overridePhone })
        .eq("id", alvo.id)
        .then(() => {}, () => {});
    }


    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ error: "whatsapp_cloud_not_configured" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const vars = [
      firstName(alvo.client_name),
      brl(alvo.valor_em_aberto),
      formatDateBR(alvo.vencimento_mais_antigo as unknown as string),
    ];

    const result = await sendTemplate({
      creds,
      phone,
      templateName,
      language: "pt_BR",
      variables: vars,
    });

    const preview = renderTemplatePreview(templateName, vars);

    return new Response(
      JSON.stringify({
        ok: result.ok,
        status: result.status,
        messageId: result.messageId,
        error: result.error,
        sent_to: phone,
        used_override: !!overridePhone,
        template: templateName,
        variables: vars,
        preview,
      }),
      {
        status: result.ok ? 200 : 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (e) {
    console.error("[k2cob-test-dispatch] error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
