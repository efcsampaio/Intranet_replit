// k2cob-send-attachment: envia arquivo anexo (boleto PDF, imagem, etc.) do agente
// para o cliente via Meta WhatsApp Cloud API. O arquivo já foi enviado pelo
// frontend ao bucket privado `k2cob-attachments`; aqui geramos URL assinada
// (1h), enviamos via sendMedia e registramos a mensagem em k2cob_messages.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  getCloudCredentials,
  sendMedia,
} from "../_shared/whatsapp-cloud.ts";
import { notifyAdminsPush } from "../_shared/notify-admins-push.ts";

// KILL SWITCH K2Cob — Meta/Evolution instáveis (12/06/2026).
// Bloqueia envio manual de anexos até 17:00 UTC (14:00 BRT) para não consumir limite diário.
const K2COB_SEND_MUTED_UNTIL = Date.parse("2026-06-12T17:00:00Z");

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function detectKind(mime: string): "image" | "document" | "video" | "audio" | null {
  if (!mime) return null;
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  // Tudo o que não for imagem/vídeo/áudio (pdf, xlsx, docx, txt…) cai como documento.
  return "document";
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

    if (Date.now() < K2COB_SEND_MUTED_UNTIL) {
      console.warn("[k2cob-send-attachment] MUTED until", new Date(K2COB_SEND_MUTED_UNTIL).toISOString());
      return new Response(
        JSON.stringify({
          error: "k2cob_whatsapp_muted",
          message: "Envios K2Cob pausados temporariamente por instabilidade no WhatsApp.",
          muted_until: new Date(K2COB_SEND_MUTED_UNTIL).toISOString(),
        }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const body = await req.json().catch(() => ({}));
    const conversation_id = String(body?.conversation_id ?? "").trim();
    const storage_path = String(body?.storage_path ?? "").trim();
    const mime_type = String(body?.mime_type ?? "").trim();
    const file_name = String(body?.file_name ?? "anexo").trim();
    const caption = String(body?.caption ?? "").trim();

    if (!conversation_id || !storage_path || !mime_type) {
      return new Response(JSON.stringify({ error: "missing_params" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const kind = detectKind(mime_type);
    if (!kind) {
      return new Response(JSON.stringify({ error: "invalid_mime" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const { data: roles } = await admin
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id);
    const allowed = (roles ?? []).some((r: any) =>
      ["admin", "cobranca", "supervisor"].includes(String(r.role)),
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

    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(
        JSON.stringify({ error: "whatsapp_cloud_not_configured" }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // URL assinada longa — WhatsApp Cloud baixa o arquivo no envio e o operador
    // precisa conseguir reabrir o anexo posteriormente no histórico (1 ano).
    const { data: signed, error: signErr } = await admin.storage
      .from("k2cob-attachments")
      .createSignedUrl(storage_path, 60 * 60 * 24 * 365);
    if (signErr || !signed?.signedUrl) {
      return new Response(
        JSON.stringify({ error: "sign_failed", details: signErr?.message }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const r = await sendMedia({
      creds,
      phone: conv.phone,
      kind,
      mediaUrl: signed.signedUrl,
      caption: caption || undefined,
      fileName: kind === "document" ? file_name : undefined,
    });

    if (!r.ok) {
      if (r.response?.muted) {
        return new Response(
          JSON.stringify({ error: "k2cob_whatsapp_muted", details: r.response }),
          { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      await notifyAdminsPush({
        title: "K2Cob: falha ao enviar anexo",
        body: `Conversa ${conv.id.slice(0, 8)} — ${conv.phone}`,
        dedupeKey: `k2cob-attach-fail:${conv.id}`,
        url: "/k2cob",
      }).catch(() => {});
      const outsideWindow =
        r.response?.error?.code === 131047 ||
        r.response?.error?.code === 131051;
      return new Response(
        JSON.stringify({
          error: outsideWindow ? "outside_24h_window" : "whatsapp_send_failed",
          details: r.response,
        }),
        {
          status: 502,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const displayBody = caption
      ? `📎 ${file_name}\n${caption}`
      : `📎 ${file_name}`;

    const { data: inserted, error: insErr } = await admin
      .from("k2cob_messages")
      .insert({
        conversation_id: conv.id,
        direction: "outbound",
        body: displayBody,
        sent_by: user.id,
        wa_message_id: r.messageId ?? null,
        wa_status: "sent",
        media_url: signed.signedUrl,
        media_type: kind,
      })
      .select("*")
      .single();

    // Fallback caso a tabela não tenha as colunas de mídia ainda — registra
    // apenas o corpo de texto com o nome do anexo.
    let row = inserted;
    if (insErr) {
      const { data: ins2 } = await admin
        .from("k2cob_messages")
        .insert({
          conversation_id: conv.id,
          direction: "outbound",
          body: displayBody,
          sent_by: user.id,
          wa_message_id: r.messageId ?? null,
          wa_status: "sent",
        })
        .select("*")
        .single();
      row = ins2 as any;
    }

    await admin
      .from("k2cob_conversations")
      .update({
        last_message_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        assigned_to: conv.assigned_to ?? user.id,
        status:
          conv.status === "aguardando_pagamento"
            ? "aguardando_pagamento"
            : "em_atendimento",
      })
      .eq("id", conv.id);

    return new Response(JSON.stringify({ ok: true, message: row }), {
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
