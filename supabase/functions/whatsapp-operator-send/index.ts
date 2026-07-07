// Envia uma mensagem de operador humano via WhatsApp Cloud (Meta) e
// registra no histórico (whatsapp_messages) como role='operator'.
//
// Regra Meta respeitada via sendHandoffMessage-like:
//  - Dentro da janela de 24h → texto livre digitado pelo operador.
//  - Fora da janela → bloqueia e devolve erro claro (operador não envia template
//    cru; templates são enviados pelos fluxos de handoff já existentes).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  getCloudCredentials,
  isInside24hWindow,
  sanitizePhone,
  sendText,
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

  // Auth: precisa estar logado. Identifica operador.
  const authHeader = req.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return json(401, { error: "missing_auth" });
  }
  const userClient = createClient(SUPABASE_URL, ANON, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user) return json(401, { error: "invalid_token" });

  const operatorId = userData.user.id;
  const operatorEmail = userData.user.email || "";

  const admin = createClient(SUPABASE_URL, SERVICE);

  // Role/queue membership check: só operadores autorizados podem enviar do número oficial.
  const [{ data: roleRows }, { data: queueRows }] = await Promise.all([
    admin.from("user_roles").select("role").eq("user_id", operatorId),
    admin.from("k2talks_queue_agents").select("id").eq("user_id", operatorId).eq("active", true).limit(1),
  ]);
  const roleList = (roleRows ?? []).map((r: any) => String(r.role));
  const hasAllowedRole = roleList.some((r) => ["admin", "supervisor", "comercial", "cobranca", "financeiro", "atendimento"].includes(r));
  const inQueue = Array.isArray(queueRows) && queueRows.length > 0;
  if (!hasAllowedRole && !inQueue) {
    return json(403, { error: "forbidden_not_operator" });
  }

  // Carrega nome do perfil
  const { data: prof } = await admin
    .from("profiles")
    .select("name, email, role")
    .eq("user_id", operatorId)
    .maybeSingle();
  const operatorName = (prof?.name || operatorEmail.split("@")[0] || "operador").toString();
  const operatorLogin = operatorName
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, "_")
    .replace(/[^A-Z0-9_]/g, "");

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "invalid_json" });
  }
  const phoneRaw = String(body?.phone || "").trim();
  const text = String(body?.text || "").trim();
  const clientName = body?.client_name ? String(body.client_name) : null;
  if (!phoneRaw || !text) return json(400, { error: "phone_and_text_required" });
  if (text.length > 4000) return json(400, { error: "text_too_long" });

  // Comando especial: /plano-ok → encaminha p/ renovacao-ai-finalizar (Cecília fecha)
  if (/^\/plano-?ok\b/i.test(text)) {
    const phoneSan = sanitizePhone(phoneRaw);
    const resp = await fetch(`${SUPABASE_URL}/functions/v1/renovacao-ai-finalizar`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: authHeader,
        apikey: ANON,
      },
      body: JSON.stringify({ phone: phoneSan }),
    });
    const out = await resp.json().catch(() => ({}));
    if (!resp.ok) return json(resp.status, { error: "finalizar_failed", detail: out });
    return json(200, { ok: true, finalized: true, ...out });
  }

  const phone = sanitizePhone(phoneRaw);
  if (!phone) return json(400, { error: "invalid_phone" });


  const creds = getCloudCredentials();
  if (!creds) return json(500, { error: "whatsapp_credentials_missing" });

  // Janela de 24h
  const inside = await isInside24hWindow(admin, phone);
  if (!inside) {
    return json(409, {
      error: "outside_24h_window",
      message:
        "Fora da janela de 24h da Meta. Use o handoff oficial (template aprovado) para reabrir a conversa.",
    });
  }

  // Localiza/cria conversa
  let conversationId: string | null = null;
  const { data: convExisting } = await admin
    .from("whatsapp_conversations")
    .select("id")
    .eq("phone", phone)
    .order("last_message_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (convExisting?.id) {
    conversationId = convExisting.id;
  } else {
    const { data: newConv, error: convErr } = await admin
      .from("whatsapp_conversations")
      .insert({ phone, status: "open", human_handoff: true })
      .select("id")
      .single();
    if (convErr || !newConv) {
      return json(500, { error: "conversation_create_failed", detail: convErr?.message });
    }
    conversationId = newConv.id;
  }

  // Envia via Meta
  const sendRes = await sendText({ creds, phone, text });
  if (!sendRes.ok) {
    // registra falha mesmo assim (auditoria)
    await admin.from("whatsapp_messages").insert({
      conversation_id: conversationId,
      role: "operator",
      content: text,
      status: "failed",
      error_detail: sendRes.error,
      metadata: {
        operator_id: operatorId,
        operator_login: operatorLogin,
        operator_name: operatorName,
        operator_email: operatorEmail,
        client_name: clientName,
      },
    });
    return json(502, { error: "meta_send_failed", detail: sendRes.error });
  }

  // Registra mensagem do operador
  const { data: inserted, error: insErr } = await admin
    .from("whatsapp_messages")
    .insert({
      conversation_id: conversationId,
      role: "operator",
      content: text,
      wa_message_id: sendRes.messageId ?? null,
      status: "sent",
      metadata: {
        operator_id: operatorId,
        operator_login: operatorLogin,
        operator_name: operatorName,
        operator_email: operatorEmail,
        client_name: clientName,
      },
    })
    .select("*")
    .single();

  if (insErr) {
    return json(500, { error: "log_failed", detail: insErr.message });
  }

  // Marca conversa como handoff humano + atualiza last_message_at
  await admin
    .from("whatsapp_conversations")
    .update({ human_handoff: true, last_message_at: new Date().toISOString() })
    .eq("id", conversationId);

  return json(200, {
    ok: true,
    message: inserted,
    operator_login: operatorLogin,
    conversation_id: conversationId,
    wa_message_id: sendRes.messageId ?? null,
  });
});
