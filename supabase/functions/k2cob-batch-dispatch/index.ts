// k2cob-batch-dispatch: dispara até N templates K2Cob (Isabela) de uma vez
// para os contratos elegíveis de um bucket. Seleciona o template correto
// por cliente quando o bucket possui mais de um template associado:
//   - atr_ate_7:   dias<=3 → k2cob_lembrete_suave_d2 · dias>=4 → k2cob_aviso_corte_d6
//   - bloq_31_60:  cliente NOVO (<= 12 meses de casa) → k2cob_retencao_d31_novo
//                  cliente FIEL (>  12 meses de casa) → k2cob_perdao_d31_fiel
//   - bloq_mais_60: NOVO → k2cob_retencao_d61_novo · FIEL → k2cob_perdao_d61_fiel
// Requer admin OU cobranca. Usa Meta WhatsApp Cloud API.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  getCloudCredentials,
  sendTemplate,
  renderTemplatePreview,
  firstName,
  formatDateBR,
} from "../_shared/whatsapp-cloud.ts";
import { loadBlacklist, loadRetencaoFinalProtegidos, normalizeBlacklistPhone } from "../_shared/blacklist.ts";
import { prepareAndCachePix } from "../_shared/ixc-pix.ts";
import { adminLogin } from "../_shared/ixc-session.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};


type BucketKey =
  | "atr_ate_7"
  | "atr_7_10"
  | "bloq_ate_10"
  | "bloq_11_20"
  | "bloq_21_30"
  | "bloq_31_60"
  | "bloq_mais_60";

// Faixas espelham K2CobAlvoKpis / k2cob_bucket_key (dias_atraso já inclui +30
// do ciclo "usa e paga" para contratos bloqueados).
const BUCKET_RULES: Record<
  BucketKey,
  { status: "em_atraso" | "bloqueio_auto"; min?: number; max?: number; defaultTemplate?: string }
> = {
  atr_ate_7:    { status: "em_atraso",    min: 0,  max: 6 },
  atr_7_10:     { status: "em_atraso",    min: 7,  max: 10, defaultTemplate: "k2cob_corte_d7" },
  bloq_ate_10:  { status: "bloqueio_auto", max: 40, defaultTemplate: "k2cob_corte_d7" },
  bloq_11_20:   { status: "bloqueio_auto", min: 41, max: 50, defaultTemplate: "k2cob_reengajamento_d11" },
  bloq_21_30:   { status: "bloqueio_auto", min: 51, max: 60, defaultTemplate: "k2cob_retencao_d21" },
  bloq_31_60:   { status: "bloqueio_auto", min: 61, max: 90 },
  bloq_mais_60: { status: "bloqueio_auto", min: 91 },
};

const ALLOWED_TEMPLATES = new Set([
  "k2cob_lembrete_suave_d2",
  "k2cob_aviso_corte_d6",
  "k2cob_corte_d7",
  "k2cob_reengajamento_d11",
  "k2cob_retencao_d21",
  "k2cob_retencao_d31_novo",
  "k2cob_perdao_d31_fiel",
  "k2cob_retencao_d61_novo",
  "k2cob_perdao_d61_fiel",
]);

// Cliente "novo" = ativado há <= 12 meses. "Fiel" = > 12 meses.
const TENURE_NOVO_DIAS = 365;

function isNovoCliente(dataAtivacao: string | null | undefined): boolean {
  if (!dataAtivacao) return true; // sem info → trata como novo (mensagem mais protetora)
  const ativ = new Date(String(dataAtivacao));
  if (Number.isNaN(ativ.getTime())) return true;
  const diasCasa = (Date.now() - ativ.getTime()) / (1000 * 60 * 60 * 24);
  return diasCasa <= TENURE_NOVO_DIAS;
}

