// Função descartável: cria uma campanha de churn manual (cliente fora do IXC)
// e dispara a 1ª mensagem da Cecília via Evolution.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const EVO_URL = Deno.env.get("EVOLUTION_API_URL")!;
    const EVO_KEY = Deno.env.get("EVOLUTION_API_KEY")!;
    let EVO_INSTANCE = "";
    let debugList: any = null;
    try {
      const baseFetch = /^https?:\/\//i.test(EVO_URL) ? EVO_URL : `https://${EVO_URL}`;
      const listRes = await fetch(`${baseFetch.replace(/\/$/, "")}/instance/fetchInstances`, {
        headers: { apikey: EVO_KEY },
      });
      const list = await listRes.json();
      debugList = Array.isArray(list)
        ? list.map((i: any) => ({ name: i.name, status: i.connectionStatus }))
        : list;
      if (Array.isArray(list) && list.length > 0) {
        const open = list.find((i: any) => i.connectionStatus === "open") || list[0];
        if (open?.name) EVO_INSTANCE = open.name;
      }
    } catch (e) {
      debugList = { error: String(e) };
    }
    if (!EVO_INSTANCE) EVO_INSTANCE = Deno.env.get("EVOLUTION_INSTANCE") || "Bot_Vendas_k1";

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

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

    // 2) 7 chamados técnicos simulados (lentidão em horário de pico)
    const months = [
      "2025-12-15", "2025-11-22", "2025-11-08", "2025-10-19",
      "2025-09-27", "2025-09-05", "2025-08-14",
    ];
    const techTickets = months.map((data, i) => ({
      id: `mock-${i + 1}`,
      data,
      status: "fechado",
      assunto: "Lentidão em horário de pico",
      setor: "Suporte Técnico N1",
      titulo: "Conexão lenta após 19h",
      mensagem:
        "Cliente relata quedas e lentidão recorrente entre 19h e 23h, com travamentos em streaming e jogos online.",
    }));

    const painPoints = {
      cancellation_reason_full:
        "Insatisfação: muitas quedas de sinal e lentidão em horários de pico",
      cancellation_category: "qualidade_tecnica",
      technical_tickets_12m: techTickets,
      technical_tickets_count: techTickets.length,
      generated_at: new Date().toISOString(),
    };

    // 3) churn_campaigns (upsert por contract_id mock)
    const contractId = "MANUAL-EDSON-001";
    const { error: campErr } = await admin
      .from("churn_campaigns")
      .upsert(
        {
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
          cancellation_reason:
            "Insatisfação com qualidade — quedas e lentidão em horário de pico",
          cancellation_category: "qualidade_tecnica",
          detected_pain_points: painPoints,
          status: "pending",
          conversation_id: conversationId,
        },
        { onConflict: "ixc_contract_id" },
      );
    if (campErr) throw new Error(`camp: ${campErr.message}`);

    // 4) Mensagem inicial da Elis (analista de relacionamento K2)
    const message =
      `Oi Edson! 👋 Aqui é a Elis, da K2 Network.\n\n` +
      `Vi que você esteve com a gente até janeiro/2026 no plano 400 MEGAS. ` +
      `Estamos fazendo uma pesquisa rápida com quem deixou nossa base — me ajuda com 2 perguntinhas? Prometo ser breve 🙏\n\n` +
      `Como está sendo sua experiência com o provedor atual?`;

    // 5) Enviar via Evolution
    const baseUrl = /^https?:\/\//i.test(EVO_URL) ? EVO_URL : `https://${EVO_URL}`;
    const evoUrl = `${baseUrl.replace(/\/$/, "")}/message/sendText/${EVO_INSTANCE}`;
    const evoRes = await fetch(evoUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: EVO_KEY },
      body: JSON.stringify({ number: phone, text: message }),
    });
    const evoJson = await evoRes.json().catch(() => ({}));
    const success = evoRes.ok;

    if (success) {
      await admin.from("whatsapp_messages").insert({
        conversation_id: conversationId,
        role: "assistant",
        content: message,
        metadata: { source: "churn_seed_test", contract_id: contractId },
      });
      await admin
        .from("whatsapp_conversations")
        .update({ last_message_at: new Date().toISOString() })
        .eq("id", conversationId);
      await admin
        .from("churn_campaigns")
        .update({ status: "sent", sent_at: new Date().toISOString() })
        .eq("ixc_contract_id", contractId);
    }

    await admin.from("whatsapp_outreach").insert({
      phone,
      message,
      mode: "auto",
      status: success ? "success" : "failed",
      evolution_response: evoJson,
      error: success ? null : `HTTP ${evoRes.status}`,
    });

    return new Response(
      JSON.stringify({
        ok: success,
        conversation_id: conversationId,
        contract_id: contractId,
        evolution_status: evoRes.status,
        evolution_response: evoJson,
        used_instance: EVO_INSTANCE,
        debug_instances: debugList,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    return new Response(
      JSON.stringify({ ok: false, error: e instanceof Error ? e.message : String(e) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
