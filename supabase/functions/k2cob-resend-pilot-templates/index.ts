// k2cob-resend-pilot-templates: one-shot. Pega as 18 conversas do antigo
// PILOT (origem='disparo_template_auto_pilot' + status='aguardando_pagamento')
// e RE-dispara o template apropriado para cada uma, conforme dias de atraso.
// Em seguida limpa o card: status='encerrada', origem='disparo_template_auto',
// zera pix_sent_at / pix_titulo_id / payment_*.
// Também apaga as 2 mensagens "Perdão pela demora… + código" que poluíram o
// histórico (foram enviadas por engano, fora da janela de 24h).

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
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type BucketKey =
  | "atr_ate_7" | "atr_7_10"
  | "bloq_11_20" | "bloq_21_30" | "bloq_31_60" | "bloq_mais_60";

function bucketFor(diasAtraso: number, statusLabel: string): BucketKey | null {
  if (statusLabel === "em_atraso") {
    if (diasAtraso <= 6) return "atr_ate_7";
    if (diasAtraso <= 10) return "atr_7_10";
  }
  if (statusLabel === "bloqueio_auto") {
    if (diasAtraso >= 41 && diasAtraso <= 50) return "bloq_11_20";
    if (diasAtraso >= 51 && diasAtraso <= 60) return "bloq_21_30";
    if (diasAtraso >= 61 && diasAtraso <= 90) return "bloq_31_60";
    if (diasAtraso >= 91) return "bloq_mais_60";
  }
  return null;
}

const TENURE_NOVO_DIAS = 365;
function isNovoCliente(dataAtivacao: string | null | undefined): boolean {
  if (!dataAtivacao) return true;
  const ativ = new Date(String(dataAtivacao));
  if (Number.isNaN(ativ.getTime())) return true;
  const dias = (Date.now() - ativ.getTime()) / (1000 * 60 * 60 * 24);
  return dias <= TENURE_NOVO_DIAS;
}

function pickTemplate(bucket: BucketKey, dias: number, dataAtivacao: string | null | undefined): string | null {
  if (bucket === "atr_ate_7") return dias <= 3 ? "k2cob_lembrete_suave_d2" : "k2cob_aviso_corte_d6";
  if (bucket === "atr_7_10") return "k2cob_corte_d7";
  if (bucket === "bloq_11_20") return "k2cob_reengajamento_d11";
  if (bucket === "bloq_21_30") return "k2cob_retencao_d21";
  // 61+ dias sempre usa o template d61 (a copy do d31 subestimava o atraso).
  if (bucket === "bloq_31_60") return isNovoCliente(dataAtivacao) ? "k2cob_retencao_d61_novo" : "k2cob_perdao_d61_fiel";
  if (bucket === "bloq_mais_60") return isNovoCliente(dataAtivacao) ? "k2cob_retencao_d61_novo" : "k2cob_perdao_d61_fiel";
  return null;
}

