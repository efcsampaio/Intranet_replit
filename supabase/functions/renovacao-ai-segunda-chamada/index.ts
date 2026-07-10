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
import { botDispatchGuard } from "../_shared/business-hours.ts";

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

    if (!dry_run) {
      const _botGuard = botDispatchGuard(body, corsHeaders);
      if (_botGuard) return _botGuard;
    }

    // pilot_run_id opcional; default = todo o mailing (null)
    const pilot_run_id: string | null = body.pilot_run_id === undefined ? null : body.pilot_run_id;
    const only_phones: string[] | null = Array.isArray(body.only_phones) ? body.only_phones : null;
    const limit: number = Math.min(Number(body.limit ?? 60), 400);
    const min_hours: number = Number(body.min_hours ?? 24);
    const max_hours: number = Number(body.max_hours ?? 168); // 7 dias

    // Respeita janela de meta (WhatsApp Cloud): 9h–18h SP em dias úteis.
    // Aceita override via body.force_window=true (execução manual).
    const force_window: boolean = body.force_window === true;
    const nowSp = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
    const hourSp = nowSp.getHours();
    const dowSp = nowSp.getDay(); // 0=dom
    const inWindow = dowSp >= 1 && dowSp <= 5 && hourSp >= 9 && hourSp < 18;
    if (!force_window && !inWindow) {
      return new Response(JSON.stringify({
        ok: true, skipped: "outside_meta_window", hour_sp: hourSp, dow_sp: dowSp,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const cutoffMax = new Date(Date.now() - min_hours * 3600 * 1000).toISOString();
    const cutoffMin = new Date(Date.now() - max_hours * 3600 * 1000).toISOString();

    // Carrega outreach dentro da janela [max_hours..min_hours] atrás (mais recente primeiro).
    // Filtra apenas 1ª chamada — sem isso, rows de 2ª chamada dominam o cap de 1000
    // do PostgREST e escondem os candidatos elegíveis (bug diagnosticado em 08/07/2026,
    // relatório mostrava fila de 508 mas função só encontrava 1 candidato).
    let query = admin
      .from("renovacao_outreach")
      .select("phone, renovacao_id, ixc_cliente_id, ixc_contrato_id, sent_at, metadata, contratos_renovacao(cliente_nome, status_negociacao, data_renovacao_ixc, data_renovacao_efetiva)")
      .eq("template_name", "renovacao_presente_mega_v1")
      .lte("sent_at", cutoffMax)
      .gte("sent_at", cutoffMin)
      .order("sent_at", { ascending: false });
    if (pilot_run_id) query = query.eq("metadata->>pilot_run_id", pilot_run_id);
    if (only_phones && only_phones.length) query = query.in("phone", only_phones);
    const { data: outreach, error: oerr } = await query.limit(3000);
    if (oerr) throw oerr;

    // Descobre quem JÁ recebeu segunda chamada (para não repetir)
    const phonesAll = Array.from(new Set((outreach || []).map((r: any) => sanitizePhone(r.phone || "")).filter(Boolean)));
    const alreadySecond = new Set<string>();
    if (phonesAll.length) {
      const { data: prevSecond } = await admin
        .from("renovacao_outreach")
        .select("phone, metadata")
        .in("phone", phonesAll)
        .eq("metadata->>kind", "segunda_chamada")
        .limit(5000);
      for (const r of prevSecond || []) alreadySecond.add(sanitizePhone((r as any).phone || ""));
    }

    const RENOVADO_STATUSES = new Set(["renovado", "renovado_ia", "encerrado", "cancelado", "perdido"]);
    const CANCELADO_INTERNET = new Set(["D", "I", "C", "CN"]); // cortado/inativo
    const todayStr = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }))
      .toISOString().slice(0, 10);

    const seen = new Set<string>();
    const preCandidates: any[] = [];
    for (const row of outreach || []) {
      const phone = sanitizePhone(row.phone || "");
      if (!phone || seen.has(phone)) continue;
      seen.add(phone);
      if (alreadySecond.has(phone)) continue; // já recebeu segunda chamada
      const contrato: any = (row as any).contratos_renovacao ?? {};
      const statusNeg = String(contrato.status_negociacao ?? "").toLowerCase();
      if (RENOVADO_STATUSES.has(statusNeg)) continue;
      if (contrato.data_renovacao_ixc && String(contrato.data_renovacao_ixc) >= todayStr) continue;
      // data_renovacao_efetiva armazena a ÚLTIMA renovação histórica do contrato
      // (nem sempre a atual). Só bloqueia se a renovação ocorreu APÓS a 1ª chamada
      // — aí é sinal de que o cliente já renovou este ciclo.
      const sent1aDate = String(row.sent_at || "").slice(0, 10);
      if (contrato.data_renovacao_efetiva && sent1aDate
          && String(contrato.data_renovacao_efetiva) >= sent1aDate) continue;
      const meta: any = (row as any).metadata ?? {};
      if (meta.kind === "segunda_chamada") continue;
      if (only_phones && !only_phones.includes(phone) && !only_phones.includes(row.phone)) continue;
      preCandidates.push({
        phone,
        renovacao_id: row.renovacao_id,
        ixc_cliente_id: row.ixc_cliente_id,
        ixc_contrato_id: row.ixc_contrato_id,
        cliente_nome: contrato.cliente_nome,
        sent_at_1a: row.sent_at,
      });
      if (preCandidates.length >= limit * 2) break;
    }

    // ---- Pré-checagem defensiva: re-consulta contratos_renovacao pelos
    // ixc_contrato_id dos candidatos e descarta quem já renovou/cancelou
    // (protege contra join stale — bug detectado 10/07: 35 clientes já
    // renovados receberam 2ª chamada mesmo assim).
    const contratoIds = Array.from(new Set(preCandidates.map((c) => c.ixc_contrato_id).filter(Boolean)));
    const sent1aByCid = new Map<string, string>();
    for (const c of preCandidates) {
      const cid = String(c.ixc_contrato_id ?? "");
      if (cid && c.sent_at_1a) sent1aByCid.set(cid, String(c.sent_at_1a).slice(0, 10));
    }
    const bloqueados = new Set<string>();
    const nomesFresh = new Map<string, string>();
    const CHUNK = 300;
    for (let i = 0; i < contratoIds.length; i += CHUNK) {
      const slice = contratoIds.slice(i, i + CHUNK);
      const { data: frescos } = await admin
        .from("contratos_renovacao")
        .select("ixc_contrato_id, cliente_nome, status_negociacao, status_internet, status_contrato, data_renovacao_ixc, data_renovacao_efetiva")
        .in("ixc_contrato_id", slice);
      for (const r of (frescos ?? []) as any[]) {
        const cid = String(r.ixc_contrato_id);
        if (r.cliente_nome) nomesFresh.set(cid, r.cliente_nome);
        const st = String(r.status_negociacao ?? "").toLowerCase();
        if (RENOVADO_STATUSES.has(st)) { bloqueados.add(cid); continue; }
        // data_renovacao_efetiva = última renovação histórica; só bloqueia se
        // ocorreu APÓS a 1ª chamada (indica que o cliente renovou este ciclo).
        const sent1a = sent1aByCid.get(cid);
        if (r.data_renovacao_efetiva && sent1a
            && String(r.data_renovacao_efetiva) >= sent1a) { bloqueados.add(cid); continue; }
        if (r.data_renovacao_ixc && String(r.data_renovacao_ixc) >= todayStr) { bloqueados.add(cid); continue; }
        if (r.status_internet && CANCELADO_INTERNET.has(String(r.status_internet).toUpperCase())) { bloqueados.add(cid); continue; }
        if (r.status_contrato && !["A", "I", "N"].includes(String(r.status_contrato).toUpperCase())) { bloqueados.add(cid); continue; }
      }
    }

    const candidates: any[] = [];
    for (const c of preCandidates) {
      if (candidates.length >= limit) break;
      const cid = String(c.ixc_contrato_id ?? "");
      if (cid && bloqueados.has(cid)) continue;
      candidates.push({ ...c, cliente_nome: nomesFresh.get(cid) ?? c.cliente_nome });
    }
    const preFiltrados = preCandidates.length - candidates.length;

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
      pre_filtrados_ja_renovaram: preFiltrados,
      sent, failed, blocked, dry_run, results,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e: any) {
    console.error("[renovacao-ai-segunda-chamada]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
