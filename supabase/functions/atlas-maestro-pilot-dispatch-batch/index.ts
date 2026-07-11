// atlas-maestro-pilot-dispatch-batch — dispara próximo lote do Piloto Controlado.
// - Se pilot_confirmed_at é null OR dry_run=true -> simula (sem chamar Meta).
// - Se confirmado -> envia via WhatsApp Cloud API real (helper compartilhado).
// - Aplica auto-pausa se falha>15% ou opt-out>3% (janela 50 últimos).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, getLembreteCredentials, sendTemplate, sanitizePhone, firstName } from "../_shared/whatsapp-cloud.ts";
import { checkOutboundAndLog as checkOutbound, logOutbound } from "../_shared/outbound-guard.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface Payload { campaign_id: string; force?: boolean }

function getSaoPauloDateTime() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return {
    date: `${pick("year")}-${pick("month")}-${pick("day")}`,
    time: `${pick("hour")}:${pick("minute")}:${pick("second")}`,
  };
}

function phoneVariants(phone: string | null | undefined) {
  const digits = String(phone ?? "").replace(/\D+/g, "");
  const variants = new Set<string>();
  if (!digits) return variants;
  variants.add(digits);
  if (digits.startsWith("55") && digits.length > 11) variants.add(digits.slice(2));
  else variants.add(`55${digits}`);
  return variants;
}

function isClosedConversation(status: string | null | undefined) {
  return ["closed", "encerrada", "encerrado", "finalizada", "finalizado", "finished", "resolved", "resolvida", "resolvido"]
    .includes(String(status ?? "").trim().toLowerCase());
}

async function calendarWindowAllowsDispatch(admin: any) {
  const nowSP = getSaoPauloDateTime();
  const { data: sched } = await admin
    .from("dispatch_calendar_schedule")
    .select("window_start, window_end, status")
    .eq("campaign_key", "atlas_piloto")
    .eq("scheduled_date", nowSP.date)
    .maybeSingle();
  if (!sched) return { allowed: true };
  if (sched.status && !["planned", "running"].includes(sched.status)) {
    return { allowed: false, reason: `calendar_status=${sched.status}` };
  }
  const start = String(sched.window_start ?? "00:00:00");
  const end = String(sched.window_end ?? "23:59:59");
  if (nowSP.time < start) return { allowed: false, reason: `before_window_${start}` };
  if (nowSP.time > end) return { allowed: false, reason: `after_window_${end}` };
  return { allowed: true };
}

