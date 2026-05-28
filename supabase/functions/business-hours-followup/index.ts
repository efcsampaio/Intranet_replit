// Cron: a cada 5 minutos, verifica se entramos no horário comercial.
// Se sim e existem follow-ups pendentes (mensagens recebidas fora do horário),
// envia uma mensagem de retomada personalizada direto pelo WhatsApp Cloud
// (sem acionar o LLM, evitando respostas tipo "não consegui gerar uma resposta").
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText, sendTemplate } from "../_shared/whatsapp-cloud.ts";
import { loadBlacklist } from "../_shared/blacklist.ts";

const CALLBACK_TEMPLATE = "callback_elis";
const CALLBACK_TEMPLATE_LANG = "pt_BR";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const TZ = "America/Sao_Paulo";

function partsInTZ(date: Date): { hour: number; weekday: number } {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ, hour: "2-digit", weekday: "short", hour12: false,
  });
  const parts = fmt.formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const wmap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    hour: parseInt(get("hour"), 10) % 24,
    weekday: wmap[get("weekday")] ?? 0,
  };
}

function isBusinessHours(now = new Date()): boolean {
  const p = partsInTZ(now);
  if (p.weekday === 0) return false;
  return p.hour >= 9 && p.hour < 20;
}

function formatFirstName(name: string): string {
  return name
    .toLocaleLowerCase("pt-BR")
    .replace(/(^|[\s'-])\p{L}/gu, (match) => match.toLocaleUpperCase("pt-BR"));
}

function buildResumeMessage(firstName: string | null): string {
  const greet = firstName ? `Oi ${firstName}` : "Oi";
  return (
    `${greet}, tudo bem? 😊 Aqui é a Elis, da K2 Network.\n\n` +
    `Vi que você tentou falar comigo fora do nosso horário de atendimento. ` +
    `Agora estou online e pronta pra te ajudar — podemos dar continuidade por aqui? 🙌`
  );
}

function buildCallbackMessage(firstName: string | null, reason: string | null): string {
  const nome = firstName ?? "Cliente";
  return (
    `Oi ${nome}, tudo bem? 😊 Aqui é a Elis, da K2 Network.\n\n` +
    `Você tinha me dito que ia me passar uma resposta hoje — combinamos isso na nossa última conversa.\n\n` +
    `E aí, conseguiu pensar? 🙌`
  );
}


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    if (!isBusinessHours()) {
      return new Response(JSON.stringify({ skipped: "outside_business_hours" }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const cloudCreds = getCloudCredentials();
    if (!cloudCreds) {
      return new Response(JSON.stringify({ error: "missing_whatsapp_cloud_credentials" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: pending, error } = await admin
      .from("whatsapp_pending_followups")
      .select("id, conversation_id, phone, kind, metadata")
      .eq("status", "pending")
      .lte("scheduled_for", new Date().toISOString())
      .order("scheduled_for", { ascending: true })
      .limit(50);

    if (error) throw new Error(`db: ${error.message}`);
    if (!pending?.length) {
      return new Response(JSON.stringify({ processed: 0 }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let ok = 0;
    let failed = 0;

    const blacklist = await loadBlacklist(admin);

    for (const p of pending) {
      try {
        if (blacklist.has({ phone: (p as any).phone })) {
          await admin
            .from("whatsapp_pending_followups")
            .update({ status: "cancelled", processed_at: new Date().toISOString() })
            .eq("id", p.id);
          continue;
        }
        // Marca como processando antes do envio para evitar duplicação
        await admin
          .from("whatsapp_pending_followups")
          .update({ status: "processing", processed_at: new Date().toISOString() })
          .eq("id", p.id);

        // Busca primeiro nome (churn_campaigns ou leads via conversation)
        let firstName: string | null = null;
        let fullName: string | null = null;
        try {
          const { data: churn } = await admin
            .from("churn_campaigns")
            .select("client_name")
            .eq("conversation_id", p.conversation_id)
            .maybeSingle();
          fullName = churn?.client_name ?? null;
          if (!fullName) {
            const { data: conv } = await admin
              .from("whatsapp_conversations")
              .select("lead_id")
              .eq("id", p.conversation_id)
              .maybeSingle();
            if (conv?.lead_id) {
              const { data: lead } = await admin
                .from("leads")
                .select("name")
                .eq("id", conv.lead_id)
                .maybeSingle();
              fullName = lead?.name ?? null;
            }
          }
          if (fullName) firstName = formatFirstName(String(fullName).trim().split(/\s+/)[0]);
        } catch (_) { /* nome é opcional */ }

        const isCallback = (p as any).kind === "scheduled_callback";
        const reason = (p as any).metadata?.reason ?? null;

        let sent;
        let msg: string;
        if (isCallback) {
          // Template homologado — funciona fora da janela de 24h
          const nomeVar = firstName ?? "Cliente";
          sent = await sendTemplate({
            creds: cloudCreds,
            phone: p.phone,
            templateName: CALLBACK_TEMPLATE,
            language: CALLBACK_TEMPLATE_LANG,
            namedVariables: { nome: nomeVar },
          });
          const templateVariableError = (sent.error ?? "").includes("#132000") &&
            (sent.error ?? "").includes("expected number of params (0)");
          if (!sent.ok && templateVariableError) {
            sent = await sendTemplate({
              creds: cloudCreds,
              phone: p.phone,
              templateName: CALLBACK_TEMPLATE,
              language: CALLBACK_TEMPLATE_LANG,
            });
          }
          msg = buildCallbackMessage(nomeVar, reason);
        } else {
          msg = buildResumeMessage(firstName);
          sent = await sendText({ creds: cloudCreds, phone: p.phone, text: msg });
        }

        await admin.from("whatsapp_messages").insert({
          conversation_id: p.conversation_id,
          role: "assistant",
          content: msg,
          wa_message_id: sent.messageId ?? null,
          status: sent.ok ? "sent" : "failed",
          metadata: {
            business_hours_resume: !isCallback,
            scheduled_callback: isCallback,
            callback_template: isCallback ? CALLBACK_TEMPLATE : null,
            callback_reason: isCallback ? reason : null,
            cloud_ok: sent.ok,
            cloud_error: sent.error ?? null,
            callback_template_variable_attempted: isCallback ? "nome" : null,
            callback_template_sent_without_variables: isCallback && sent.ok ? true : null,
          },
        });

        // Notifica master quando for callback agendado
        if (isCallback && sent.ok) {
          try {
            const masterMsg =
              `⏰ *Elis · Retorno agendado*\n` +
              `👤 ${fullName ?? firstName ?? "Cliente"} (${p.phone})\n\n` +
              `Mensagem disparada conforme combinado` +
              (reason ? `:\n_"${String(reason).slice(0, 200)}"_` : ".");
            await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/notify-master`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
              },
              body: JSON.stringify({
                kind: "client_response",
                message: masterMsg,
                conversation_id: p.conversation_id,
                phone: p.phone,
                client_name: fullName ?? firstName ?? "Cliente",
              }),
            }).catch((e) => console.warn("notify-master failed:", e));
          } catch (e) {
            console.warn("[notify-master callback] error:", e);
          }
        }

        if (sent.ok) {
          await admin
            .from("whatsapp_pending_followups")
            .update({ status: "sent" })
            .eq("id", p.id);
          ok++;
        } else {
          await admin
            .from("whatsapp_pending_followups")
            .update({ status: "failed", error: (sent.error ?? "send_failed").substring(0, 500) })
            .eq("id", p.id);
          failed++;
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        await admin
          .from("whatsapp_pending_followups")
          .update({ status: "failed", error: msg })
          .eq("id", p.id);
        failed++;
      }
    }

    return new Response(JSON.stringify({ processed: pending.length, ok, failed }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[business-hours-followup] error:", msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
