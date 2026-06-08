// notify-master: notificações ao(s) master(s) via WhatsApp Cloud API.
// Como notificações internas geralmente caem fora da janela de 24h, tentamos
// `sendText` primeiro (rápido) e, se falhar com fora-de-janela, registramos
// como skipped — futuro: usar template `notificacao_handoff_master` quando aprovado na Meta.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { sendHandoffText, evolutionConfigured } from "../_shared/handoff-sender.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type Kind =
  | "client_response"
  | "outreach_summary"
  | "ai_help"
  | "k2cob_client_response"
  | "k2cob_ai_help"
  | "k2cob_pix_paid"
  | "k2cob_daily_summary"
  | "financeiro_daily_sales";

interface Payload {
  kind: Kind;
  message: string;
  conversation_id?: string;
  phone?: string;
  client_name?: string;
  meta?: Record<string, unknown>;
}

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const body = (await req.json()) as Payload;
    if (!body?.kind || !body?.message) {
      return new Response(JSON.stringify({ error: "kind and message required" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!evolutionConfigured()) {
      return new Response(JSON.stringify({ ok: false, error: "Evolution API not configured" }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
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
      k2cob_client_response: "notify_k2cob_client_response",
      k2cob_ai_help: "notify_k2cob_ai_help",
      k2cob_pix_paid: "notify_k2cob_pix_paid",
      k2cob_daily_summary: "notify_k2cob_daily_summary",
      financeiro_daily_sales: "notify_financeiro_daily_sales",
    };

    let sent = 0;
    for (const c of contacts) {
      if (!c[flagByKind[body.kind]]) continue;
      const result = await sendHandoffText({ phone: c.phone, text: body.message });
      await supabase.from("crm_master_notifications").insert({
        kind: body.kind,
        conversation_id: body.conversation_id ?? null,
        phone: body.phone ?? null,
        client_name: body.client_name ?? null,
        payload: { message: body.message, meta: body.meta ?? {} },
        sent_ok: result.ok,
        error: result.ok ? null : (result.error ?? null),
      });
      if (result.ok) sent++;
    }

    return new Response(JSON.stringify({ ok: true, sent, total_active: contacts.length }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
