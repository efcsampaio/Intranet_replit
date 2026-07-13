// k2cob-lembrete-suave-backfill
// Backfill one-shot do template `k2cob_lembrete_suave_d2` para contratos que
// venceram D+1..D+6 e ficaram SEM o disparo porque o snapshot do IXC atrasou
// (o cron k2cob-auto-dispatch-all só envia esse template exatamente em D+1).
//
// Uso:
//   POST { dry_run?: bool, limit?: number (default 300, max 800),
//          min_dias?: number (default 1), max_dias?: number (default 6),
//          cooldown_days?: number (default 15) }
//
// Segurança: reaproveita blacklist, retenção final, optout, cooldown por
// template (k2cob_outreach.template_name) e cache PIX. NÃO envia se já
// existir k2cob_outreach com esse template nos últimos N dias.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  getCloudCredentials,
  sendTemplate,
  renderTemplatePreview,
  firstName,
  formatDateBR,
} from "../_shared/whatsapp-cloud.ts";
import { botDispatchGuard } from "../_shared/business-hours.ts";
import {
  loadBlacklist,
  loadOptouts,
  loadRetencaoFinalProtegidos,
  normalizeBlacklistPhone,
} from "../_shared/blacklist.ts";
import { prepareAndCachePix } from "../_shared/ixc-pix.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const TEMPLATE = "k2cob_lembrete_suave_d2";
const BUCKET_KEY = "atr_ate_7";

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
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const body = await req.json().catch(() => ({} as any));
    const dryRun = !!body?.dry_run;
    const limit = Math.min(Math.max(Number(body?.limit ?? 300), 1), 800);
    const minDias = Math.max(1, Number(body?.min_dias ?? 1));
    const maxDias = Math.min(10, Math.max(minDias, Number(body?.max_dias ?? 6)));
    const cooldownDays = Math.max(1, Number(body?.cooldown_days ?? 15));

    if (!dryRun) {
      const guard = botDispatchGuard(body, corsHeaders);
      if (guard) return guard;
    }

    const creds = getCloudCredentials();
    if (!creds && !dryRun) {
      return new Response(JSON.stringify({ error: "whatsapp_cloud_not_configured" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const [bl, rf, optouts] = await Promise.all([
      loadBlacklist(admin),
      loadRetencaoFinalProtegidos(admin),
      loadOptouts(admin),
    ]);

    // Cooldown por template: contratos que JÁ receberam k2cob_lembrete_suave_d2
    // nos últimos N dias — não reenvia.
    const already = new Set<string>();
    {
      const cutoff = new Date(Date.now() - cooldownDays * 86400_000).toISOString();
      const PAGE = 1000;
      let from = 0;
      while (true) {
        const { data, error } = await admin
          .from("k2cob_outreach")
          .select("ixc_contract_id")
          .eq("template_name", TEMPLATE)
          .gte("sent_at", cutoff)
          .range(from, from + PAGE - 1);
        if (error) { console.error("[backfill] cooldown query error:", error.message); break; }
        const rows = (data ?? []) as any[];
        for (const r of rows) already.add(String(r.ixc_contract_id));
        if (rows.length < PAGE) break;
        from += PAGE;
      }
    }
    console.log(`[backfill] already_sent_${TEMPLATE}: ${already.size} · window=${cooldownDays}d`);

    // Candidatos: em_atraso, dias BETWEEN min..max, valor > 0, com vencimento.
    // Ordena pelos mais antigos primeiro (D+6 primeiro se houver, depois D+3...).
    const { data: candidates, error: candErr } = await admin
      .from("k2cob_contratos_alvo")
      .select("id, client_name, phone, valor_em_aberto, vencimento_mais_antigo, ixc_client_id, ixc_contract_id, status_label, dias_atraso, data_ativacao")
      .eq("status_label", "em_atraso")
      .gt("valor_em_aberto", 0)
      .gte("dias_atraso", minDias)
      .lte("dias_atraso", maxDias)
      .not("vencimento_mais_antigo", "is", null)
      .order("dias_atraso", { ascending: false })
      .limit(Math.min(3000, limit * 4));
    if (candErr) {
      return new Response(JSON.stringify({ error: candErr.message }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let sent = 0, skipped = 0, errors = 0;
    const skippedReasons: Record<string, number> = {};
    const bump = (k: string) => { skippedReasons[k] = (skippedReasons[k] ?? 0) + 1; skipped++; };

    for (const alvo of (candidates ?? []) as any[]) {
      if (sent >= limit) break;
      const contractId = String(alvo.ixc_contract_id ?? "");
      const rawPhone = String(alvo.phone ?? "").replace(/\D/g, "");
      const phoneE164 = normalizeBlacklistPhone(rawPhone);

      if (!rawPhone) { bump("no_phone"); continue; }
      if (already.has(contractId)) { bump("already_sent"); continue; }
      if (bl.has({ phone: phoneE164, clientId: alvo.ixc_client_id, contractId })) { bump("blacklist"); continue; }
      if (rf.has({ phone: phoneE164, clientId: alvo.ixc_client_id, contractId })) { bump("retencao_final"); continue; }
      if (phoneE164 && optouts.has(phoneE164)) { bump("optout"); continue; }

      const phone = phoneE164.startsWith("55") ? phoneE164 : `55${phoneE164}`;
      const nome = (firstName(alvo.client_name) || "").trim() || "cliente";
      const valor = brl(alvo.valor_em_aberto) || "0,00";
      const venc = formatDateBR(alvo.vencimento_mais_antigo as unknown as string) || "recentemente";
      const vars = [nome, valor, venc];

      if (dryRun) {
        sent++;
        continue;
      }

      const result = await sendTemplate({
        creds: creds!, phone, templateName: TEMPLATE, language: "pt_BR", variables: vars,
      });
      if (!result.ok) {
        errors++;
        console.warn(`[backfill] send failed contract=${contractId}:`, result.error);
        continue;
      }
      sent++;
      const preview = renderTemplatePreview(TEMPLATE, vars);

      try {
        // Reaproveita conversa aberta se houver; senão cria encerrada (padrão auto-dispatch).
        let conversationId: string | null = null;
        const { data: existing } = await admin
          .from("k2cob_conversations")
          .select("id").eq("phone", phone).neq("status", "encerrada")
          .order("last_message_at", { ascending: false, nullsFirst: false })
          .limit(1).maybeSingle();
        if (existing?.id) conversationId = (existing as any).id;
        else {
          const { data: created } = await admin
            .from("k2cob_conversations")
            .insert({
              phone,
              ixc_client_id: alvo.ixc_client_id ?? null,
              ixc_contract_id: contractId,
              client_name: alvo.client_name ?? null,
              status: "encerrada",
              last_message_at: new Date().toISOString(),
              unread_count: 0,
              origem: "backfill_suave_d2",
            })
            .select("id").maybeSingle();
          conversationId = (created as any)?.id ?? null;
          if (conversationId) {
            await admin.rpc("k2cob_import_history", {
              _conversation_id: conversationId, _phone: phone,
              _origin: "template_dispatch", _days: 7,
            }).then(() => {}, () => {});
          }
        }

        let messageId: string | null = null;
        if (conversationId) {
          const { data: ins } = await admin.from("k2cob_messages").insert({
            conversation_id: conversationId,
            direction: "outbound",
            body: preview || `[template:${TEMPLATE}]`,
            wa_message_id: result.messageId ?? null,
            wa_status: "sent",
          }).select("id").maybeSingle();
          messageId = (ins as any)?.id ?? null;
          await admin.from("k2cob_conversations")
            .update({ last_message_at: new Date().toISOString() })
            .eq("id", conversationId);
        }

        const { error: outreachErr } = await admin.from("k2cob_outreach").insert({
          ixc_contract_id: contractId,
          ixc_client_id: String(alvo.ixc_client_id ?? ""),
          conversation_id: conversationId,
          message_id: messageId,
          wa_message_id: result.messageId ?? null,
          bucket_key: BUCKET_KEY,
          template_name: TEMPLATE,
          status_label_at_send: alvo.status_label,
          dias_atraso_at_send: Number(alvo.dias_atraso ?? 0),
        });
        if (outreachErr) console.warn("[backfill] outreach insert error:", outreachErr.message);

        already.add(contractId);

        const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") || "";
        if (IXC_TOKEN) {
          prepareAndCachePix(admin, {
            apiToken: IXC_TOKEN, alvoId: String(alvo.id), contractId,
          }).catch((e) => console.warn("[backfill] prepare pix failed:", String(e)));
        }
      } catch (e) {
        console.warn("[backfill] persist failed:", String(e));
      }
    }

    return new Response(JSON.stringify({
      ok: true, template: TEMPLATE, dry_run: dryRun,
      limit, min_dias: minDias, max_dias: maxDias, cooldown_days: cooldownDays,
      candidates: (candidates ?? []).length,
      sent, skipped, errors, skipped_reasons: skippedReasons,
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error("[k2cob-lembrete-suave-backfill] error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
