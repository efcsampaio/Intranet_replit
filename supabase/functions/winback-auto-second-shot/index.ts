// Cron-friendly: dispara 2º shot (Copa do Mundo) automaticamente p/ quem foi
// acionado há >=24h e não respondeu, e classifica como "sem_interesse" quem não
// respondeu ao 2º disparo após >=24h. Roda só em horário comercial (a menos de force).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { isWithinBusinessHours } from "../_shared/business-hours.ts";
import { loadBlacklist } from "../_shared/blacklist.ts";
import {
  getCloudCredentials,
  sendTemplate,
  sanitizePhone,
  templatesFromSettings,
  renderTemplatePreview,
} from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const HOURS_24 = 24 * 60 * 60 * 1000;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const body = await req.json().catch(() => ({}));
    const force: boolean = Boolean((body as any)?.force);
    const limit: number = Math.min(Number((body as any)?.limit ?? 30), 100);

    if (!force && !isWithinBusinessHours(new Date())) {
      return new Response(JSON.stringify({ ok: true, skipped: "outside_business_hours" }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ ok: false, error: "WhatsApp Cloud not configured" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
    const { data: settings } = await admin.from("whatsapp_settings").select("*").limit(1).maybeSingle();
    const tplCfg = templatesFromSettings(settings);

    const cutoffIso = new Date(Date.now() - HOURS_24).toISOString();

    const blacklist = await loadBlacklist(admin);

    // === A) DISPARA 2º SHOT (total_tentativas=1, sem resposta, >=24h, lifecycle ativa) ===
    const { data: dueSecond, error: dueErr } = await admin
      .from("churn_campaigns")
      .select("id,client_name,phone,conversation_id,total_tentativas,status_winback,campaign_lifecycle,ultimo_contato_em,responded_at")
      .eq("status_winback", "acionado")
      .eq("total_tentativas", 1)
      .is("responded_at", null)
      .lte("ultimo_contato_em", cutoffIso)
      .or("campaign_lifecycle.eq.ativa,campaign_lifecycle.is.null")
      .limit(limit);

    if (dueErr) {
      return new Response(JSON.stringify({ ok: false, error: dueErr.message }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let secondSent = 0, secondFailed = 0;
    const secondResults: any[] = [];

    for (const c of (dueSecond ?? [])) {
      const phone = sanitizePhone(c.phone || "");
      if (!phone) { secondFailed++; continue; }
      if (blacklist.has({ phone })) {
        await admin.from("churn_campaigns").update({ status_winback: "blacklist" }).eq("id", c.id);
        continue;
      }
      const nomeStr = (c.client_name || "").trim().split(/\s+/)[0] || "tudo bem";

      const sent = await sendTemplate({
        creds, phone, templateName: tplCfg.winback_second,
        language: tplCfg.language,
        variables: [nomeStr],
        namedVariables: { nome: nomeStr },
        headerNamedVariables: {},
      });
      const message = renderTemplatePreview(tplCfg.winback_second, [nomeStr]);

      if (sent.ok) {
        secondSent++;
        if (c.conversation_id) {
          await admin.from("whatsapp_messages").insert({
            conversation_id: c.conversation_id,
            role: "assistant",
            content: message,
            wa_message_id: sent.messageId ?? null,
            status: "sent",
            metadata: {
              source: "winback_auto_second_shot",
              campaign_id: c.id,
              template: tplCfg.winback_second,
              second_shot: true,
              campaign: "copa_mundo_2026",
              auto: true,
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
      } else {
        secondFailed++;
      }

      await admin.from("whatsapp_outreach").insert({
        phone, message, mode: "auto",
        status: sent.ok ? "success" : "failed",
        error: sent.ok ? null : sent.error,
        evolution_response: { provider: "whatsapp_cloud", template: tplCfg.winback_second, second_shot: true, auto: true, ...sent.response },
      }).then(() => {}, () => {});

      secondResults.push({ id: c.id, ok: sent.ok, error: sent.ok ? null : sent.error });
    }

    // === B) MARCA SEM INTERESSE quem já recebeu 2º disparo e não respondeu em 24h ===
    const { data: stale, error: staleErr } = await admin
      .from("churn_campaigns")
      .select("id")
      .eq("status_winback", "acionado")
      .gte("total_tentativas", 2)
      .is("responded_at", null)
      .lte("ultimo_contato_em", cutoffIso);

    let markedNoInterest = 0;
    if (!staleErr && stale && stale.length > 0) {
      const ids = stale.map((r: any) => r.id);
      const { error: updErr } = await admin
        .from("churn_campaigns")
        .update({
          status_winback: "sem_interesse",
          campaign_lifecycle: "encerrada",
          winback_note: "Não respondeu ao 2º disparo (Copa do Mundo) em 24h.",
        })
        .in("id", ids);
      if (!updErr) markedNoInterest = ids.length;
    }

    return new Response(JSON.stringify({
      ok: true,
      second_shot: { sent: secondSent, failed: secondFailed, results: secondResults },
      marked_no_interest: markedNoInterest,
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
