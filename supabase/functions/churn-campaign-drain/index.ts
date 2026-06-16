// Drena a fila de disparos da campanha winback via WhatsApp Cloud API.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { isWithinBusinessHours } from "../_shared/business-hours.ts";
import { loadBlacklist } from "../_shared/blacklist.ts";
import {
  getCloudCredentials,
  sendTemplate,
  sanitizePhone,
  templatesFromSettings,
  
  formatDateBR,
  renderTemplatePreview,
} from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function isJunkPlanName(v?: string | null) {
  if (!v) return true;
  const t = v.trim().toLowerCase();
  if (!t) return true;
  if (/^(cancel|baixa|estorno|multa|taxa|juros|desconto|acordo|renegoc|inadimpl|suspens|bloque|reativ|adesao|ades[aã]o|instala[cç][aã]o|migra[cç][aã]o|anterior)/i.test(t)) return true;
  return t.length < 4;
}
function looksLikeInternetPlan(v?: string | null) {
  return !!v && /(fibra|internet|plano|mega|giga|mbps|\b\d+\s*(m|mb|mega|g)\b)/i.test(v);
}
function safePlanName(v?: string | null) {
  if (!v) return null;
  const t = v.trim();
  if (isJunkPlanName(t) || !looksLikeInternetPlan(t)) return null;
  return t;
}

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
    const limit: number = Math.min(Number((body as any)?.limit ?? 3), 100);
    const force: boolean = Boolean((body as any)?.force);

    if (!force && !isWithinBusinessHours(new Date())) {
      return new Response(JSON.stringify({
        ok: true, processed: 0, skipped: "outside_business_hours",
      }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const { data: settings } = await admin.from("whatsapp_settings").select("*").limit(1).maybeSingle();
    const tplCfg = templatesFromSettings(settings);

    const { data: due, error: dueErr } = await admin
      .from("churn_campaigns")
      .select("id, ixc_contract_id, ixc_client_id, client_name, phone, city, old_plan_name, cancellation_date, cancellation_reason, cancellation_category, conversation_id, detected_pain_points, scheduled_send_at, status")
      .is("sent_at", null)
      .not("scheduled_send_at", "is", null)
      .lte("scheduled_send_at", new Date().toISOString())
      .in("status", ["pending", "scheduled"])
      .order("scheduled_send_at", { ascending: true })
      .limit(limit);

    if (dueErr) {
      return new Response(JSON.stringify({ ok: false, error: dueErr.message }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const results: any[] = [];

    // Blacklist defensiva: pula clientes que não devem mais ser abordados.
    const blacklist = await loadBlacklist(admin);

    for (const row of (due ?? [])) {
      const phone = sanitizePhone(row.phone || "");
      if (!phone) {
        await admin.from("churn_campaigns").update({ status: "failed" }).eq("id", row.id);
        results.push({ id: row.id, ok: false, error: "phone vazio" });
        continue;
      }

      if (blacklist.has({ phone, clientId: row.ixc_client_id, contractId: row.ixc_contract_id })) {
        await admin.from("churn_campaigns")
          .update({ status: "cancelled", status_winback: "blacklist" })
          .eq("id", row.id);
        results.push({ id: row.id, ok: false, skipped: "blacklist" });
        continue;
      }

      // 1) Conversa
      let conversationId = row.conversation_id as string | null;
      if (!conversationId) {
        const { data: existing } = await admin
          .from("whatsapp_conversations")
          .select("id, queue_key")
          .eq("phone", phone)
          .order("last_message_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (existing?.id) {
          conversationId = existing.id;
          // Conversas de winback sempre visíveis na fila Comercial do K2Talks.
          if (existing.queue_key !== "comercial") {
            await admin.from("whatsapp_conversations")
              .update({ queue_key: "comercial" })
              .eq("id", conversationId);
          }
        } else {
          const { data: nc } = await admin
            .from("whatsapp_conversations")
            .insert({ phone, status: "open", queue_key: "comercial" })
            .select("id")
            .single();
          conversationId = nc?.id ?? null;
        }
        if (conversationId) await admin.from("churn_campaigns").update({ conversation_id: conversationId }).eq("id", row.id);
      }

      // 2) Pain points
      if (!row.detected_pain_points && row.ixc_client_id) {
        try {
          const ixcRes = await fetch(`${SUPABASE_URL}/functions/v1/ixc-query`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${SERVICE_ROLE}`, apikey: SERVICE_ROLE },
            body: JSON.stringify({ action: "get_tickets", client_id: row.ixc_client_id, limit: 100 }),
          });
          const ixcJson = await ixcRes.json().catch(() => ({}));
          if (ixcJson?.ok && Array.isArray(ixcJson.tickets)) {
            const techTickets = ixcJson.tickets.slice(0, 10).map((t: any) => ({
              id: t.id, data: t.data_abertura, status: t.status, assunto: t.assunto, setor: t.setor,
              titulo: t.titulo, mensagem: String(t.mensagem ?? "").slice(0, 300),
            }));
            await admin.from("churn_campaigns").update({
              detected_pain_points: {
                cancellation_reason_full: row.cancellation_reason ?? null,
                cancellation_category: row.cancellation_category ?? null,
                technical_tickets_12m: techTickets,
                technical_tickets_count: techTickets.length,
                generated_at: new Date().toISOString(),
              },
            }).eq("id", row.id);
          }
        } catch (e) { console.warn("ixc snapshot failed:", e); }
      }

      const planoOk = safePlanName(row.old_plan_name);
      const dataStr = formatDateBR(row.cancellation_date) || "alguns meses atrás";
      const planoStr = planoOk || "que tinha com a gente";
      const nomeStr = (row.client_name || "").trim().split(/\s+/)[0] || "tudo bem";
      const variables = [dataStr, planoStr];
      const namedVariables = { data: dataStr, planomb: planoStr };
      const headerNamedVariables = { nome: nomeStr };

      const sent = await sendTemplate({
        creds, phone, templateName: tplCfg.winback, language: tplCfg.language, variables, namedVariables, headerNamedVariables,
      });
      const message = renderTemplatePreview(tplCfg.winback, [nomeStr, dataStr, planoStr]);

      if (sent.ok && conversationId) {
        await admin.from("whatsapp_messages").insert({
          conversation_id: conversationId, role: "assistant", content: message,
          wa_message_id: sent.messageId ?? null,
          status: "sent",
          metadata: { source: "churn_campaign", contract_id: row.ixc_contract_id, template: tplCfg.winback, drained: true },
        });
        await admin.from("whatsapp_conversations")
          .update({ last_message_at: new Date().toISOString() })
          .eq("id", conversationId);
      }

      await admin.from("whatsapp_outreach").insert({
        phone, message, mode: "auto",
        status: sent.ok ? "success" : "failed",
        error: sent.ok ? null : sent.error,
        evolution_response: { provider: "whatsapp_cloud", template: tplCfg.winback, ...sent.response },
      });

      if (sent.ok) {
        const { data: cur } = await admin.from("churn_campaigns")
          .select("total_tentativas").eq("id", row.id).maybeSingle();
        const novasTentativas = ((cur as any)?.total_tentativas ?? 0) + 1;
        await admin.from("churn_campaigns").update({
          status: "sent",
          sent_at: new Date().toISOString(),
          status_winback: "acionado",
          total_tentativas: novasTentativas,
          ultimo_contato_em: new Date().toISOString(),
        }).eq("id", row.id);
      } else {
        await admin.from("churn_campaigns").update({ status: "failed" }).eq("id", row.id);
      }

      results.push({ id: row.id, ok: sent.ok, error: sent.ok ? null : sent.error });
    }

    const { count: pending } = await admin
      .from("churn_campaigns")
      .select("id", { count: "exact", head: true })
      .is("sent_at", null)
      .not("scheduled_send_at", "is", null);

    return new Response(JSON.stringify({
      ok: true, processed: results.length, pending: pending ?? 0, results,
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("churn-campaign-drain error:", msg);
    return new Response(JSON.stringify({ ok: false, error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
