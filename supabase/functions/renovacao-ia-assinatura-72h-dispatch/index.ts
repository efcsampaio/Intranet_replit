// renovacao-ia-assinatura-72h-dispatch
// Cron/manual: dispara o template Meta "renov_ia_assinatura_72h" para clientes
// que ficaram em Aguardando Assinatura (status_internet='AA') há 72h+ após a
// primeira abordagem da Cecília e ainda não assinaram.
//
// Regras:
//  - status_internet = 'AA' e status_contrato ∈ ('A','N')
//  - Existe outreach da Renov_IA com sent_at ≤ (agora - 72h)
//  - Não está em cooldown (renovacao_cooldown_until > now) e não recusou
//  - Reenvio: intervalo mínimo de 5 dias entre reminders, máx 3 tentativas
//  - Janela horária: 08:00–20:00 America/Sao_Paulo, seg-sáb (dom pausa)
//  - Filial (opcional) via body.filiais: ["1","9","11"]
//
// POST { dry_run?, force?, limit?, only_phones?, filiais?, template_name?, language? }

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendTemplate, sanitizePhone, firstName } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const DEFAULT_TEMPLATE = Deno.env.get("RENOVACAO_ASSINATURA_72H_TEMPLATE") || "renov_ia_assinatura_72h";
const DEFAULT_LANG = Deno.env.get("RENOVACAO_ASSINATURA_72H_LANG") || "pt_BR";
const MAX_REMINDERS = 3;
const MIN_GAP_DAYS = 5;
const SUPERVISOR_PHONE = Deno.env.get("RENOVACAO_AI_SUPERVISOR_PHONE") || "5511981969605";

