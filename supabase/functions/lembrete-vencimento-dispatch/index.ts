// lembrete-vencimento-dispatch
// =====================================================================
// Dispara o template HSM de lembrete D-1 pelo 2º número da WABA
// (persona Sofia). Rate limit conservador: default 40 por chamada.
// Filtra blacklist, opt-out e duplicidade via dispatch_status='sent'.
// =====================================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  getLembreteCredentials,
  sendTemplate,
  renderTemplatePreview,
  firstName,
  formatDateBR,
} from "../_shared/whatsapp-cloud.ts";
import { loadBlacklist, normalizeBlacklistPhone } from "../_shared/blacklist.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const TEMPLATE_NAME = Deno.env.get("LEMBRETE_D1_TEMPLATE") || "lembrete_vencimento_d1";
const TEMPLATE_LANG = Deno.env.get("LEMBRETE_D1_TEMPLATE_LANG") || "pt_BR";

function brl(v: number | string | null | undefined): string {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(",", "."));
  if (!Number.isFinite(n)) return "0,00";
  return n.toFixed(2).replace(".", ",");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supa = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const creds = getLembreteCredentials();
  if (!creds) {
    return new Response(JSON.stringify({ error: "WHATSAPP_LEMBRETE_PHONE_ID nao configurado" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const body = await req.json().catch(() => ({}));
  const limit = Math.min(Math.max(Number(body?.limit ?? 40), 1), 200);
  const dryRun = !!body?.dry_run;

  const bl = await loadBlacklist(supa);

  const { data: alvos, error } = await supa
    .from("lembrete_vencimento_alvo")
    .select("id, ixc_contract_id, ixc_client_id, phone, client_name, valor, data_vencimento")
    .eq("dispatch_status", "pending")
    .not("phone", "is", null)
    .neq("phone", "")
    .order("data_vencimento", { ascending: true })
    .limit(limit * 3);

  if (error) {
    return new Response(JSON.stringify({ error: error.message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const results: any[] = [];
  let sent = 0;
  let skipped = 0;

  for (const alvo of (alvos ?? []) as any[]) {
    if (sent >= limit) break;
    const phoneE164 = normalizeBlacklistPhone(alvo.phone);
    if (bl.has({ phone: phoneE164, clientId: alvo.ixc_client_id, contractId: alvo.ixc_contract_id })) {
      await supa.from("lembrete_vencimento_alvo").update({
        dispatch_status: "skipped", dispatch_reason: "blacklist",
      }).eq("id", alvo.id);
      skipped++; results.push({ id: alvo.id, skipped: "blacklist" });
      continue;
    }

    const vars = [
      firstName(alvo.client_name) || "cliente",
      brl(alvo.valor),
      formatDateBR(alvo.data_vencimento),
    ];

    if (dryRun) {
      results.push({ id: alvo.id, phone: phoneE164, vars, dry_run: true });
      sent++;
      continue;
    }

    const send = await sendTemplate({
      creds, phone: phoneE164, templateName: TEMPLATE_NAME,
      language: TEMPLATE_LANG, variables: vars,
    });

    if (!send.ok) {
      await supa.from("lembrete_vencimento_alvo").update({
        dispatch_status: "failed", dispatch_reason: (send.error || "meta_error").slice(0, 250),
      }).eq("id", alvo.id);
      await supa.from("lembrete_vencimento_outreach").insert({
        alvo_id: alvo.id,
        ixc_contract_id: alvo.ixc_contract_id,
        ixc_client_id: alvo.ixc_client_id,
        phone: phoneE164,
        template_name: TEMPLATE_NAME,
        wa_status: "failed",
        wa_error: (send.error || "").slice(0, 500),
      });
      results.push({ id: alvo.id, ok: false, error: send.error });
      continue;
    }

    // Cria conversa dormant na fila lembrete_d1 para que replies apareçam
    let conversationId: string | null = null;
    const { data: existing } = await supa
      .from("whatsapp_conversations")
      .select("id")
      .eq("phone", phoneE164)
      .eq("queue_key", "lembrete_d1")
      .maybeSingle();

    if (existing?.id) {
      conversationId = (existing as any).id;
    } else {
      const { data: created } = await supa
        .from("whatsapp_conversations")
        .insert({
          phone: phoneE164,
          status: "closed",
          queue_key: "lembrete_d1",
          human_handoff: false,
          contact_name: alvo.client_name,
        })
        .select("id").maybeSingle();
      conversationId = (created as any)?.id ?? null;
    }

    if (conversationId) {
      await supa.from("whatsapp_messages").insert({
        conversation_id: conversationId,
        role: "assistant",
        content: renderTemplatePreview(TEMPLATE_NAME, vars) || `[template:${TEMPLATE_NAME}]`,
        metadata: { kind: "lembrete_d1_template", template: TEMPLATE_NAME, wa_message_id: send.messageId, alvo_id: alvo.id },
      });
    }

    await supa.from("lembrete_vencimento_alvo").update({
      dispatch_status: "sent",
      wa_message_id: send.messageId ?? null,
      conversation_id: conversationId,
      dispatched_at: new Date().toISOString(),
    }).eq("id", alvo.id);

    await supa.from("lembrete_vencimento_outreach").insert({
      alvo_id: alvo.id,
      ixc_contract_id: alvo.ixc_contract_id,
      ixc_client_id: alvo.ixc_client_id,
      phone: phoneE164,
      template_name: TEMPLATE_NAME,
      wa_message_id: send.messageId ?? null,
      wa_status: "sent",
      conversation_id: conversationId,
    });

    sent++;
    results.push({ id: alvo.id, ok: true, messageId: send.messageId });
  }

  return new Response(JSON.stringify({ ok: true, sent, skipped, results }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
});
