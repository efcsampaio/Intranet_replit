// renovacao-ia-assinatura-72h-revert-sweep
// Varre a base AA da Renov_IA e reverte no IXC o plano de clientes que:
//   (a) recusaram o presente (assinatura_recusada_at NOT NULL), OU
//   (b) esgotaram a régua (assinatura_reminder_count >= 3 e último lembrete
//       há mais de MIN_DAYS_AFTER_LAST dias sem interação/assinatura).
//
// Só reverte quando raw_ixc.prepare_contract.before mostra plano DIFERENTE do
// provisionado (id_vd_contrato original != atual). Ignora quem já foi
// revertido (plano_revertido_at NOT NULL).
//
// Chama internamente renovacao-ixc-revert-contract (que faz o PUT no IXC e
// grava plano_revertido_at). Rodar 1x/dia via cron.
//
// POST { dry_run?, limit?, min_days_after_last?, only_reason?, notify? }

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPERVISOR_PHONE = Deno.env.get("RENOVACAO_AI_SUPERVISOR_PHONE") || "5511981969605";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const body = await req.json().catch(() => ({}));
    const dryRun: boolean = body.dry_run === true;
    const limit: number = Math.min(Math.max(Number(body.limit ?? 200), 1), 1000);
    const minDaysAfterLast: number = Number(body.min_days_after_last ?? 2); // dias após último lembrete p/ considerar esgotado
    const onlyReason: string | null = body.only_reason || null; // 'recusou' | 'esgotado' | null (ambos)
    const notify: boolean = body.notify !== false;

    // Cohort: AA ativo, tem snapshot before, ainda não revertido
    const { data: cohort, error } = await admin
      .from("contratos_renovacao")
      .select("id, ixc_contrato_id, cliente_nome, cliente_telefone, plano_nome, assinatura_recusada_at, assinatura_reminder_count, assinatura_reminder_sent_at, raw_ixc")
      .eq("status_internet", "AA")
      .in("status_contrato", ["A", "N"])
      .is("plano_revertido_at", null)
      .limit(2000);
    if (error) throw error;

    const nowMs = Date.now();
    const results: any[] = [];
    let revertCount = 0, skipSemMudanca = 0, errCount = 0, processed = 0;

    const invokeUrl = `${SUPABASE_URL}/functions/v1/renovacao-ixc-revert-contract`;

    for (const c of cohort || []) {
      if (processed >= limit) { results.push({ status: "limit_batch_reached" }); break; }
      const before = (c as any).raw_ixc?.prepare_contract?.before;
      if (!before?.id_vd_contrato) continue;

      const changes = (c as any).raw_ixc?.prepare_contract?.changes;
      const idOrig = String(before.id_vd_contrato || "");
      const idNovo = String(changes?.id_vd_contrato || "");
      if (!idOrig || idOrig === idNovo) { skipSemMudanca++; continue; }

      // Classifica motivo
      const recusou = !!(c as any).assinatura_recusada_at;
      const count = Number((c as any).assinatura_reminder_count || 0);
      const lastReminder = (c as any).assinatura_reminder_sent_at;
      const daysSinceLast = lastReminder ? (nowMs - new Date(lastReminder).getTime()) / 86_400_000 : 999;
      const esgotado = count >= 3 && daysSinceLast >= minDaysAfterLast;

      let reason: string | null = null;
      if (recusou) reason = "cliente_recusou_presente";
      else if (esgotado) reason = "esgotou_lembretes_sem_assinar";
      if (!reason) continue;
      if (onlyReason === "recusou" && reason !== "cliente_recusou_presente") continue;
      if (onlyReason === "esgotado" && reason !== "esgotou_lembretes_sem_assinar") continue;

      processed++;
      const cid = String((c as any).ixc_contrato_id);

      if (dryRun) {
        results.push({
          contrato: cid, nome: (c as any).cliente_nome, plano_atual: (c as any).plano_nome,
          id_original: idOrig, id_provisionado: idNovo, motivo: reason,
          reminder_count: count, dias_desde_ultimo: Number(daysSinceLast.toFixed(1)),
          status: "dry_run",
        });
        continue;
      }

      try {
        const r = await fetch(invokeUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${SERVICE_ROLE}` },
          body: JSON.stringify({ ixc_contrato_id: cid, reason }),
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j?.ok) {
          revertCount++;
          results.push({ contrato: cid, status: "revertido", motivo: reason, changes: j.changes });
        } else {
          errCount++;
          results.push({ contrato: cid, status: "erro_revert", motivo: reason, response: j });
        }
      } catch (e: any) {
        errCount++;
        results.push({ contrato: cid, status: "exception", error: e?.message });
      }
    }

    // Notifica supervisor
    if (!dryRun && notify && (revertCount > 0 || errCount > 0)) {
      try {
        const accessToken = Deno.env.get("WHATSAPP_CLOUD_ACCESS_TOKEN");
        const phoneNumberId = Deno.env.get("WHATSAPP_CLOUD_PHONE_NUMBER_ID");
        if (accessToken && phoneNumberId) {
          const msg = `[Renov_IA · Reversão sweep] ↩️ ${revertCount} contratos revertidos ao plano de origem, ${errCount} erros. (cohort ${(cohort||[]).length}, processados ${processed})`;
          await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
            method: "POST",
            headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              messaging_product: "whatsapp", to: SUPERVISOR_PHONE, type: "text",
              text: { body: msg },
            }),
          });
        }
      } catch {}
    }

    return new Response(JSON.stringify({
      ok: true, cohort_size: (cohort || []).length, processed,
      revertidos: revertCount, erros: errCount, skip_sem_mudanca: skipSemMudanca,
      dry_run: dryRun, min_days_after_last: minDaysAfterLast,
      results: results.slice(0, 200),
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e: any) {
    console.error("[renovacao-ia-assinatura-72h-revert-sweep]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