function brl(v: number | string | null | undefined): string {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(",", "."));
  if (!Number.isFinite(n)) return "0,00";
  return n.toFixed(2).replace(".", ",");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

    const auth = req.headers.get("Authorization") ?? "";
    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: auth } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) {
      return new Response(JSON.stringify({ error: "unauthenticated" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", user.id);
    const allowed = (roles ?? []).some((r: any) =>
      ["admin", "cobranca", "supervisor"].includes(String(r.role)),
    );
    if (!allowed) {
      return new Response(JSON.stringify({ error: "forbidden" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const dryRun = !!body?.dry_run;

    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ error: "whatsapp_cloud_not_configured" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: convs, error: qErr } = await admin
      .from("k2cob_conversations")
      .select("id, phone, client_name, ixc_client_id, ixc_contract_id, created_at")
      .eq("origem", "disparo_template_auto_pilot")
      .eq("status", "aguardando_pagamento")
      .order("created_at", { ascending: true });
    if (qErr) {
      return new Response(JSON.stringify({ error: "query_failed", details: qErr.message }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const results: any[] = [];
    for (const conv of convs ?? []) {
      const item: any = { conv_id: conv.id, phone: conv.phone, name: conv.client_name };

      // Carrega dados de cobrança do alvo p/ definir bucket + variáveis do template
      const { data: alvo } = await admin
        .from("k2cob_contratos_alvo")
        .select("id, dias_atraso, status_label, valor_em_aberto, vencimento_mais_antigo, data_ativacao, client_name")
        .eq("ixc_contract_id", conv.ixc_contract_id)
        .maybeSingle();
      if (!alvo) {
        item.skipped = "alvo_not_found";
        results.push(item);
        continue;
      }

      const dias = Number(alvo.dias_atraso ?? 0);
      const bucket = bucketFor(dias, String(alvo.status_label || ""));
      if (!bucket) {
        item.skipped = `no_bucket(dias=${dias},status=${alvo.status_label})`;
        results.push(item);
        continue;
      }
      const templateName = pickTemplate(bucket, dias, alvo.data_ativacao);
      if (!templateName) {
        item.skipped = `no_template(${bucket})`;
        results.push(item);
        continue;
      }
      item.bucket = bucket;
      item.template = templateName;
      item.dias_atraso = dias;

      const vars = [
        firstName(alvo.client_name ?? conv.client_name),
        brl(alvo.valor_em_aberto),
        formatDateBR(alvo.vencimento_mais_antigo as unknown as string),
      ];
      item.vars = vars;

      if (dryRun) {
        item.dry_run = true;
        results.push(item);
        continue;
      }

      const phone = String(conv.phone || "").replace(/\D/g, "");
      const send = await sendTemplate({
        creds, phone, templateName, language: "pt_BR", variables: vars,
      });
      if (!send.ok) {
        item.error = `send_template:${send.error || send.status}`;
        results.push(item);
        continue;
      }
      const preview = renderTemplatePreview(templateName, vars);

      // 1) apaga as 2 mensagens "Perdão pela demora…" + código PIX (poluição)
      await admin
        .from("k2cob_messages")
        .delete()
        .eq("conversation_id", conv.id)
        .gte("created_at", "2026-06-13 16:45:00")
        .in("wa_status", ["failed", "sent", "delivered", "read"])
        .or(
          "body.ilike.Perdão pela demora%,body.like.000201%",
        );

      // 2) registra o novo envio em k2cob_messages
      await admin.from("k2cob_messages").insert({
        conversation_id: conv.id,
        direction: "outbound",
        body: preview || `[template:${templateName}]`,
        wa_message_id: send.messageId ?? null,
        wa_status: "sent",
      });

      // 3) Outreach (para o dedupe/cooldown do auto-dispatch)
      await admin.from("k2cob_outreach").insert({
        ixc_contract_id: String(alvo.id ? conv.ixc_contract_id : conv.ixc_contract_id),
        ixc_client_id: String(conv.ixc_client_id ?? ""),
        conversation_id: conv.id,
        wa_message_id: send.messageId ?? null,
        bucket_key: bucket,
        status_label_at_send: alvo.status_label,
        dias_atraso_at_send: dias,
      }).then(() => {}, () => {});

      // 4) Limpa conversa: tira do card aguardando_pagamento e volta ao fluxo padrão
      await admin
        .from("k2cob_conversations")
        .update({
          status: "encerrada",
          origem: "disparo_template_auto",
          last_message_at: new Date().toISOString(),
          pix_sent_at: null,
          pix_titulo_id: null,
          payment_confirmed_at: null,
          unread_count: 0,
        })
        .eq("id", conv.id);
      // Limpa telemetria de checagem (fora do realtime)
      await admin
        .from("k2cob_payment_checks")
        .delete()
        .eq("conversation_id", conv.id);

      item.sent = true;
      results.push(item);
    }

    return new Response(JSON.stringify({
      ok: true,
      total: results.length,
      sent: results.filter((r) => r.sent).length,
      errors: results.filter((r) => r.error || r.skipped).length,
      results,
    }, null, 2), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ error: "internal", details: String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
