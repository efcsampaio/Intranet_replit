// renovacao-ai-devolver-mailing
// Ação manual do supervisor: cliente já foi transferido para a fila mas parou
// de interagir. Reenviamos o template HSM de 2ª chamada e encerramos a conversa
// com outcome "devolvido_mailing" para voltar ao final do mailing.
//
// POST body: { conversation_id: string }
// Auth: usuário com role admin/supervisor/renovacao/comercial.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendTemplate, sanitizePhone } from "../_shared/whatsapp-cloud.ts";
import { checkOutbound, logOutbound } from "../_shared/outbound-guard.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const TEMPLATE_NAME = "renovacao_segunda_chamada_v1";
const TEMPLATE_LANG = "pt_BR";
const QUEUE_KEY = "renov_ia";

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function primeiroNome(nome: string | null | undefined): string {
  if (!nome) return "tudo bem";
  const p = nome.trim().split(/\s+/)[0] || "";
  if (!p) return "tudo bem";
  return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
}

function renderTemplateBody(firstName: string): string {
  return (
    `Oi, ${firstName}! 💙\n\n` +
    `Aqui é a Cecília da K2 Network. Passei pra retomar nosso papo sobre o presente de upgrade que separei pra você 🎁\n\n` +
    `Continua tudo certo: +100 Mega na sua conexão *sem nenhum custo adicional*, só precisamos concluir a renovação do contrato.\n\n` +
    `Posso te ajudar a finalizar agora?`
  );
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
    ["admin", "supervisor", "renovacao", "comercial"].includes(String(r.role))
  );
  if (!allowed) return json(403, { error: "forbidden" });

  const body = await req.json().catch(() => ({}));
  const conversationId = body?.conversation_id ? String(body.conversation_id) : null;
  if (!conversationId) return json(400, { error: "missing_conversation_id" });

  const { data: conv } = await admin.from("whatsapp_conversations")
    .select("id, phone, queue_key, status")
    .eq("id", conversationId).maybeSingle();
  if (!conv?.id) return json(404, { error: "conversation_not_found" });

  const phone = sanitizePhone(conv.phone || "");
  if (!phone) return json(400, { error: "invalid_phone" });

  // último outreach dessa renovação, para amarrar ao mesmo contrato/cliente IXC
  const { data: lastOutreach } = await admin
    .from("renovacao_outreach")
    .select("renovacao_id, ixc_cliente_id, ixc_contrato_id, contratos_renovacao(cliente_nome, status_negociacao)")
    .eq("phone", phone)
    .order("sent_at", { ascending: false })
    .limit(1).maybeSingle();

  const contrato: any = (lastOutreach as any)?.contratos_renovacao ?? null;
  if (contrato?.status_negociacao === "renovado") {
    return json(409, { error: "already_renewed" });
  }

  const creds = getCloudCredentials();
  if (!creds) return json(500, { error: "whatsapp_credentials_missing" });

  const guard = await checkOutbound(admin, {
    phone,
    clientId: lastOutreach?.ixc_cliente_id ?? null,
    contractId: lastOutreach?.ixc_contrato_id ?? null,
    queueKey: QUEUE_KEY,
  });
  if (!guard.allowed) return json(409, { error: "blocked", reason: guard.reason });

  const firstName = primeiroNome(contrato?.cliente_nome);
  const templateBody = renderTemplateBody(firstName);

  const r = await sendTemplate({
    creds,
    phone,
    templateName: TEMPLATE_NAME,
    language: TEMPLATE_LANG,
    variables: [firstName],
  });

  await admin.from("renovacao_outreach").insert({
    renovacao_id: lastOutreach?.renovacao_id ?? null,
    ixc_contrato_id: lastOutreach?.ixc_contrato_id ?? null,
    ixc_cliente_id: lastOutreach?.ixc_cliente_id ?? null,
    phone,
    persona: "Cecilia",
    template_name: TEMPLATE_NAME,
    status: r.ok ? "sent" : "failed",
    failure_category: r.ok ? null : "meta_error",
    failure_reason: r.ok ? null : (r.error ?? "send_failed").slice(0, 500),
    meta_message_id: r.messageId ?? null,
    metadata: {
      kind: "devolver_mailing",
      triggered_by: userData.user.id,
      from_conversation_id: conv.id,
      queue_key: QUEUE_KEY,
    },
  });

  if (!r.ok) return json(502, { error: "meta_send_failed", detail: r.error });

  await logOutbound(admin, { phone, queueKey: QUEUE_KEY, functionName: "renovacao-ai-devolver-mailing" });

  const nowIso = new Date().toISOString();

  // Loga a mensagem renderizada na conversa e encerra com outcome específico.
  await admin.from("whatsapp_messages").insert({
    conversation_id: conv.id,
    role: "assistant",
    content: templateBody,
    status: "sent",
    wa_message_id: r.messageId ?? null,
    metadata: {
      source: "renovacao-ai-devolver-mailing",
      template: TEMPLATE_NAME,
      persona: "cecilia",
    },
  });

  await admin.from("whatsapp_conversations").update({
    queue_key: QUEUE_KEY,
    status: "closed",
    outcome: "devolvido_mailing",
    closed_at: nowIso,
    closed_by: userData.user.id,
    closing_note: "Sem interação após handoff — devolvido ao mailing com 2ª chamada.",
    assigned_to: null,
    assigned_at: null,
    human_handoff: false,
    last_message_at: nowIso,
  }).eq("id", conv.id);

  return json(200, { ok: true, conversation_id: conv.id, wa_message_id: r.messageId ?? null });
});
