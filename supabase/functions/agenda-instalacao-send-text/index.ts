// Envia uma mensagem de texto livre (operador humano) para o cliente da
// instalação a partir do modal da Agenda. Só funciona se houver janela de 24h
// aberta com o número (ou seja, o cliente respondeu nas últimas 24h — caso
// típico de "reagendamento solicitado").
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText, sanitizePhone } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const installation_id: string = body?.installation_id;
    const text: string = (body?.text ?? "").toString().trim();
    const operatorName: string | null = body?.operator_name ?? null;

    if (!installation_id || !text) {
      return new Response(
        JSON.stringify({ ok: false, error: "installation_id e text são obrigatórios" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    if (text.length > 1000) {
      return new Response(
        JSON.stringify({ ok: false, error: "text excede 1000 caracteres" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(
        JSON.stringify({ ok: false, error: "WhatsApp Cloud não configurado" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
      auth: { persistSession: false },
    });

    const { data: row, error: fetchErr } = await admin
      .from("installation_contacts")
      .select("id, phone, client_name")
      .eq("id", installation_id)
      .maybeSingle();

    if (fetchErr || !row) {
      return new Response(
        JSON.stringify({ ok: false, error: "instalação não encontrada" }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const phone = sanitizePhone(row.phone);
    if (!phone) {
      return new Response(
        JSON.stringify({ ok: false, error: "telefone inválido" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const sent = await sendText({ creds, phone, text });

    if (!sent.ok) {
      // Erro típico: fora da janela de 24h. Devolve mensagem amigável.
      const detail = JSON.stringify(sent.response).slice(0, 400);
      return new Response(
        JSON.stringify({
          ok: false,
          error:
            "Não foi possível enviar — provavelmente fora da janela de 24h do WhatsApp. " +
            "Aguarde uma resposta do cliente ou reenvie um template.",
          details: detail,
        }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Encontra ou cria conversa para registrar a mensagem no histórico
    const { data: existingConv } = await admin
      .from("whatsapp_conversations")
      .select("id")
      .eq("phone", phone)
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();

    let conversationId = existingConv?.id ?? null;
    if (!conversationId) {
      const { data: created } = await admin
        .from("whatsapp_conversations")
        .insert({ phone, status: "open", human_handoff: true })
        .select("id")
        .single();
      conversationId = created?.id ?? null;
    } else {
      await admin
        .from("whatsapp_conversations")
        .update({
          last_message_at: new Date().toISOString(),
          status: "open",
          human_handoff: true,
        })
        .eq("id", conversationId);
    }

    if (conversationId) {
      await admin.from("whatsapp_messages").insert({
        conversation_id: conversationId,
        role: "assistant",
        content: text,
        wa_message_id: sent.messageId ?? null,
        status: "sent",
        metadata: {
          source: "agenda-instalacao-modal",
          installation_id,
          operator_name: operatorName,
          human_operator: true,
        },
      });
    }

    return new Response(
      JSON.stringify({ ok: true, messageId: sent.messageId, conversation_id: conversationId }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("agenda-instalacao-send-text error:", e);
    return new Response(
      JSON.stringify({ ok: false, error: String((e as any)?.message ?? e) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
