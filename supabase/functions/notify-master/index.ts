// notify-master: notificações ao(s) master(s) via WhatsApp Cloud API.
// TEMPORÁRIO (Evolution instável): handoffs internos para masters saem direto
// pela Meta Cloud, dentro da janela de 24h aberta pelo admin.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, type SendResult, sendText } from "../_shared/whatsapp-cloud.ts";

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

const META_TEXT_LIMIT = 3800;

// MUTE temporário — Meta Cloud reportada como instável às 13:50 UTC de 12/06/2026.
// Após este horário os envios voltam a operar normalmente sem novo deploy.
const META_MUTED_UNTIL = Date.parse("2026-06-12T17:00:00Z");

function splitForMeta(text: string): string[] {
  if (text.length <= META_TEXT_LIMIT) return [text];
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > META_TEXT_LIMIT) {
    const slice = rest.slice(0, META_TEXT_LIMIT);
    const cut = Math.max(slice.lastIndexOf("\n\n"), slice.lastIndexOf("\n"), slice.lastIndexOf(". "));
    const end = cut > 1200 ? cut + (slice[cut] === "." ? 1 : 0) : META_TEXT_LIMIT;
    chunks.push(rest.slice(0, end).trim());
    rest = rest.slice(end).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

async function sendMasterMetaText(phone: string, message: string): Promise<SendResult> {
  const creds = getCloudCredentials();
  if (!creds) return { ok: false, status: 0, response: {}, error: "Meta Cloud não configurada" };

  let last: SendResult = { ok: true, status: 200, response: {} };
  const parts = splitForMeta(message);
  for (let i = 0; i < parts.length; i++) {
    const prefix = parts.length > 1 ? `Parte ${i + 1}/${parts.length}\n\n` : "";
    last = await sendText({ creds, phone, text: `${prefix}${parts[i]}` });
    if (!last.ok) return last;
  }
  return last;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const body = (await req.json()) as Payload;
    if (!body?.kind || !body?.message) {
      return new Response(JSON.stringify({ error: "kind and message required" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (Date.now() < META_MUTED_UNTIL) {
      console.warn("[notify-master] MUTED until", new Date(META_MUTED_UNTIL).toISOString(), "kind=", body.kind);
      return new Response(JSON.stringify({
        ok: true, sent: 0, muted_until: new Date(META_MUTED_UNTIL).toISOString(),
        reason: "meta_cloud_muted_temporariamente",
      }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ ok: false, error: "Meta Cloud not configured" }), {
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
      const result = await sendMasterMetaText(c.phone, body.message);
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
