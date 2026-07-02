// k2cob-send-message: envia mensagem do agente para o cliente via Meta WhatsApp Cloud API
// e registra em k2cob_messages. Usa o MESMO número/credenciais do CRM (WHATSAPP_ACCESS_TOKEN
// + WHATSAPP_PHONE_NUMBER_ID). Persona da plataforma de cobrança: Isabela.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  getCloudCredentials,
  sendText,
} from "../_shared/whatsapp-cloud.ts";
import { notifyAdminsPush } from "../_shared/notify-admins-push.ts";
import { loadRetencaoFinalProtegidos } from "../_shared/blacklist.ts";
import { checkOutboundAndLog as checkOutbound, logOutbound } from "../_shared/outbound-guard.ts";


const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
    } = await userClient.auth.getUser();
    if (!user) {
      return new Response(JSON.stringify({ error: "unauthenticated" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }


    const body = await req.json().catch(() => ({}));
    const conversation_id = String(body?.conversation_id ?? "").trim();
    const text = String(body?.body ?? "").trim();
    if (!conversation_id || !text) {
      return new Response(JSON.stringify({ error: "missing_params" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (text.length > 4000) {
      return new Response(JSON.stringify({ error: "text_too_long" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const { data: roles } = await admin
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id);
    const allowed = (roles ?? []).some((r: any) =>
      ["admin", "cobranca", "supervisor"].includes(String(r.role)),
    );
    if (!allowed) {
      return new Response(JSON.stringify({ error: "forbidden" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: conv, error: convErr } = await admin
      .from("k2cob_conversations")
      .select("id, phone, client_name, ixc_client_id, ixc_contract_id, assigned_to, status")
      .eq("id", conversation_id)
      .single();
    if (convErr || !conv) {
      return new Response(JSON.stringify({ error: "conversation_not_found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (conv.assigned_to && conv.assigned_to !== user.id) {
      return new Response(JSON.stringify({ error: "not_assigned_to_you" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Bloqueia envio caso o cliente esteja na esteira de Retenção Final.
    // Eles estão sendo trabalhados por outro fluxo e não devem receber cobrança.
    // EXCEÇÃO: se a conversa já está atribuída a um agente humano (handoff em
    // andamento), permitimos a réplica manual — o bloqueio é só para outreach
    // proativo, não para mensagens dentro de uma negociação já aberta.
    if (!conv.assigned_to) {
      const rf = await loadRetencaoFinalProtegidos(admin);
      if (
        rf.has({
          phone: conv.phone,
          clientId: conv.ixc_client_id,
          contractId: conv.ixc_contract_id,
        })
      ) {
        return new Response(
          JSON.stringify({
            error: "blocked_retencao_final",
            message:
              "Este cliente está na esteira de Retenção Final e não pode ser contatado pelo K2Cob.",
          }),
          {
            status: 409,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          },
        );
      }
    }

    // Guarda global de compliance (Meta spam alert): blacklist + opt-out.
    // Throttle desativado (maxPerHour: 0) porque este endpoint é envio MANUAL do
    // operador dentro de uma conversa já aberta — o throttle de 6/h foi pensado
    // para outreach proativo (k2cob-auto-dispatch) e estava bloqueando texto em
    // negociações ativas (áudio continuava funcionando pois k2cob-send-attachment
    // não passa pelo guard). Sintoma: "Falha ao enviar mensagem" aleatório,
    // resolvido ao trocar de cliente.
    const guard = await checkOutbound(admin, {
      phone: conv.phone,
      clientId: conv.ixc_client_id,
      contractId: conv.ixc_contract_id,
      queueKey: "k2cob",
      maxPerHour: 0,
    });
    if (!guard.allowed) {
      return new Response(
        JSON.stringify({
          error: `blocked_${guard.reason}`,
          message: guard.message,
          meta: guard.meta,
        }),
        {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(
        JSON.stringify({ error: "whatsapp_cloud_not_configured" }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // Envio de texto livre (dentro da janela de 24h). Fora da janela, será
    // necessário disparar via template aprovado da persona "Isabela" — em desenvolvimento.
    const r = await sendText({ creds, phone: conv.phone, text });

    if (!r.ok) {
      if (r.response?.muted) {
        return new Response(
          JSON.stringify({ error: "k2cob_whatsapp_muted", details: r.response }),
          { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      const outsideWindow =
        r.response?.error?.code === 131047 ||
        r.response?.error?.code === 131051;

      await notifyAdminsPush({
        title: "K2Cob: falha ao enviar WhatsApp",
        body: outsideWindow
          ? `Fora da janela 24h — ${conv.phone}`
          : `Conversa ${conv.id.slice(0, 8)} — ${conv.phone}`,
        dedupeKey: `k2cob-send-fail:${conv.id}`,
        url: "/k2cob",
      }).catch(() => {});

      return new Response(
        JSON.stringify({
          error: outsideWindow ? "outside_24h_window" : "whatsapp_send_failed",
          details: r.response,
        }),
        {
          status: 502,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    const { data: inserted, error: insErr } = await admin
      .from("k2cob_messages")
      .insert({
        conversation_id: conv.id,
        direction: "outbound",
        body: text,
        sent_by: user.id,
        wa_message_id: r.messageId ?? null,
        wa_status: "sent",
      })
      .select("*")
      .single();

    if (insErr) {
      return new Response(
        JSON.stringify({ error: "insert_failed", details: insErr.message }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // Log para throttle global do guard
    await logOutbound(admin, {
      phone: conv.phone,
      queueKey: "k2cob",
      functionName: "k2cob-send-message",
    });



    // Detecta PIX (EMV copia-e-cola: começa com 000201 e é longo).
    // Quando o operador envia o PIX, a conversa passa para "aguardando_pagamento"
    // e NÃO é encerrada automaticamente — fica na fila do operador até ele
    // confirmar manualmente que o pagamento entrou (com auxílio do polling
    // k2cob-check-pix-paid, que pisca o card em verde quando o IXC reconhece).
    const emvMatch = text.match(/000201[0-9A-Za-z\.\-\*\:\+\=\$\%\@\!\#\&]{80,}/);
    const hasPix = !!emvMatch;
    let pixTituloId: string | null = null;
    if (hasPix && (conv as any).ixc_contract_id) {
      const { data: alvo } = await admin
        .from("k2cob_contratos_alvo")
        .select("pix_titulo_id, pix_emv")
        .eq("ixc_contract_id", (conv as any).ixc_contract_id)
        .maybeSingle();
      // Só confia no título cacheado se o EMV enviado bate com o da carteira
      if (
        alvo &&
        (alvo as any).pix_emv &&
        emvMatch?.[0] &&
        String((alvo as any).pix_emv).startsWith(emvMatch[0].slice(0, 40))
      ) {
        pixTituloId = (alvo as any).pix_titulo_id ?? null;
      }
    }

    const convPatch: Record<string, unknown> = {
      last_message_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      assigned_to: conv.assigned_to ?? user.id,
    };
    if (hasPix) {
      convPatch.status = "aguardando_pagamento";
      convPatch.pix_sent_at = new Date().toISOString();
      if (pixTituloId) convPatch.pix_titulo_id = pixTituloId;
      // Reset confirmação anterior (novo PIX, novo ciclo de espera)
      convPatch.payment_confirmed_at = null;
    } else if (conv.status !== "aguardando_pagamento") {
      convPatch.status = "em_atendimento";
    }

    await admin
      .from("k2cob_conversations")
      .update(convPatch)
      .eq("id", conv.id);

    if (hasPix) {
      // Limpa telemetria de checagem (novo ciclo) — tabela fora do realtime
      await admin
        .from("k2cob_payment_checks")
        .delete()
        .eq("conversation_id", conv.id);
    }


    // Registrar outreach (funil de cobrança) — vincula mensagem ao bucket do contrato no momento do envio
    try {
      const contractId = String((conv as any).ixc_contract_id ?? "").trim();
      const phoneDigits = String(conv.phone || "").replace(/\D/g, "");
      const last8 = phoneDigits.slice(-8);
      let alvo: any = null;
      if (contractId) {
        const { data } = await admin
          .from("k2cob_contratos_alvo")
          .select("ixc_contract_id,ixc_client_id,status_label,dias_atraso,phone")
          .eq("ixc_contract_id", contractId)
          .maybeSingle();
        alvo = data;
      }
      if (!alvo && last8) {
        const { data } = await admin
          .from("k2cob_contratos_alvo")
          .select("ixc_contract_id,ixc_client_id,status_label,dias_atraso,phone")
          .ilike("phone", `%${last8}%`)
          .limit(1)
          .maybeSingle();
        alvo = data;
      }
      if (alvo) {
          const dias = Number((alvo as any).dias_atraso ?? 0);
          const status = String((alvo as any).status_label);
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
          if (bucket) {
            await admin.from("k2cob_outreach").insert({
              ixc_contract_id: (alvo as any).ixc_contract_id,
              ixc_client_id: (alvo as any).ixc_client_id,
              conversation_id: conv.id,
              message_id: (inserted as any).id,
              wa_message_id: r.messageId ?? null,
              bucket_key: bucket,
              status_label_at_send: status,
              dias_atraso_at_send: dias,
            });
          }
      }
    } catch (e) {
      console.warn("outreach insert failed", String(e));
    }

    return new Response(JSON.stringify({ ok: true, message: inserted }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(
      JSON.stringify({ error: "internal", details: String(e) }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});
