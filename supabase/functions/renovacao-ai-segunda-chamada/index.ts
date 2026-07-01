// renovacao-ai-segunda-chamada
// Reativa os 50 clientes do piloto Renov_IA do dia 27/06 que estão fora da
// janela de 24h via template HSM aprovado `renovacao_segunda_chamada_v1`.
//
// POST {
//   dry_run?: boolean,
//   pilot_run_id?: string,   // default: 6ea40d33-... (27/06)
//   only_phones?: string[],
//   limit?: number,
// }

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendTemplate, sanitizePhone } from "../_shared/whatsapp-cloud.ts";
import { checkOutbound, logOutbound } from "../_shared/outbound-guard.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const DEFAULT_RUN_ID = "6ea40d33-e267-43c1-868d-266bcc68256d"; // piloto 27/06
const TEMPLATE_NAME = "renovacao_segunda_chamada_v1";
const TEMPLATE_LANG = "pt_BR";
const QUEUE_KEY = "renov_ia";
const SUPERVISOR_PHONE = Deno.env.get("RENOVACAO_AI_SUPERVISOR_PHONE") || "5511981969605";

function primeiroNome(nome: string | null | undefined): string {
  if (!nome) return "tudo bem";
  const p = nome.trim().split(/\s+/)[0] || "";
  if (!p) return "tudo bem";
  return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
}

