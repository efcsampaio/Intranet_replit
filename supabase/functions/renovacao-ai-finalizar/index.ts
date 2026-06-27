// renovacao-ai-finalizar
// Atendente conclui a troca de plano no IXC e dispara este endpoint.
// A Cecília envia mensagem final ao cliente e a conversa é encerrada.
//
// POST body: { conversation_id?: string, phone?: string }
// Auth: usuário autenticado com role admin/supervisor/renovacao/comercial.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sanitizePhone, sendText } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function firstName(full?: string | null): string {
  if (!full) return "";
  const t = String(full).trim().split(/\s+/)[0] ?? "";
  return t ? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase() : "";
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

  const admin = createClient(SUPABASE_URL, SERVICE);
  const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", userData.user.id);
  const allowed = (roles ?? []).some((r: any) =>
    ["admin", "supervisor", "renovacao", "comercial", "cobranca"].includes(String(r.role))
  );
  if (!allowed) return json(403, { error: "forbidden" });

  const body = await req.json().catch(() => ({}));
  const conversationId = body?.conversation_id ? String(body.conversation_id) : null;
  const phoneRaw = body?.phone ? String(body.phone) : "";

  let conv: any = null;
  if (conversationId) {
    const { data } = await admin.from("whatsapp_conversations")
      .select("id, phone, queue_key, status").eq("id", conversationId).maybeSingle();
    conv = data;
  } else if (phoneRaw) {
    const phone = sanitizePhone(phoneRaw);
    const { data } = await admin.from("whatsapp_conversations")
      .select("id, phone, queue_key, status")
      .eq("phone", phone)
      .order("last_message_at", { ascending: false })
      .limit(1).maybeSingle();
    conv = data;
  }
  if (!conv?.id) return json(404, { error: "conversation_not_found" });

  // Nome do cliente
  let nome = "";
  const { data: contrato } = await admin
    .from("contratos_renovacao")
    .select("cliente_nome")
    .eq("cliente_telefone", conv.phone)
    .limit(1).maybeSingle();
  nome = firstName(contrato?.cliente_nome);

  const creds = getCloudCredentials();
  if (!creds) return json(500, { error: "whatsapp_credentials_missing" });

  const saudacao = nome ? `${nome}, ` : "";
  const text =
    `✅ ${saudacao}seu plano já foi atualizado e a nova velocidade está liberada agora mesmo! 🚀\n\n` +
    `Qualquer dúvida ou se precisar de algo, é só me chamar por aqui.\n\n` +
    `Obrigada pela confiança na K2! 💙\n— Cecília`;

  const sendRes = await sendText({ creds, phone: conv.phone, text });
  if (!sendRes.ok) return json(502, { error: "meta_send_failed", detail: sendRes.error });

  await admin.from("whatsapp_messages").insert({
    conversation_id: conv.id,
    role: "assistant",
    direction: "outbound",
    content: text,
    wa_message_id: sendRes.messageId ?? null,
    status: "sent",
    metadata: { kind: "renovacao_ai", persona: "cecilia", action: "finalizar_sucesso", triggered_by: userData.user.id },
  });

  await admin.from("whatsapp_conversations").update({
    status: "closed",
    outcome: "renovado_sucesso",
    closed_at: new Date().toISOString(),
    closed_by: userData.user.id,
    closing_note: "Plano alterado e cliente notificado pela Cecília.",
    last_message_at: new Date().toISOString(),
    human_handoff: false,
  }).eq("id", conv.id);

  return json(200, { ok: true, conversation_id: conv.id, wa_message_id: sendRes.messageId ?? null });
});