function nowInSP() {
  const s = new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" });
  const d = new Date(s);
  return { hour: d.getHours(), dow: d.getDay() };
}
function insideBusinessWindow(): boolean {
  const { hour, dow } = nowInSP();
  if (dow === 0) return false;
  return hour >= 8 && hour < 20;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const creds = getCloudCredentials();

    const body = await req.json().catch(() => ({}));
    const dry_run: boolean = body.dry_run === true;
    const force: boolean = body.force === true;
    const limit: number = Math.min(Math.max(Number(body.limit ?? 80), 1), 500);
    const only_phones: string[] | null = Array.isArray(body.only_phones) ? body.only_phones : null;
    const filiais: string[] | null = Array.isArray(body.filiais) ? body.filiais.map(String) : null;
    const templateName: string = String(body.template_name || DEFAULT_TEMPLATE);
    const language: string = String(body.language || DEFAULT_LANG);

    if (!force && !insideBusinessWindow()) {
      return new Response(JSON.stringify({ ok: true, skipped: "fora_do_horario_comercial" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    if (!creds && !dry_run) {
      return new Response(JSON.stringify({ error: "whatsapp_cloud_missing" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // 1) Cohort AA
    const gapCutoffIso = new Date(Date.now() - MIN_GAP_DAYS * 86_400_000).toISOString();
    // Filtros defensivos:
    //  - status_internet='AA' vem do IXC e pode estar desatualizado (o sync roda a cada X min).
    //    Se o cliente já assinou mas o sync ainda não trouxe o novo status, ele bate como AA
    //    e recebe o nudge de novo — foi o bug reportado (LECE 47998, LEILA 49786 em 14/07/2026).
    //  - Adicionamos: data_renovacao_efetiva IS NULL AND status_negociacao != 'renovado'
    //    para não reimpactar quem já renovou (mesmo que o IXC ainda diga AA).
    let q = admin
      .from("contratos_renovacao")
      .select("id, ixc_contrato_id, cliente_nome, cliente_telefone, data_assinatura, status_negociacao, renovacao_cooldown_until, assinatura_recusada_at, assinatura_reminder_sent_at, assinatura_reminder_count, data_renovacao_efetiva, raw_ixc")
      .eq("status_internet", "AA")
      .in("status_contrato", ["A", "N"])
      .is("assinatura_recusada_at", null)
      .is("data_renovacao_efetiva", null)
      .neq("status_negociacao", "renovado")
      .or(`assinatura_reminder_count.is.null,assinatura_reminder_count.lt.${MAX_REMINDERS}`)
      .or(`assinatura_reminder_sent_at.is.null,assinatura_reminder_sent_at.lt.${gapCutoffIso}`)
      .limit(2000);
    const { data: cohort, error: cohortErr } = await q;
    if (cohortErr) throw cohortErr;

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    // 2) Fetch primeira outreach (mais antiga) por ixc_contrato_id — para saber quem tem 72h+
    const ids = (cohort || []).map((c: any) => String(c.ixc_contrato_id)).filter(Boolean);
    const firstSentAtByContrato = new Map<string, string>();
    const CHUNK = 200;
    for (let i = 0; i < ids.length; i += CHUNK) {
      const slice = ids.slice(i, i + CHUNK);
      const { data } = await admin
        .from("renovacao_outreach")
        .select("ixc_contrato_id, sent_at")
        .in("ixc_contrato_id", slice)
        .not("sent_at", "is", null)
        .order("sent_at", { ascending: true });
      for (const r of data || []) {
        const cid = String((r as any).ixc_contrato_id);
        if (!firstSentAtByContrato.has(cid)) firstSentAtByContrato.set(cid, (r as any).sent_at);
      }
    }

    // Ordena cohort pelos MAIS ANTIGOS (primeira outreach mais antiga primeiro).
    // Quem não tem outreach vai pro fim.
    (cohort as any[])?.sort((a, b) => {
      const ka = firstSentAtByContrato.get(String(a.ixc_contrato_id)) || "9999";
      const kb = firstSentAtByContrato.get(String(b.ixc_contrato_id)) || "9999";
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });

    // Dedupe por telefone: telefones que já receberam o template nos últimos MIN_GAP_DAYS
    // ficam bloqueados mesmo com force=true (evita disparo múltiplo quando o mesmo número
    // tem vários contratos AA ou quando o operador re-executa a função em lote).
    const phoneGapCutoffIso = new Date(nowMs - MIN_GAP_DAYS * 86_400_000).toISOString();
    const recentPhones = new Set<string>();
    {
      const phoneList = Array.from(new Set(
        (cohort || [])
          .map((c: any) => String(c.cliente_telefone || "").replace(/\D/g, "").slice(-11))
          .filter(Boolean)
      ));
      for (let i = 0; i < phoneList.length; i += 200) {
        const slice = phoneList.slice(i, i + 200);
        const orExpr = slice.map((p) => `phone.ilike.%${p}`).join(",");
        const { data } = await admin
          .from("renovacao_outreach")
          .select("phone")
          .eq("template_name", templateName)
          .gte("sent_at", phoneGapCutoffIso)
          .or(orExpr);
        for (const r of data || []) {
          const k = String((r as any).phone || "").replace(/\D/g, "").slice(-11);
          if (k) recentPhones.add(k);
        }
      }
    }
    // Telefones já enviados NESTE batch (dedup intra-execução)
    const sentPhonesThisRun = new Set<string>();

    const results: any[] = [];
    let sent = 0, dry = 0, processed = 0;

    for (const c of cohort || []) {
      if (processed >= limit) { results.push({ status: "limit_batch_reached" }); break; }
      processed++;

      const cid = String((c as any).ixc_contrato_id || "");
      const raw = (c as any).raw_ixc || {};
      // filial opcional
      if (filiais && filiais.length) {
        const idFilial = String(raw.id_filial ?? "");
        if (!filiais.includes(idFilial)) { results.push({ contrato: cid, status: "skip_filial" }); continue; }
      }

      // cooldown
      if ((c as any).renovacao_cooldown_until && new Date((c as any).renovacao_cooldown_until).getTime() > nowMs) {
        results.push({ contrato: cid, status: "em_cooldown" }); continue;
      }

      // 72h+ desde primeira outreach
      const firstAt = firstSentAtByContrato.get(cid);
      if (!firstAt) { results.push({ contrato: cid, status: "sem_outreach_renov_ia" }); continue; }
      const hoursSinceFirst = (nowMs - new Date(firstAt).getTime()) / 3_600_000;
      if (!force && hoursSinceFirst < 72) {
        results.push({ contrato: cid, status: "menos_de_72h", hours: hoursSinceFirst.toFixed(1) });
        continue;
      }

      // cadência entre reminders
      const count = Number((c as any).assinatura_reminder_count || 0);
      if (count >= MAX_REMINDERS) { results.push({ contrato: cid, status: "max_reminders" }); continue; }
      const lastReminder = (c as any).assinatura_reminder_sent_at;
      if (!force && lastReminder) {
        const daysGap = (nowMs - new Date(lastReminder).getTime()) / 86_400_000;
        if (daysGap < MIN_GAP_DAYS) {
          results.push({ contrato: cid, status: "cadencia_curta", days: daysGap.toFixed(1) });
          continue;
        }
      }

      const phoneRaw = String((c as any).cliente_telefone || "").replace(/\D/g, "");
      if (!phoneRaw) { results.push({ contrato: cid, status: "sem_telefone" }); continue; }
      const digits11 = phoneRaw.slice(-11);
      const phone = sanitizePhone(digits11);
      if (only_phones && !only_phones.some((p) => phone.endsWith(p.slice(-11)))) continue;

      // Dedup por telefone (mesmo com force): evita reenvio quando outro contrato do mesmo
      // número já disparou nos últimos MIN_GAP_DAYS ou neste mesmo batch.
      if (recentPhones.has(digits11)) {
        results.push({ contrato: cid, phone, status: "phone_dedupe_recent" });
        continue;
      }
      if (sentPhonesThisRun.has(digits11)) {
        results.push({ contrato: cid, phone, status: "phone_dedupe_batch" });
        continue;
      }

      const nome = firstName((c as any).cliente_nome) || "tudo bem";

      if (dry_run) {
        results.push({ contrato: cid, phone, status: "dry_run", nome, count: count + 1 });
        dry++;
        continue;
      }

      const res = await sendTemplate({
        creds: creds!, phone, templateName, language,
        // Template Meta usa {{1}} = primeiro nome do cliente
        variables: [nome],
      });

      if (!res.ok) {
        results.push({ contrato: cid, phone, status: "send_error", error: res.error, response: res.response });
        continue;
      }

      await admin.from("contratos_renovacao").update({
        assinatura_reminder_sent_at: nowIso,
        assinatura_reminder_count: count + 1,
        ultimo_contato_at: nowIso,
      }).eq("id", (c as any).id);
      sentPhonesThisRun.add(digits11);

      // Log em renovacao_outreach para rastreabilidade
      try {
        await admin.from("renovacao_outreach").insert({
          ixc_contrato_id: cid,
          renovacao_id: (c as any).id,
          phone,
          persona: "cecilia",
          template_name: templateName,
          status: "sent",
          sent_at: nowIso,
          metadata: { kind: "assinatura_72h", tentativa: count + 1 },
        });
      } catch (_) { /* ignore log failure */ }


      sent++;
      results.push({ contrato: cid, phone, status: "sent", tentativa: count + 1 });
    }

    // Resumo pro supervisor
    if (!dry_run && sent > 0 && creds) {
      try {
        await fetch(`https://graph.facebook.com/v21.0/${creds.phoneNumberId}/messages`, {
          method: "POST",
          headers: { Authorization: `Bearer ${creds.accessToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            messaging_product: "whatsapp", to: SUPERVISOR_PHONE, type: "text",
            text: { body: `[Renov_IA · Assinatura 72h+] ✉️ ${sent} templates enviados (cohort ${(cohort||[]).length}).` },
          }),
        });
      } catch {}
    }

    return new Response(JSON.stringify({
      ok: true, cohort_size: (cohort || []).length, processed, sent, dry_run: dry, results,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e: any) {
    console.error("[renovacao-ia-assinatura-72h-dispatch]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
