// k2cob-test-dispatch: dispara um template K2Cob (Isabela) para UM alvo,
// com possibilidade de sobrescrever o telefone (para testes internos).
// Requer admin OU cobranca. Usa Meta WhatsApp Cloud API.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  getCloudCredentials,
  sendTemplate,
  renderTemplatePreview,
  firstName,
  formatDateBR,
} from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// KILL SWITCH K2Cob — Meta/Evolution instáveis (12/06/2026).
// Bloqueia disparos de teste até 17:00 UTC (14:00 BRT) para não consumir limite diário.
const K2COB_TEST_MUTED_UNTIL = Date.parse("2026-06-12T17:00:00Z");

const ALLOWED_TEMPLATES = new Set([
  "k2cob_lembrete_suave_d2",
  "k2cob_aviso_corte_d6",
  "k2cob_corte_d7",
  "k2cob_reengajamento_d11",
  "k2cob_retencao_d21",
]);

function brl(v: number | string | null | undefined): string {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(",", "."));
  if (!Number.isFinite(n)) return "0,00";
  return n.toFixed(2).replace(".", ",");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    if (Date.now() < K2COB_TEST_MUTED_UNTIL) {
      console.warn("[k2cob-test-dispatch] MUTED until", new Date(K2COB_TEST_MUTED_UNTIL).toISOString());
      return new Response(
        JSON.stringify({
          ok: false,
          error: "k2cob_whatsapp_muted",
          muted_until: new Date(K2COB_TEST_MUTED_UNTIL).toISOString(),
        }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) {
      return new Response(JSON.stringify({ error: "unauthenticated" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const { data: roles } = await admin
      .from("user_roles").select("role").eq("user_id", user.id);
    const allowed = (roles ?? []).some((r: any) =>
      ["admin", "cobranca"].includes(String(r.role)),
    );
    if (!allowed) {
      return new Response(JSON.stringify({ error: "forbidden" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const alvoId = String(body?.alvo_id ?? "").trim();
    const templateName = String(body?.template ?? "").trim();
    const overridePhone = String(body?.phone ?? "").replace(/\D/g, "");

    if (!alvoId || !templateName) {
      return new Response(JSON.stringify({ error: "missing_params" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!ALLOWED_TEMPLATES.has(templateName)) {
      return new Response(JSON.stringify({ error: "template_not_allowed", templateName }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: alvo, error: alvoErr } = await admin
      .from("k2cob_contratos_alvo")
      .select(
        "id, client_name, phone, valor_em_aberto, vencimento_mais_antigo, ixc_client_id, ixc_contract_id, status_label, dias_atraso",
      )
      .eq("id", alvoId).single();
    if (alvoErr || !alvo) {
      return new Response(JSON.stringify({ error: "alvo_not_found" }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const rawPhone = overridePhone || String(alvo.phone || "").replace(/\D/g, "");
    // Normaliza para formato E.164-BR (55 + DDD + número), igual ao que o
    // webhook recebe e usa como chave em k2cob_conversations.phone.
    const phone = rawPhone.startsWith("55") ? rawPhone : `55${rawPhone}`;
    if (!rawPhone) {
      return new Response(JSON.stringify({ error: "phone_empty" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Persiste o telefone usado no alvo — sem isso o webhook não consegue
    // casar a resposta inbound ("Quero receber o PIX") com este contrato e
    // a mensagem cai no bot padrão do CRM (persona Janiel/winback).
    if (overridePhone && overridePhone !== String(alvo.phone || "").replace(/\D/g, "")) {
      await admin
        .from("k2cob_contratos_alvo")
        .update({ phone: overridePhone })
        .eq("id", alvo.id)
        .then(() => {}, () => {});
    }


    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ error: "whatsapp_cloud_not_configured" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const vars = [
      firstName(alvo.client_name),
      brl(alvo.valor_em_aberto),
      formatDateBR(alvo.vencimento_mais_antigo as unknown as string),
    ];

    const result = await sendTemplate({
      creds,
      phone,
      templateName,
      language: "pt_BR",
      variables: vars,
    });

    const preview = renderTemplatePreview(templateName, vars);

    // ------------------------------------------------------------------
    // Persistência na fila K2Cob: sem isso os cards/modais não mostram
    // mensagens enviadas, e as respostas do cliente não são espelhadas
    // (o mirror inbound do webhook exige um k2cob_conversations aberto).
    // ------------------------------------------------------------------
    let conversationId: string | null = null;
    if (result.ok) {
      try {
        const status = String((alvo as any).status_label ?? "");
        const dias = Number((alvo as any).dias_atraso ?? 0);
        let bucket: string | null = null;
        if (status === "bloqueio_auto") {
          bucket = dias > 90 ? "bloq_mais_60"
            : dias >= 61 ? "bloq_31_60"
            : dias >= 51 ? "bloq_21_30"
            : dias >= 41 ? "bloq_11_20"
            : "bloq_ate_10";
        } else if (status === "em_atraso") {
          bucket = dias >= 7 ? "atr_7_10" : "atr_ate_7";
        }

        const { data: existing } = await admin
          .from("k2cob_conversations")
          .select("id, status")
          .eq("phone", phone)
          .neq("status", "encerrada")
          .order("last_message_at", { ascending: false, nullsFirst: false })
          .limit(1)
          .maybeSingle();

        if (existing?.id) {
          conversationId = existing.id;
        } else {
          const { data: created } = await admin
            .from("k2cob_conversations")
            .insert({
              phone,
              ixc_client_id: (alvo as any).ixc_client_id ?? null,
              ixc_contract_id: String((alvo as any).ixc_contract_id ?? ""),
              client_name: (alvo as any).client_name ?? null,
              status: "aguardando",
              last_message_at: new Date().toISOString(),
              unread_count: 0,
              origem: "disparo_template",
            })
            .select("id")
            .maybeSingle();
          conversationId = (created as any)?.id ?? null;

          if (conversationId) {
            await admin.rpc("k2cob_import_history", {
              _conversation_id: conversationId,
              _phone: phone,
              _origin: "template_dispatch",
              _days: 7,
            }).then(() => {}, () => {});
          }
        }

        let messageId: string | null = null;
        if (conversationId) {
          const { data: ins } = await admin
            .from("k2cob_messages")
            .insert({
              conversation_id: conversationId,
              direction: "outbound",
              body: preview || `[template:${templateName}]`,
              wa_message_id: result.messageId ?? null,
              wa_status: "sent",
            })
            .select("id")
            .maybeSingle();
          messageId = (ins as any)?.id ?? null;

          await admin
            .from("k2cob_conversations")
            .update({ last_message_at: new Date().toISOString() })
            .eq("id", conversationId);
        }

        if (bucket) {
          await admin.from("k2cob_outreach").insert({
            ixc_contract_id: String((alvo as any).ixc_contract_id ?? ""),
            ixc_client_id: String((alvo as any).ixc_client_id ?? ""),
            conversation_id: conversationId,
            message_id: messageId,
            wa_message_id: result.messageId ?? null,
            bucket_key: bucket,
            status_label_at_send: status,
            dias_atraso_at_send: dias,
          }).then(() => {}, () => {});
        }

        await admin
          .from("whatsapp_conversations")
          .update({ human_handoff: true })
          .eq("phone", phone)
          .then(() => {}, () => {});
      } catch (e) {
        console.warn("[k2cob-test-dispatch] persistence failed:", String(e));
      }
    }

    return new Response(
      JSON.stringify({
        ok: result.ok,
        status: result.status,
        messageId: result.messageId,
        error: result.error,
        sent_to: phone,
        used_override: !!overridePhone,
        template: templateName,
        variables: vars,
        preview,
        conversation_id: conversationId,
      }),
      {
        status: result.ok ? 200 : 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (e) {
    console.error("[k2cob-test-dispatch] error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
