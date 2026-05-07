// Função descartável: cria uma campanha de churn manual e dispara a 1ª mensagem
// usando o template aprovado `_vi_que_seu_teste_indicou` via WhatsApp Cloud API.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  getCloudCredentials,
  sendTemplate,
  templatesFromSettings,
  firstName,
  renderTemplatePreview,
} from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ ok: false, error: "WhatsApp Cloud not configured" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const { data: settings } = await admin.from("whatsapp_settings").select("*").limit(1).maybeSingle();
    const tplCfg = templatesFromSettings(settings);

    const phone = "5511981969605";
    const clientName = "Edson Sampaio";

    // 1) Conversa
    const { data: existingConv } = await admin
      .from("whatsapp_conversations")
      .select("id")
      .eq("phone", phone)
      .order("last_message_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    let conversationId = existingConv?.id;
    if (!conversationId) {
      const { data: newConv, error } = await admin
        .from("whatsapp_conversations")
        .insert({ phone, status: "open" })
        .select("id")
        .single();
      if (error) throw new Error(`conv: ${error.message}`);
      conversationId = newConv.id;
    }

    // 2) Pain points mock
    const months = [
      "2025-12-15", "2025-11-22", "2025-11-08", "2025-10-19",
      "2025-09-27", "2025-09-05", "2025-08-14",
    ];
    const techTickets = months.map((data, i) => ({
      id: `mock-${i + 1}`, data, status: "fechado",
      assunto: "Lentidão em horário de pico", setor: "Suporte Técnico N1",
      titulo: "Conexão lenta após 19h",
      mensagem: "Cliente relata quedas e lentidão recorrente entre 19h e 23h, com travamentos em streaming e jogos online.",
    }));
    const painPoints = {
      cancellation_reason_full: "Insatisfação: muitas quedas de sinal e lentidão em horários de pico",
      cancellation_category: "qualidade_tecnica",
      technical_tickets_12m: techTickets,
      technical_tickets_count: techTickets.length,
      generated_at: new Date().toISOString(),
    };

    const contractId = "MANUAL-EDSON-001";
    const { error: campErr } = await admin
      .from("churn_campaigns")
      .upsert({
        ixc_contract_id: contractId,
        ixc_client_id: "MANUAL-EDSON",
        client_name: clientName,
        phone,
        city: "São Paulo",
        old_plan_name: "400 MEGAS",
        old_plan_value: 129.9,
        activation_date: "2019-05-01",
        cancellation_date: "2026-01-15",
        tenure_days: 80 * 30,
        cancellation_reason: "Insatisfação com qualidade — quedas e lentidão em horário de pico",
        cancellation_category: "qualidade_tecnica",
        detected_pain_points: painPoints,
        status: "pending",
        conversation_id: conversationId,
      }, { onConflict: "ixc_contract_id" });
    if (campErr) throw new Error(`camp: ${campErr.message}`);

    const nomeStr = firstName(clientName);
    const variables = [nomeStr, 50, "outro provedor"];
    const namedVariables = { nome: nomeStr, numero_mb2: "50", provedor: "outro provedor" };
    const headerNamedVariables = { numero_mb1: "50" };
    const sent = await sendTemplate({
      creds, phone,
      templateName: tplCfg.outreach_speedtest,
      language: tplCfg.language,
      variables, namedVariables, headerNamedVariables,
    });
    const message = renderTemplatePreview(tplCfg.outreach_speedtest, variables);

    if (sent.ok) {
      await admin.from("whatsapp_messages").insert({
        conversation_id: conversationId,
        role: "assistant",
        content: message,
        metadata: { source: "churn_seed_test", contract_id: contractId, template: tplCfg.outreach_speedtest },
      });
      await admin.from("whatsapp_conversations")
        .update({ last_message_at: new Date().toISOString() })
        .eq("id", conversationId);
      await admin.from("churn_campaigns")
        .update({ status: "sent", sent_at: new Date().toISOString() })
        .eq("ixc_contract_id", contractId);
    }

    await admin.from("whatsapp_outreach").insert({
      phone, message, mode: "auto",
      status: sent.ok ? "success" : "failed",
      evolution_response: { provider: "whatsapp_cloud", template: tplCfg.outreach_speedtest, ...sent.response },
      error: sent.ok ? null : sent.error,
    });

    return new Response(JSON.stringify({
      ok: sent.ok,
      conversation_id: conversationId,
      contract_id: contractId,
      template: tplCfg.outreach_speedtest,
      response: sent.response,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: e instanceof Error ? e.message : String(e) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