async function autoPauseIfNeeded(admin: any, campaignId: string): Promise<string | null> {
  // Janela: últimos 50 eventos de disparo do piloto.
  const { data: events } = await admin
    .from("atlas_campaign_events")
    .select("event_type")
    .eq("campaign_id", campaignId)
    .in("event_type", ["pilot_sent", "pilot_failed", "pilot_opt_out"])
    .order("created_at", { ascending: false })
    .limit(50);
  const rows = (events ?? []) as Array<{ event_type: string }>;
  if (rows.length < 10) return null;
  const total = rows.length;
  const fails = rows.filter((r) => r.event_type === "pilot_failed").length;
  const opts = rows.filter((r) => r.event_type === "pilot_opt_out").length;
  const failRate = fails / total;
  const optRate = opts / total;
  if (failRate > 0.15) return `falhas ${(failRate * 100).toFixed(1)}% > 15%`;
  if (optRate > 0.03) return `opt-out ${(optRate * 100).toFixed(1)}% > 3%`;
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const body = (await req.json()) as Payload;
    if (!body.campaign_id) {
      return new Response(JSON.stringify({ error: "campaign_id required" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: campaign, error: cErr } = await admin
      .from("atlas_campaigns").select("*").eq("id", body.campaign_id).maybeSingle();
    if (cErr) throw cErr;
    if (!campaign) throw new Error("campaign not found");
    if (!campaign.pilot_mode) throw new Error("campaign is not in pilot mode");
    if (!["ready", "running"].includes(campaign.status) && !body.force) {
      return new Response(JSON.stringify({ skipped: `status=${campaign.status}` }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const windowCheck = await calendarWindowAllowsDispatch(admin);
    if (!windowCheck.allowed) {
      return new Response(JSON.stringify({ skipped: windowCheck.reason }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Auto-pausa?
    const pauseReason = body.force ? null : await autoPauseIfNeeded(admin, campaign.id);
    if (pauseReason) {
      await admin.from("atlas_campaigns").update({
        status: "paused", paused_at: new Date().toISOString(), auto_pause_reason: pauseReason,
      }).eq("id", campaign.id);
      await admin.from("atlas_campaign_events").insert({
        campaign_id: campaign.id, event_type: "pilot_auto_paused", payload: { reason: pauseReason },
      });
      return new Response(JSON.stringify({ paused: pauseReason }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Próximo lote: reserva atomicamente os leads pending -> 'sending'
    // Isso previne que duas invocações simultâneas (ex.: cron + retry) peguem os
    // mesmos leads e enviem a mensagem duas vezes.
    const batchSize = campaign.batch_size ?? 25;
    const { data: candidateIds, error: pickErr } = await admin
      .from("atlas_campaign_leads")
      .select("id")
      .eq("campaign_id", campaign.id)
      .eq("status", "pending")
      .order("created_at")
      .limit(batchSize);
    if (pickErr) throw pickErr;
    const ids = (candidateIds ?? []).map((r: any) => r.id);
    let leads: any[] = [];
    if (ids.length) {
      const { data: reserved, error: reserveErr } = await admin
        .from("atlas_campaign_leads")
        .update({ status: "sending" })
        .in("id", ids)
        .eq("status", "pending")
        .select("*");
      if (reserveErr) throw reserveErr;
      leads = reserved ?? [];
    }


    if (!leads?.length) {
      // Nada mais a enviar -> encerra
      await admin.from("atlas_campaigns").update({
        status: "finished", pilot_finished_at: new Date().toISOString(),
      }).eq("id", campaign.id);
      await admin.from("atlas_campaign_events").insert({
        campaign_id: campaign.id, event_type: "pilot_finished", payload: {},
      });
      return new Response(JSON.stringify({ finished: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Defesa final antes do envio: se o contato virou cliente ou já está em uma
    // conversa aberta/handoff de outro fluxo, remove do lote em vez de disparar.
    const leadPhoneVariants = new Set<string>();
    for (const lead of leads) {
      phoneVariants(sanitizePhone(lead.whatsapp ?? lead.phone ?? "")).forEach((p) => leadPhoneVariants.add(p));
    }
    const variantsList = Array.from(leadPhoneVariants);
    const existingClientPhones = new Set<string>();
    const activeConversationPhones = new Set<string>();
    for (let from = 0; ; from += 1000) {
      const { data: clients, error: clientsErr } = await admin
        .from("installation_contacts")
        .select("phone")
        .not("phone", "is", null)
        .range(from, from + 999);
      if (clientsErr) throw clientsErr;
      if (!clients?.length) break;
      for (const c of clients as any[]) phoneVariants(c?.phone).forEach((p) => existingClientPhones.add(p));
      if (clients.length < 1000) break;
    }
    const activeRenovPhones = new Set<string>();
    const renovSince = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
    for (let i = 0; i < variantsList.length; i += 500) {
      const chunk = variantsList.slice(i, i + 500);
      const { data: convs, error: convErr } = await admin
        .from("whatsapp_conversations")
        .select("phone,status,human_handoff")
        .in("phone", chunk);
      if (convErr) throw convErr;
      for (const conv of (convs ?? []) as any[]) {
        if (conv?.human_handoff === true || !isClosedConversation(conv?.status)) {
          phoneVariants(conv?.phone).forEach((p) => activeConversationPhones.add(p));
        }
      }
      const { data: renovConvs } = await admin
        .from("whatsapp_conversations")
        .select("phone")
        .eq("queue_key", "renovacao")
        .gte("last_message_at", renovSince)
        .in("phone", chunk);
      for (const c of (renovConvs ?? []) as any[]) {
        phoneVariants(c?.phone).forEach((p) => activeRenovPhones.add(p));
      }
      const { data: renovOut } = await admin
        .from("renovacao_outreach")
        .select("phone")
        .gte("sent_at", renovSince)
        .in("phone", chunk);
      for (const r of (renovOut ?? []) as any[]) {
        phoneVariants(r?.phone).forEach((p) => activeRenovPhones.add(p));
      }
    }

    const blockedIds = new Set<string>();
    for (const lead of leads) {
      const variants = Array.from(phoneVariants(sanitizePhone(lead.whatsapp ?? lead.phone ?? "")));
      const reason = variants.some((p) => existingClientPhones.has(p))
        ? "existing_client_phone"
        : variants.some((p) => activeConversationPhones.has(p))
          ? "active_whatsapp_conversation"
          : variants.some((p) => activeRenovPhones.has(p))
            ? "active_renovacao_flow_7d"
            : null;
      if (!reason) continue;
      blockedIds.add(lead.id);
      await admin.from("atlas_campaign_leads").update({
        status: "lost",
        current_stage: "perdido",
        fail_reason: reason,
      }).eq("id", lead.id);
      await admin.from("atlas_campaign_events").insert({
        campaign_id: campaign.id,
        campaign_lead_id: lead.id,
        event_type: "pilot_blocked_before_send",
        payload: { reason, phone: sanitizePhone(lead.whatsapp ?? lead.phone ?? "") },
      });
    }
    leads = leads.filter((lead) => !blockedIds.has(lead.id));

    if (!leads.length) {
      return new Response(JSON.stringify({ batch: 0, sent: 0, delivered: 0, failed: blockedIds.size, blocked: blockedIds.size, mode: "blocked" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Marca como running + last_batch_at agora
    const startedAt = campaign.pilot_started_at ?? new Date().toISOString();
    await admin.from("atlas_campaigns").update({
      status: "running",
      last_batch_at: new Date().toISOString(),
      pilot_started_at: startedAt,
    }).eq("id", campaign.id);

    const isReal = !!campaign.pilot_confirmed_at && campaign.dry_run === false;
    // Atlas usa a WABA "K2 Network - Intranet 2" (id 1796414748036907), onde os
    // templates comerciais (a__60_dias, b__chega_de_esperar, etc) foram aprovados.
    // Fallback para a WABA principal só se as credenciais de Lembrete não estiverem configuradas.
    const creds = isReal ? (getLembreteCredentials() ?? getCloudCredentials()) : null;

    // Template padrão da campanha. Se o piloto foi montado com split A/B,
    // cada lead pode carregar seu próprio template_id e ele deve prevalecer.
    let templateName = "outreach_default";
    let language = "pt_BR";
    if (campaign.template_id) {
      const { data: tpl } = await admin
        .from("atlas_wa_templates").select("*").eq("id", campaign.template_id).maybeSingle();
      if (tpl) { templateName = tpl.meta_name; language = tpl.language ?? "pt_BR"; }
    }

    const templateCache = new Map<string, { meta_name: string; language: string; variables?: any[] }>();
    async function templateForLead(lead: any) {
      const leadTemplateId = lead.template_id ?? null;
      if (!leadTemplateId) return { meta_name: templateName, language, variables: [] as any[] };
      if (templateCache.has(leadTemplateId)) return templateCache.get(leadTemplateId)!;
      const { data: tpl } = await admin
        .from("atlas_wa_templates")
        .select("meta_name, language, variables")
        .eq("id", leadTemplateId)
        .maybeSingle();
      const resolved = tpl
        ? { meta_name: tpl.meta_name, language: tpl.language ?? "pt_BR", variables: tpl.variables ?? [] }
        : { meta_name: templateName, language, variables: [] as any[] };
      templateCache.set(leadTemplateId, resolved);
      return resolved;
    }

    function templateVariables(lead: any, tplVars: any[]) {
      // Todos os templates do piloto (a__60_dias_, b__chega_de_esperar_, c__, d__, e_)
      // usam apenas {{1}} = primeiro nome do cliente. Sem header.
      const ref: any = lead.lead_ref ?? {};
      const nome = firstName(ref.nome ?? ref.name ?? "") || "cliente";
      const values: Record<string, string> = {
        nome,
        rua: String(ref.logradouro ?? "sua região"),
        bairro: String(ref.bairro ?? "sua região"),
      };
      if (!Array.isArray(tplVars) || tplVars.length === 0) return [];
      return [...tplVars]
        .sort((a, b) => Number(a?.pos ?? 0) - Number(b?.pos ?? 0))
        .map((v) => values[String(v?.key ?? "")] ?? nome);
    }


    let sent = 0, delivered = 0, failed = 0;
    let opportunities_dispatched = 0;
    const napIdKey = (campaign as any).source_nap_id ?? null;
    for (const lead of leads) {
      const rawPhone = lead.whatsapp ?? lead.phone ?? "";
      const phone = sanitizePhone(rawPhone);
      if (!phone) {
        await admin.from("atlas_campaign_leads").update({
          status: "lost", current_stage: "falha", fail_reason: "phone_missing",
        }).eq("id", lead.id);
        await admin.from("atlas_campaign_events").insert({
          campaign_id: campaign.id, campaign_lead_id: lead.id,
          event_type: "pilot_failed", payload: { reason: "phone_missing", simulated: !isReal },
        });
        failed++;
        continue;
      }

      let ok = false;
      let errMsg: string | null = null;
      const selectedTemplate = await templateForLead(lead);
      let payload: any = { simulated: !isReal, template: selectedTemplate.meta_name, template_id: lead.template_id ?? campaign.template_id ?? null };

      if (isReal && creds) {
        const guard = await checkOutbound(admin, { phone, queueKey: "atlas_pilot" });
        if (!guard.allowed) {
          await admin.from("atlas_campaign_leads").update({
            status: "opt_out", current_stage: "opt_out", fail_reason: guard.reason,
          }).eq("id", lead.id);
          await admin.from("atlas_campaign_events").insert({
            campaign_id: campaign.id, campaign_lead_id: lead.id,
            event_type: "pilot_opt_out", payload: { reason: guard.reason },
          });
          failed++;
          continue;
        }
        const res = await sendTemplate({
          creds,
          phone,
          templateName: selectedTemplate.meta_name,
          language: selectedTemplate.language,
          variables: templateVariables({ ...lead, _selectedTemplateName: selectedTemplate.meta_name }, selectedTemplate.variables ?? []),
        });
        ok = res.ok;
        errMsg = res.ok ? null : (res.error ?? "send_failed");
        payload = { ...payload, meta_response: res.response, message_id: res.messageId };
        if (ok) await logOutbound(admin, { phone, queueKey: "atlas_pilot", functionName: "atlas-maestro-pilot-dispatch-batch" });
      } else {
        // Dry-run
        ok = true;
      }

      if (ok) {
        await admin.from("atlas_campaign_leads").update({
          status: "active",
          current_stage: isReal ? "entregue" : "disparo_simulado",
          attempts: (lead.attempts ?? 0) + 1,
          last_interaction_at: new Date().toISOString(),
        }).eq("id", lead.id);
        await admin.from("atlas_campaign_events").insert({
          campaign_id: campaign.id, campaign_lead_id: lead.id,
          event_type: "pilot_sent", payload,
        });
        sent++;
        if (isReal) delivered++;

        // Integração Radar → Maestro: marca oportunidade como EM_QUALIFICACAO_ELIS
        const ref: any = lead.lead_ref ?? {};
        const cpf = String(ref.cpf ?? "").replace(/\D+/g, "");
        if (cpf.length === 11) {
          const q = admin
            .from("atlas_opportunities")
            .update({
              status: "EM_QUALIFICACAO_ELIS",
              campaign_id: campaign.id,
              first_contact_at: new Date().toISOString(),
              last_contact_at: new Date().toISOString(),
            })
            .eq("cpf", cpf)
            .eq("status", "NOVO");
          if (napIdKey) q.eq("nap_id", napIdKey);
          const { data: updOpp, error: oppErr } = await q.select("id");
          if (!oppErr && updOpp && updOpp.length > 0) opportunities_dispatched++;
        }

      } else {
        await admin.from("atlas_campaign_leads").update({
          status: "pending",
          current_stage: "falha",
          attempts: (lead.attempts ?? 0) + 1,
          fail_reason: errMsg,
        }).eq("id", lead.id);
        await admin.from("atlas_campaign_events").insert({
          campaign_id: campaign.id, campaign_lead_id: lead.id,
          event_type: "pilot_failed", payload: { ...payload, error: errMsg },
        });
        failed++;
      }
    }

    return new Response(JSON.stringify({ batch: leads.length, sent, delivered, failed, opportunities_dispatched, mode: isReal ? "real" : "dry_run" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    const msg = err instanceof Error
      ? err.message
      : (err && typeof err === "object")
        ? JSON.stringify(err)
        : String(err);
    console.error("pilot-dispatch-batch error:", msg, err);
    return new Response(JSON.stringify({ error: msg, raw: err }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
