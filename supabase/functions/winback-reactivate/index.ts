// Reaciona campanhas de winback existentes (Fase 3).
// Recebe lista de campaign_ids, envia mensagem de follow-up e incrementa total_tentativas.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { resolveEvolutionInstance, evoBaseUrl } from "../_shared/evolution.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DEFAULT_REACTIVATE_TEMPLATE =
  `Oi {nome}! 👋 Aqui é a Elis novamente, da K2 Network.\n\n` +
  `Tentei falar com você outro dia mas não consegui retorno. ` +
  `Tudo certo por aí? Posso te mandar uma condição especial pra você voltar pra K2?`;

function sanitizePhone(phone: string): string {
  const digits = (phone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length >= 12 && digits.startsWith("55")) return digits;
  if (digits.length === 11 || digits.length === 10) return `55${digits}`;
  return digits;
}

function firstName(full: string): string {
  return (full || "").trim().split(/\s+/)[0] || "tudo bem";
}

function renderTemplate(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{(\w+)\}/g, (_m, k) => vars[k] ?? "");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const EVO_URL = Deno.env.get("EVOLUTION_API_URL")!;
    const EVO_KEY = Deno.env.get("EVOLUTION_API_KEY")!;
    const EVO_INSTANCE_HINT = Deno.env.get("EVOLUTION_INSTANCE");
    const resolved = await resolveEvolutionInstance({
      url: EVO_URL,
      apiKey: EVO_KEY,
      hint: EVO_INSTANCE_HINT,
    });
    const EVO_INSTANCE = resolved.instance;
    console.log(`[winback-reactivate] using instance="${EVO_INSTANCE}" source=${resolved.source}`);

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
      auth: { persistSession: false },
    });

    const body = await req.json().catch(() => ({}));
    const campaignIds: string[] = Array.isArray(body.campaign_ids) ? body.campaign_ids : [];
    const template: string = body.message_template || DEFAULT_REACTIVATE_TEMPLATE;

    if (campaignIds.length === 0) {
      return new Response(JSON.stringify({ error: "campaign_ids vazio" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (campaignIds.length > 50) {
      return new Response(JSON.stringify({ error: "máximo 50 por chamada" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: campaigns, error: loadErr } = await admin
      .from("churn_campaigns")
      .select("id,client_name,phone,conversation_id,total_tentativas,status_winback")
      .in("id", campaignIds);

    if (loadErr || !campaigns) {
      return new Response(JSON.stringify({ error: loadErr?.message || "load failed" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const evoUrl = `${evoBaseUrl(EVO_URL)}/message/sendText/${EVO_INSTANCE}`;
    const results: any[] = [];
    let success = 0;
    let failed = 0;

    for (const c of campaigns) {
      const phone = sanitizePhone(c.phone);
      if (!phone) {
        results.push({ id: c.id, ok: false, error: "phone vazio" });
        failed++;
        continue;
      }

      const message = renderTemplate(template, { nome: firstName(c.client_name) });
      let ok = false;
      let errorMsg: string | null = null;
      let evoJson: any = {};

      try {
        const evoRes = await fetch(evoUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: EVO_KEY },
          body: JSON.stringify({ number: phone, text: message }),
        });
        evoJson = await evoRes.json().catch(() => ({}));
        ok = evoRes.ok;
        if (!ok) errorMsg = `HTTP ${evoRes.status}`;
      } catch (e) {
        errorMsg = e instanceof Error ? e.message : String(e);
      }

      if (ok) {
        // Registra na conversa
        if (c.conversation_id) {
          await admin.from("whatsapp_messages").insert({
            conversation_id: c.conversation_id,
            role: "assistant",
            content: message,
            metadata: { source: "winback_reactivate", campaign_id: c.id },
          });
          await admin
            .from("whatsapp_conversations")
            .update({ last_message_at: new Date().toISOString() })
            .eq("id", c.conversation_id);
        }

        // Incrementa tentativas + atualiza ultimo_contato
        const nowIso = new Date().toISOString();
        await admin
          .from("churn_campaigns")
          .update({
            total_tentativas: (c.total_tentativas ?? 0) + 1,
            ultimo_contato_em: nowIso,
            status_winback: "acionado",
            sent_at: nowIso,
          })
          .eq("id", c.id);

        success++;
      } else {
        failed++;
      }

      await admin.from("whatsapp_outreach").insert({
        phone,
        message,
        mode: "auto",
        status: ok ? "success" : "failed",
        error: errorMsg,
        evolution_response: evoJson,
      }).then(() => {}, () => {});

      results.push({ id: c.id, ok, error: errorMsg });
    }

    return new Response(JSON.stringify({ ok: true, success, failed, results }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
