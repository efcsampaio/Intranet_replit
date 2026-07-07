// Reaciona campanhas de winback existentes (Fase 3) — via WhatsApp Cloud API.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  getCloudCredentials,
  sendTemplate,
  sanitizePhone,
  templatesFromSettings,
  
  formatDateBR,
  renderTemplatePreview,
} from "../_shared/whatsapp-cloud.ts";
import { loadBlacklist } from "../_shared/blacklist.ts";
import { botDispatchGuard } from "../_shared/business-hours.ts";
import { requireRole } from "../_shared/require-role.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const auth = await requireRole(req, ["admin", "supervisor", "comercial"]);
    if (!auth.ok) return auth.response;

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ error: "WhatsApp Cloud not configured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

    const body = await req.json().catch(() => ({}));
    const campaignIds: string[] = Array.isArray(body.campaign_ids) ? body.campaign_ids : [];

    const _botGuard = botDispatchGuard(body, corsHeaders);
    if (_botGuard) return _botGuard;


    if (campaignIds.length === 0) {
      return new Response(JSON.stringify({ error: "campaign_ids vazio" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (campaignIds.length > 50) {
      return new Response(JSON.stringify({ error: "máximo 50 por chamada" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: settings } = await admin.from("whatsapp_settings").select("*").limit(1).maybeSingle();
    const tplCfg = templatesFromSettings(settings);

    const { data: campaigns, error: loadErr } = await admin
      .from("churn_campaigns")
      .select("id,client_name,phone,conversation_id,total_tentativas,status_winback,cancellation_date,old_plan_name")
      .in("id", campaignIds);

    if (loadErr || !campaigns) {
      return new Response(JSON.stringify({ error: loadErr?.message || "load failed" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const results: any[] = [];
    let success = 0, failed = 0;

    const blacklist = await loadBlacklist(admin);

    for (const c of campaigns) {
      const phone = sanitizePhone(c.phone || "");
      if (!phone) {
        results.push({ id: c.id, ok: false, error: "phone vazio" });
        failed++;
        continue;
      }

      if (blacklist.has({ phone, clientId: (c as any).ixc_client_id, contractId: (c as any).ixc_contract_id })) {
        await admin.from("churn_campaigns")
          .update({ status_winback: "blacklist" })
          .eq("id", c.id);
        results.push({ id: c.id, ok: false, skipped: "blacklist" });
        continue;
      }

      const dataStr = formatDateBR(c.cancellation_date) || "alguns meses atrás";
      const planoStr = c.old_plan_name || "que tinha com a gente";
      const nomeStr = (c.client_name || "").trim().split(/\s+/)[0] || "tudo bem";

      // Decide template:
      // - Cliente "não interagiu" (já foi acionado ao menos 1 vez e status ainda 'acionado')
      //   => 2º disparo com mensagem da Campanha Copa do Mundo.
      // - Caso contrário => template winback padrão.
      const isSecondShot =
        (c.total_tentativas ?? 0) >= 1 && c.status_winback === "acionado";

      const templateName = isSecondShot ? tplCfg.winback_second : tplCfg.winback;

      let variables: string[];
      let namedVariables: Record<string, string>;
      let headerNamedVariables: Record<string, string>;
      let messagePreviewVars: string[];

      if (isSecondShot) {
        // disparo_2_nao_interagiu: body {{nome}}, sem header
        variables = [nomeStr];
        namedVariables = { nome: nomeStr };
        headerNamedVariables = {};
        messagePreviewVars = [nomeStr];
      } else {
        variables = [dataStr, planoStr];
        namedVariables = { data: dataStr, planomb: planoStr };
        headerNamedVariables = { nome: nomeStr };
        messagePreviewVars = [nomeStr, dataStr, planoStr];
      }

      const sent = await sendTemplate({
        creds, phone, templateName,
        language: tplCfg.language,
        variables, namedVariables, headerNamedVariables,
      });
      const message = renderTemplatePreview(templateName, messagePreviewVars);

      if (sent.ok) {
        if (c.conversation_id) {
          await admin.from("whatsapp_messages").insert({
            conversation_id: c.conversation_id,
            role: "assistant",
            content: message,
            wa_message_id: sent.messageId ?? null,
            status: "sent",
            metadata: {
              source: "winback_reactivate",
              campaign_id: c.id,
              template: templateName,
              second_shot: isSecondShot,
              campaign: isSecondShot ? "copa_mundo_2026" : null,
            },
          });
          await admin.from("whatsapp_conversations")
            .update({ last_message_at: new Date().toISOString() })
            .eq("id", c.conversation_id);
        }

        const nowIso = new Date().toISOString();
        await admin.from("churn_campaigns").update({
          total_tentativas: (c.total_tentativas ?? 0) + 1,
          ultimo_contato_em: nowIso,
          status_winback: "acionado",
          sent_at: nowIso,
        }).eq("id", c.id);

        success++;
      } else {
        failed++;
      }

      await admin.from("whatsapp_outreach").insert({
        phone, message, mode: "auto",
        status: sent.ok ? "success" : "failed",
        error: sent.ok ? null : sent.error,
        evolution_response: { provider: "whatsapp_cloud", template: templateName, second_shot: isSecondShot, ...sent.response },
      }).then(() => {}, () => {});

      results.push({ id: c.id, ok: sent.ok, error: sent.ok ? null : sent.error, second_shot: isSecondShot });
    }

    return new Response(JSON.stringify({ ok: true, success, failed, results }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
