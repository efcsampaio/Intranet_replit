// retencao-final-dispatch: drena alvos com status=ready, envia template
// de abertura Cloud API (persona Elis) e abre uma conversa WhatsApp.
// Pode ser chamada por cron, por usuário (admin/cobranca) ou pela import.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { loadBlacklist } from "../_shared/blacklist.ts";
import { isWithinBusinessHours } from "../_shared/business-hours.ts";
import {
  getCloudCredentials,
  sendTemplate,
  sanitizePhone,
  renderTemplatePreview,
  firstName,
} from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DEFAULT_TEMPLATE_NAME = Deno.env.get("RETENCAO_FINAL_TEMPLATE") || "retencao_final_ultima_chamada";
const TEMPLATE_LANG = "pt_BR";
const ALLOWED_TEMPLATES = new Set([
  "retencao_final_ultima_chamada",
  "retencaofinalespecial1",
  "retencaofinalespecial3",
  "retencaofinalespecial22",
]);
// Templates aprovados na Meta SEM variáveis no body (texto fixo, 0 params no corpo).
// Enviar {{1}} no body para esses templates retorna #132000.
const ZERO_PARAM_TEMPLATES = new Set<string>([]);
// Templates cujo {{1}} fica no HEADER (não no body). Precisamos enviar
// o nome como parâmetro de header, e o body sem variáveis.
const HEADER_PARAM_TEMPLATES = new Set<string>([
  "retencaofinalespecial3",
  "retencaofinalespecial22",
]);

const MOTIVO_FRIENDLY: Record<string, string> = {
  inadimplencia: "questões financeiras",
  mudanca_endereco: "uma possível mudança",
  insatisfacao: "uma experiência abaixo do esperado",
  outros: "motivos pessoais",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ ok: false, error: "WhatsApp Cloud not configured" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const body = await req.json().catch(() => ({}));
    const limit = Math.min(Number((body as any)?.limit ?? 10), 500);
    const force = Boolean((body as any)?.force);
    const requestedTemplate = String((body as any)?.template || "").trim();
    const TEMPLATE_NAME = requestedTemplate && ALLOWED_TEMPLATES.has(requestedTemplate)
      ? requestedTemplate
      : DEFAULT_TEMPLATE_NAME;
    const rawIds = Array.isArray((body as any)?.ids) ? (body as any).ids : [];
    const selectedIds: string[] = rawIds.filter((x: unknown) => typeof x === "string" && x.length > 0);

    if (!force && !isWithinBusinessHours(new Date())) {
      return new Response(JSON.stringify({ ok: true, processed: 0, skipped: "outside_business_hours" }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let dueQuery = admin
      .from("retencao_final_alvo")
      .select("id, client_name, phone, motivo_categoria, ixc_client_id, ixc_contract_id")
      .eq("status", "ready");

    if (selectedIds.length > 0) {
      dueQuery = dueQuery.in("id", selectedIds).limit(Math.min(selectedIds.length, 500));
    } else {
      dueQuery = dueQuery
        .or(`scheduled_send_at.is.null,scheduled_send_at.lte.${new Date().toISOString()}`)
        .order("created_at", { ascending: true })
        .limit(limit);
    }

    const { data: due, error } = await dueQuery;

    if (error) {
      return new Response(JSON.stringify({ ok: false, error: error.message }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const blacklist = await loadBlacklist(admin);
    const results: any[] = [];

    for (const row of due ?? []) {
      const phone = sanitizePhone(row.phone || "");
      if (!phone) {
        await admin.from("retencao_final_alvo")
          .update({ status: "failed", enrichment_error: "phone_vazio" })
          .eq("id", row.id);
        results.push({ id: row.id, ok: false, error: "phone_vazio" });
        continue;
      }

      if (blacklist.has({ phone, clientId: row.ixc_client_id, contractId: row.ixc_contract_id })) {
        await admin.from("retencao_final_alvo")
          .update({ status: "blacklist" })
          .eq("id", row.id);
        results.push({ id: row.id, ok: false, skipped: "blacklist" });
        continue;
      }

      // Conversa
      let conversationId: string | null = null;
      const { data: existing } = await admin
        .from("whatsapp_conversations")
        .select("id")
        .eq("phone", phone)
        .order("last_message_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (existing?.id) {
        conversationId = existing.id;
      } else {
        const { data: nc } = await admin
          .from("whatsapp_conversations")
          .insert({ phone, status: "open" })
          .select("id")
          .single();
        conversationId = nc?.id ?? null;
      }

      const nomeStr = firstName(row.client_name) || "tudo bem";
      const isZeroParam = ZERO_PARAM_TEMPLATES.has(TEMPLATE_NAME);
      const isHeaderParam = HEADER_PARAM_TEMPLATES.has(TEMPLATE_NAME);
      const tplVariables = (isZeroParam || isHeaderParam) ? [] : [nomeStr];
      const headerNamedVariables = isHeaderParam ? { "1": nomeStr } : undefined;

      const sent = await sendTemplate({
        creds,
        phone,
        templateName: TEMPLATE_NAME,
        language: TEMPLATE_LANG,
        variables: tplVariables,
        headerNamedVariables,
      });
      const previewVars = isHeaderParam ? [nomeStr] : tplVariables;
      const preview = renderTemplatePreview(TEMPLATE_NAME, previewVars) ||
        (isZeroParam
          ? `[${TEMPLATE_NAME}] Mensagem de retenção final enviada via template homologado.`
          : `Oi ${nomeStr}, aqui é a Cecília da K2 Network. Vi que você solicitou o cancelamento e, antes de tudo seguir, queria uma última conversa com você. Você é um cliente importante pra gente. 🙏\n\nTenho autorização da diretoria pra chegar no melhor acordo possível — desconto, upgrade de plano, parcelamento de débito, o que for preciso pra você ficar. Tudo está na mesa.\n\nPode me dar 2 minutos?`);



      if (sent.ok && conversationId) {
        await admin.from("whatsapp_messages").insert({
          conversation_id: conversationId,
          role: "assistant",
          content: preview,
          wa_message_id: sent.messageId ?? null,
          status: "sent",
          metadata: { source: "retencao_final", template: TEMPLATE_NAME, alvo_id: row.id },
        });
        await admin.from("whatsapp_conversations")
          .update({ last_message_at: new Date().toISOString() })
          .eq("id", conversationId);
      }

      await admin.from("whatsapp_outreach").insert({
        phone, message: preview, mode: "auto",
        status: sent.ok ? "success" : "failed",
        error: sent.ok ? null : sent.error,
        evolution_response: { provider: "whatsapp_cloud", template: TEMPLATE_NAME, source: "retencao_final", ...sent.response },
      });

      if (sent.ok) {
        await admin.from("retencao_final_alvo").update({
          status: "sent",
          sent_at: new Date().toISOString(),
          conversation_id: conversationId,
          total_tentativas: 1,
          last_message_at: new Date().toISOString(),
        }).eq("id", row.id);
      } else {
        await admin.from("retencao_final_alvo").update({
          status: "failed",
          enrichment_error: sent.error?.slice(0, 500) ?? "send_failed",
        }).eq("id", row.id);
      }

      results.push({ id: row.id, ok: sent.ok, error: sent.ok ? null : sent.error });
    }

    const { count: pending } = await admin
      .from("retencao_final_alvo")
      .select("id", { count: "exact", head: true })
      .eq("status", "ready");

    return new Response(JSON.stringify({
      ok: true, processed: results.length, pending: pending ?? 0, results,
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("retencao-final-dispatch error:", msg);
    return new Response(JSON.stringify({ ok: false, error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