function renderTemplateBody(firstName: string): string {
  return (
    `Oi, ${firstName}! 💙\n\n` +
    `Aqui é a Cecília da K2 Network. Passei pra retomar nosso papo sobre o presente de upgrade que separei pra você 🎁\n\n` +
    `Continua tudo certo: +100 Mega na sua conexão *sem nenhum custo adicional*, só precisamos concluir a renovação do contrato.\n\n` +
    `Posso te ajudar a finalizar agora?`
  );
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ error: "missing_whatsapp_credentials" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const dry_run: boolean = body.dry_run === true;
    const pilot_run_id: string | null = body.pilot_run_id === null ? null : (body.pilot_run_id ?? DEFAULT_RUN_ID);
    const only_phones: string[] | null = Array.isArray(body.only_phones) ? body.only_phones : null;
    const limit: number = Math.min(Number(body.limit ?? 60), 200);

    // Carrega o piloto (último outreach por telefone), excluindo já renovados.
    // Se pilot_run_id vier explicitamente null e only_phones for informado, ignora o filtro de piloto.
    let query = admin
      .from("renovacao_outreach")
      .select("phone, renovacao_id, ixc_cliente_id, ixc_contrato_id, sent_at, contratos_renovacao(cliente_nome, status_negociacao)")
      .order("sent_at", { ascending: false });
    if (pilot_run_id) query = query.eq("metadata->>pilot_run_id", pilot_run_id);
    if (only_phones && only_phones.length) query = query.in("phone", only_phones);
    const { data: outreach, error: oerr } = await query.limit(2000);
    if (oerr) throw oerr;

    const seen = new Set<string>();
    const candidates: any[] = [];
    for (const row of outreach || []) {
      const phone = sanitizePhone(row.phone || "");
      if (!phone || seen.has(phone)) continue;
      seen.add(phone);
      const contrato: any = (row as any).contratos_renovacao ?? {};
      if (contrato.status_negociacao === "renovado") continue;
      if (only_phones && !only_phones.includes(phone) && !only_phones.includes(row.phone)) continue;
      candidates.push({
        phone,
        renovacao_id: row.renovacao_id,
        ixc_cliente_id: row.ixc_cliente_id,
        ixc_contrato_id: row.ixc_contrato_id,
        cliente_nome: contrato.cliente_nome,
      });
      if (candidates.length >= limit) break;
    }

    const results: any[] = [];
    let sent = 0, failed = 0, blocked = 0;

    for (const c of candidates) {
      try {
        const guard = await checkOutbound(admin, {
          phone: c.phone,
          clientId: c.ixc_cliente_id,
          contractId: c.ixc_contrato_id,
          queueKey: QUEUE_KEY,
        });
        if (!guard.allowed) {
          blocked++;
          results.push({ phone: c.phone, status: "blocked", reason: guard.reason });
          continue;
        }

        const firstName = primeiroNome(c.cliente_nome);
        const templateBody = renderTemplateBody(firstName);

        if (dry_run) {
          results.push({ phone: c.phone, status: "dry_run", first_name: firstName });
          continue;
        }

        const r = await sendTemplate({
          creds,
          phone: c.phone,
          templateName: TEMPLATE_NAME,
          language: TEMPLATE_LANG,
          variables: [firstName],
        });

        await admin.from("renovacao_outreach").insert({
          renovacao_id: c.renovacao_id,
          ixc_contrato_id: c.ixc_contrato_id,
          ixc_cliente_id: c.ixc_cliente_id,
          phone: c.phone,
          persona: "Cecilia",
          template_name: TEMPLATE_NAME,
          status: r.ok ? "sent" : "failed",
          failure_category: r.ok ? null : "meta_error",
          failure_reason: r.ok ? null : (r.error ?? "send_failed").slice(0, 500),
          meta_message_id: r.messageId ?? null,
          metadata: { kind: "segunda_chamada", pilot_run_id, queue_key: QUEUE_KEY },
        });

        if (!r.ok) {
          failed++;
          results.push({ phone: c.phone, status: "failed", error: r.error });
          continue;
        }

        sent++;
        await logOutbound(admin, { phone: c.phone, queueKey: QUEUE_KEY, functionName: "renovacao-ai-segunda-chamada" });

        // upsert conversation + log mensagem renderizada
        const nowIso = new Date().toISOString();
        const { data: existing } = await admin
          .from("whatsapp_conversations")
          .select("id")
          .eq("phone", c.phone)
          .order("last_message_at", { ascending: false })
          .limit(1).maybeSingle();
        let convId: string | null = existing?.id ?? null;
        if (convId) {
          await admin.from("whatsapp_conversations")
            .update({ queue_key: QUEUE_KEY, status: "open", last_message_at: nowIso, updated_at: nowIso })
            .eq("id", convId);
        } else {
          const { data: ins } = await admin.from("whatsapp_conversations")
            .insert({ phone: c.phone, queue_key: QUEUE_KEY, status: "open", last_message_at: nowIso })
            .select("id").maybeSingle();
          convId = ins?.id ?? null;
        }
        if (convId) {
          await admin.from("whatsapp_messages").insert({
            conversation_id: convId,
            role: "assistant",
            content: templateBody,
            status: "sent",
            wa_message_id: r.messageId ?? null,
            metadata: {
              source: "renovacao-ai-segunda-chamada",
              template: TEMPLATE_NAME,
              persona: "cecilia",
              pilot_run_id,
            },
          });
        }

        results.push({ phone: c.phone, status: "sent", message_id: r.messageId });
        await new Promise((res) => setTimeout(res, 1200));
      } catch (e: any) {
        failed++;
        results.push({ phone: c.phone, status: "error", error: e?.message ?? String(e) });
      }
    }

    // Relay resumo para supervisor
    if (!dry_run && creds) {
      try {
        const { sendText } = await import("../_shared/whatsapp-cloud.ts");
        await sendText({
          creds,
          phone: SUPERVISOR_PHONE,
          text: `[Renov_IA · Segunda chamada] 📣 Disparo concluído.\n• Enviados: ${sent}\n• Falhas: ${failed}\n• Bloqueados: ${blocked}\n• Total candidatos: ${candidates.length}`,
        });
      } catch (_) { /* noop */ }
    }

    return new Response(JSON.stringify({
      ok: true, pilot_run_id, total_candidates: candidates.length,
      sent, failed, blocked, dry_run, results,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e: any) {
    console.error("[renovacao-ai-segunda-chamada]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
