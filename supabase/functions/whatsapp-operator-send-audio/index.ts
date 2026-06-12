// Envia áudio gravado pelo operador via WhatsApp Cloud (Meta) e registra
// em whatsapp_messages como role='operator' com metadata.media_type='audio'.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  getCloudCredentials,
  isInside24hWindow,
  sanitizePhone,
  sendMedia,
} from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
  const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  const authHeader = req.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) return json(401, { error: "missing_auth" });
  const userClient = createClient(SUPABASE_URL, ANON, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user) return json(401, { error: "invalid_token" });
  const operatorId = userData.user.id;
  const operatorEmail = userData.user.email || "";

  const admin = createClient(SUPABASE_URL, SERVICE);
  const { data: prof } = await admin
    .from("profiles").select("name").eq("user_id", operatorId).maybeSingle();
  const operatorName = (prof?.name || operatorEmail.split("@")[0] || "operador").toString();
  const operatorLogin = operatorName.toUpperCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "_").replace(/[^A-Z0-9_]/g, "");

  let body: any;
  try { body = await req.json(); } catch { return json(400, { error: "invalid_json" }); }
  const phoneRaw = String(body?.phone || "").trim();
  const storage_path = String(body?.storage_path || "").trim();
  const clientName = body?.client_name ? String(body.client_name) : null;
  const mime = String(body?.mime_type || "audio/ogg").trim();
  const fileName = body?.file_name ? String(body.file_name) : null;
  const caption = body?.caption ? String(body.caption) : null;
  if (!phoneRaw || !storage_path) return json(400, { error: "phone_and_storage_path_required" });

  const phone = sanitizePhone(phoneRaw);
  if (!phone) return json(400, { error: "invalid_phone" });

  // Detecta o tipo do anexo pelo mime — antes a função enviava SEMPRE como áudio
  // e a Meta rejeitava imagens/documentos com "Unsupported Audio mime type".
  const detectKind = (m: string): "image" | "audio" | "video" | "document" => {
    const t = (m || "").toLowerCase();
    if (t.startsWith("image/")) return "image";
    if (t.startsWith("video/")) return "video";
    if (t.startsWith("audio/")) return "audio";
    return "document";
  };
  const kind = detectKind(mime);

  const creds = getCloudCredentials();
  if (!creds) return json(500, { error: "whatsapp_credentials_missing" });

  const inside = await isInside24hWindow(admin, phone);
  if (!inside) {
    return json(409, {
      error: "outside_24h_window",
      message: "Fora da janela de 24h da Meta. Use o handoff oficial para reabrir a conversa.",
    });
  }

  // Conversa
  let conversationId: string | null = null;
  const { data: convExisting } = await admin
    .from("whatsapp_conversations").select("id").eq("phone", phone)
    .order("last_message_at", { ascending: false }).limit(1).maybeSingle();
  if (convExisting?.id) {
    conversationId = convExisting.id;
  } else {
    const { data: newConv, error: convErr } = await admin
      .from("whatsapp_conversations")
      .insert({ phone, status: "open", human_handoff: true })
      .select("id").single();
    if (convErr || !newConv) return json(500, { error: "conversation_create_failed", detail: convErr?.message });
    conversationId = newConv.id;
  }

  // URL assinada
  const { data: signed, error: signErr } = await admin.storage
    .from("whatsapp-attachments")
    .createSignedUrl(storage_path, 60 * 60 * 24 * 365);
  if (signErr || !signed?.signedUrl) {
    return json(500, { error: "sign_failed", detail: signErr?.message });
  }

  const sendRes = await sendMedia({
    creds, phone, kind, mediaUrl: signed.signedUrl,
    caption: caption || undefined,
    fileName: kind === "document" ? (fileName || "arquivo") : undefined,
  });

  const displayContent = kind === "audio"
    ? "[áudio]"
    : kind === "image"
    ? (caption ? `📷 ${caption}` : "[imagem]")
    : kind === "video"
    ? (caption ? `🎬 ${caption}` : "[vídeo]")
    : `📎 ${fileName || "arquivo"}${caption ? `\n${caption}` : ""}`;

  if (!sendRes.ok) {
    await admin.from("whatsapp_messages").insert({
      conversation_id: conversationId,
      role: "operator",
      content: displayContent,
      status: "failed",
      error_detail: sendRes.error,
      metadata: {
        operator_id: operatorId, operator_login: operatorLogin,
        operator_name: operatorName, operator_email: operatorEmail,
        client_name: clientName, media_type: kind, media_url: signed.signedUrl,
        mime_type: mime, file_name: fileName,
      },
    });
    return json(502, { error: "meta_send_failed", detail: sendRes.error });
  }

  const { data: inserted, error: insErr } = await admin
    .from("whatsapp_messages").insert({
      conversation_id: conversationId,
      role: "operator",
      content: displayContent,
      wa_message_id: sendRes.messageId ?? null,
      status: "sent",
      metadata: {
        operator_id: operatorId, operator_login: operatorLogin,
        operator_name: operatorName, operator_email: operatorEmail,
        client_name: clientName,
        media_type: kind, media_url: signed.signedUrl, mime_type: mime,
        file_name: fileName, caption,
      },
    }).select("*").single();
  if (insErr) return json(500, { error: "log_failed", detail: insErr.message });

  await admin.from("whatsapp_conversations")
    .update({ human_handoff: true, last_message_at: new Date().toISOString() })
    .eq("id", conversationId);

  return json(200, {
    ok: true, message: inserted,
    conversation_id: conversationId,
    wa_message_id: sendRes.messageId ?? null,
  });
});