function pickTemplate(
  bucket: BucketKey,
  dias: number,
  dataAtivacao: string | null | undefined,
): string | null {
  if (bucket === "atr_ate_7") {
    return dias <= 3 ? "k2cob_lembrete_suave_d2" : "k2cob_aviso_corte_d6";
  }
  if (bucket === "bloq_31_60") {
    // Cliente com 61+ dias JÁ passou de 2 meses em aberto — usar sempre o
    // template d61 (fraseologia "há mais de 2 meses" + oferta pague-1-perdoa-1
    // pra fiéis). O d31_fiel/retencao_d31_novo, cuja copy diz "há mais de um
    // mês", só faz sentido em 31–60 dias, faixa que hoje não é coberta por
    // bucket próprio — mantido no ALLOWED_TEMPLATES só por histórico.
    return isNovoCliente(dataAtivacao) ? "k2cob_retencao_d61_novo" : "k2cob_perdao_d61_fiel";
  }
  if (bucket === "bloq_mais_60") {
    return isNovoCliente(dataAtivacao) ? "k2cob_retencao_d61_novo" : "k2cob_perdao_d61_fiel";
  }
  const rule = BUCKET_RULES[bucket];
  return rule.defaultTemplate ?? null;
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

    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) {
      return new Response(JSON.stringify({ error: "unauthenticated" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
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
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const bucket = String(body?.bucket_key ?? "") as BucketKey;
    const limit = Math.min(Math.max(Number(body?.limit ?? 10), 1), 10);
    const dryRun = !!body?.dry_run;

    if (!dryRun) {
      const { botDispatchGuard } = await import("../_shared/business-hours.ts");
      const _botGuard = botDispatchGuard(body, corsHeaders);
      if (_botGuard) return _botGuard;
    }

    const rule = BUCKET_RULES[bucket];
    if (!rule) {
      return new Response(JSON.stringify({ error: "invalid_bucket", bucket }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const creds = getCloudCredentials();
    if (!creds && !dryRun) {
      return new Response(JSON.stringify({ error: "whatsapp_cloud_not_configured" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Login admin IXC UMA VEZ por execução — evita "Sua sessão foi finalizada"
    // causado por logins paralelos (IXC só aceita 1 sessão ativa por usuário).
    let ixcSessionCookie: string | undefined;
    try {
      const ixcUser = Deno.env.get("IXC_ADMIN_USERNAME") || "";
      const ixcPass = Deno.env.get("IXC_ADMIN_PASSWORD") || "";
      if (ixcUser && ixcPass) {
        const login = await adminLogin(ixcUser, ixcPass);
        if (login.ok) ixcSessionCookie = login.cookie;
        else console.warn("[batch-dispatch] ixc admin login falhou:", login.error);
      }
    } catch (e) {
      console.warn("[batch-dispatch] ixc admin login exception:", String(e));
    }



    // Carrega blacklist + protegidos por retenção final + contratos que JÁ
    // receberam outreach nesse bucket (evita reenviar e respeita exclusões).
    // PAGINA o select de outreach — PostgREST corta em 1000 linhas e buckets
    // como atr_ate_7 facilmente ultrapassam (3k+), o que truncava o Set e
    // permitia reenvio do mesmo template para o mesmo contrato.
    const [bl, rf] = await Promise.all([
      loadBlacklist(admin),
      loadRetencaoFinalProtegidos(admin),
    ]);
    const alreadySent = new Set<string>();
    {
      const PAGE = 1000;
      let from = 0;
      while (true) {
        const { data, error } = await admin
          .from("k2cob_outreach")
          .select("ixc_contract_id")
          .eq("bucket_key", bucket)
          .range(from, from + PAGE - 1);
        if (error) {
          console.error(`[batch-dispatch][${bucket}] alreadySent query error:`, error.message);
          break;
        }
        const rows = (data ?? []) as any[];
        for (const r of rows) alreadySent.add(String(r.ixc_contract_id));
        if (rows.length < PAGE) break;
        from += PAGE;
      }
    }
    console.log(`[batch-dispatch][${bucket}] alreadySent set size: ${alreadySent.size}`);


    // Busca candidatos do bucket
    let query = admin
      .from("k2cob_contratos_alvo")
      .select(
        "id, client_name, phone, valor_em_aberto, vencimento_mais_antigo, ixc_client_id, ixc_contract_id, status_label, dias_atraso, data_ativacao",
      )
      .eq("status_label", rule.status)
      .order("dias_atraso", { ascending: false })
      .limit(limit * 5); // sobre-amostra para filtrar blacklist/já enviados

    if (rule.min !== undefined) query = query.gte("dias_atraso", rule.min);
    if (rule.max !== undefined) query = query.lte("dias_atraso", rule.max);

    const { data: candidates, error: candErr } = await query;
    if (candErr) {
      return new Response(JSON.stringify({ error: candErr.message }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const results: any[] = [];
    let sentCount = 0;
    let skipped = 0;

    for (const alvo of (candidates ?? []) as any[]) {
      if (sentCount >= limit) break;
      const contractId = String(alvo.ixc_contract_id ?? "");
      const rawPhone = String(alvo.phone ?? "").replace(/\D/g, "");
      const phoneE164 = normalizeBlacklistPhone(rawPhone);

      if (!rawPhone) { skipped++; results.push({ contractId, skipped: "no_phone" }); continue; }
      if (alreadySent.has(contractId)) { skipped++; results.push({ contractId, skipped: "already_sent" }); continue; }
      if (
        bl.has({
          phone: phoneE164,
          clientId: alvo.ixc_client_id,
          contractId,
        })
      ) {
        skipped++; results.push({ contractId, skipped: "blacklist" }); continue;
      }
      if (
        rf.has({
          phone: phoneE164,
          clientId: alvo.ixc_client_id,
          contractId,
        })
      ) {
        skipped++; results.push({ contractId, skipped: "retencao_final" }); continue;
      }

      const templateName = pickTemplate(bucket, Number(alvo.dias_atraso ?? 0), alvo.data_ativacao);
      if (!templateName || !ALLOWED_TEMPLATES.has(templateName)) {
        skipped++; results.push({ contractId, skipped: "no_template" }); continue;
      }

      const phone = phoneE164.startsWith("55") ? phoneE164 : `55${phoneE164}`;
      const vars = [
        firstName(alvo.client_name),
        brl(alvo.valor_em_aberto),
        formatDateBR(alvo.vencimento_mais_antigo as unknown as string),
      ];

      if (dryRun) {
        results.push({ contractId, phone, template: templateName, vars, dry_run: true });
        sentCount++;
        continue;
      }

      const result = await sendTemplate({
        creds: creds!,
        phone,
        templateName,
        language: "pt_BR",
        variables: vars,
      });

      if (!result.ok) {
        results.push({ contractId, phone, template: templateName, ok: false, error: result.error });
        continue;
      }

      sentCount++;
      const preview = renderTemplatePreview(templateName, vars);

      // Persiste conversa + mensagem + outreach (mesmo padrão do test-dispatch)
      try {
        let conversationId: string | null = null;
        const { data: existing } = await admin
          .from("k2cob_conversations")
          .select("id")
          .eq("phone", phone)
          .neq("status", "encerrada")
          .order("last_message_at", { ascending: false, nullsFirst: false })
          .limit(1)
          .maybeSingle();

        if (existing?.id) {
          conversationId = (existing as any).id;
        } else {
          const { data: created } = await admin
            .from("k2cob_conversations")
            .insert({
              phone,
              ixc_client_id: alvo.ixc_client_id ?? null,
              ixc_contract_id: contractId,
              client_name: alvo.client_name ?? null,
              // Dispatched conversations stay DORMANT (encerrada) and só entram
              // na fila do agente (status=aguardando) quando o cliente responde.
              status: "encerrada",
              last_message_at: new Date().toISOString(),
              unread_count: 0,
              origem: "disparo_template",
            })
            .select("id").maybeSingle();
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
            .select("id").maybeSingle();
          messageId = (ins as any)?.id ?? null;

          await admin
            .from("k2cob_conversations")
            .update({ last_message_at: new Date().toISOString() })
            .eq("id", conversationId);
        }

        const { error: outreachErr } = await admin.from("k2cob_outreach").insert({
          ixc_contract_id: contractId,
          ixc_client_id: String(alvo.ixc_client_id ?? ""),
          conversation_id: conversationId,
          message_id: messageId,
          wa_message_id: result.messageId ?? null,
          bucket_key: bucket,
          status_label_at_send: alvo.status_label,
          dias_atraso_at_send: Number(alvo.dias_atraso ?? 0),
        });
        if (outreachErr) {
          console.warn("[k2cob-batch-dispatch] outreach insert error:", outreachErr.message);
        }

        alreadySent.add(contractId);

        // Pré-gera PIX (copia-e-cola) no IXC e cacheia em k2cob_contratos_alvo.
        // Serializado (await) e reusando o mesmo cookie de sessão admin — o IXC
        // só aceita 1 sessão ativa por usuário, então logins paralelos derrubam
        // uns aos outros ("Sua sessão foi finalizada").
        const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") || "";
        if (IXC_TOKEN) {
          try {
            await prepareAndCachePix(admin, {
              apiToken: IXC_TOKEN,
              alvoId: String(alvo.id),
              contractId,
              sessionCookie: ixcSessionCookie,
            });
          } catch (e) {
            console.warn("[k2cob-batch-dispatch] prepare pix failed:", String(e));
          }
        }

        // Não marca human_handoff aqui — somente quando o cliente responder.


        results.push({
          contractId, phone, template: templateName, ok: true, messageId: result.messageId,
          conversation_id: conversationId,
        });
      } catch (e) {
        console.warn("[k2cob-batch-dispatch] persist failed:", String(e));
        results.push({ contractId, phone, template: templateName, ok: true, persist_error: String(e) });
      }
    }

    return new Response(
      JSON.stringify({
        ok: true,
        bucket,
        requested: limit,
        sent: sentCount,
        skipped,
        results,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("[k2cob-batch-dispatch] error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
