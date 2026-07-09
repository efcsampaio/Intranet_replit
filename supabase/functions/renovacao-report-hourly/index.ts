// renovacao-report-hourly
// Envia relatório do piloto Renov_IA por WhatsApp (Meta Cloud).
// Modo cron (sem body): última hora + acumulado do dia para todos.
// Modo avulso (body {date:"YYYY-MM-DD", phones?:["..."]}): resumo daquele dia.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText } from "../_shared/whatsapp-cloud.ts";
import { isWithinBusinessHours } from "../_shared/business-hours.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const DESTINATARIOS_DEFAULT = [
  { nome: "Edson",   phone: "5511981969605" },
  { nome: "Cleyton", phone: "5511992497924" },
  { nome: "Danilo",  phone: "5511953571064" },
  { nome: "Janiel",  phone: "5511963611460" },
];

// Range [00:00, 24:00) SP de um dia YYYY-MM-DD, em ISO UTC.
function daySPRange(dateStr?: string): { startISO: string; endISO: string; label: string } {
  let y: number, m: number, d: number;
  if (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    [y, m, d] = dateStr.split("-").map(Number);
    m -= 1;
  } else {
    const sp = new Date(Date.now() - 3 * 3600_000);
    y = sp.getUTCFullYear(); m = sp.getUTCMonth(); d = sp.getUTCDate();
  }
  const start = new Date(Date.UTC(y, m, d, 3, 0, 0));
  const end   = new Date(start.getTime() + 24 * 3600_000);
  const label = `${String(d).padStart(2,"0")}/${String(m+1).padStart(2,"0")}/${y}`;
  return { startISO: start.toISOString(), endISO: end.toISOString(), label };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    let body: any = {};
    try { body = req.method === "POST" ? await req.json() : {}; } catch { /* ignore */ }
    const specificDate: string | undefined = body?.date;
    const overridePhones: string[] | undefined = Array.isArray(body?.phones) ? body.phones : undefined;
    const isAdhoc = !!specificDate;
    const force = body?.force === true;

    // Domingo / fora do horário comercial: não enviar relatório automático (não há disparos).
    if (!isAdhoc && !force && !isWithinBusinessHours()) {
      return new Response(
        JSON.stringify({ ok: true, skipped: "outside_bot_window" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const { startISO: startDayISO, endISO: endDayISO, label: dayLabel } = daySPRange(specificDate);
    const startHourISO = new Date(Date.now() - 3600_000).toISOString();

    // 1) Outreaches do dia
    const { data: outsDia } = await admin
      .from("renovacao_outreach")
      .select("status, template_name, sent_at, phone")
      .gte("sent_at", startDayISO)
      .lt("sent_at", endDayISO)
      .eq("persona", "Cecilia");
    const outsHora = (outsDia ?? []).filter((o: any) => o.sent_at && o.sent_at >= startHourISO);

    const calc = (rows: any[]) => {
      const ok = rows.filter((o: any) => o.status && o.status !== "failed" && o.status !== "pending");
      const primeira = ok.filter((o: any) => o.template_name === "renovacao_presente_mega_v1").length;
      const segunda  = ok.filter((o: any) => o.template_name === "renovacao_segunda_chamada_v1").length;
      const falhas   = rows.filter((o: any) => o.status === "failed").length;
      return { ok, primeira, segunda, falhas, total: primeira + segunda };
    };
    const dia = calc(outsDia ?? []);
    const hora = calc(outsHora);

    // 2) Interações na fila renov_ia
    const computeInter = async (ok: any[], sinceISO: string, untilISO?: string) => {
      const phones = Array.from(new Set(ok.map((o: any) => o.phone))).filter(Boolean);
      if (!phones.length) return 0;
      const { data: convs } = await admin
        .from("whatsapp_conversations")
        .select("id, phone")
        .in("phone", phones)
        .eq("queue_key", "renov_ia");
      const convIds = (convs ?? []).map((c: any) => c.id);
      if (!convIds.length) return 0;
      let q = admin
        .from("whatsapp_messages")
        .select("conversation_id")
        .in("conversation_id", convIds)
        .in("role", ["user", "client"])
        .gte("created_at", sinceISO);
      if (untilISO) q = q.lt("created_at", untilISO);
      const { data: msgs } = await q;
      return new Set((msgs ?? []).map((m: any) => m.conversation_id)).size;
    };
    const interDia  = await computeInter(dia.ok, startDayISO, endDayISO);
    const interHora = isAdhoc ? 0 : await computeInter(hora.ok, startHourISO);

    // 2.1) Reengajamentos da Cecília: mensagens do bot marcadas como
    // nudge/reengaj/followup na janela — aproveitamento da janela 24h da Meta.
    const REENGAJ_KINDS = [
      "renovacao_ai_reengajamento",
      "renovacao_ai_aguardando_assinatura_nudge",
      "renovacao_ai_pre_assinatura_nudge",
      "renovacao_ai_followup_contrato",
    ];
    const countReengaj = async (sinceISO: string, untilISO?: string) => {
      let total = 0;
      for (const kind of REENGAJ_KINDS) {
        let q = admin
          .from("whatsapp_messages")
          .select("id", { count: "exact", head: true })
          .eq("role", "assistant")
          .contains("metadata", { kind })
          .gte("created_at", sinceISO);
        if (untilISO) q = q.lt("created_at", untilISO);
        const { count } = await q;
        total += count ?? 0;
      }
      return total;
    };

    const reengajDia  = await countReengaj(startDayISO, endDayISO);
    const reengajHora = isAdhoc ? 0 : await countReengaj(startHourISO);


    // 3) Renovações confirmadas — MESMA fonte do card Renov_IA/IXC:
    // chama a edge function renovacao-count-ixc (dashboard "Evolução de contratos").
    const dayDateSP = startDayISO.slice(0, 10);
    let renovDia = 0;
    try {
      const r = await admin.functions.invoke("renovacao-count-ixc", {
        body: { data_ini: dayDateSP, data_fim: dayDateSP },
      });
      const d: any = r.data ?? {};
      renovDia = Number(d.periodo ?? d.hoje ?? 0) || 0;
    } catch (e) {
      console.error("[renovacao-report-hourly] count-ixc fail", e);
    }
    // IXC não tem granularidade horária; usamos updated_at local como proxy da última hora.
    let renovHora = 0;
    if (!isAdhoc) {
      const { data: renovsHora } = await admin
        .from("contratos_renovacao")
        .select("ixc_contrato_id, updated_at")
        .eq("status_negociacao", "renovado")
        .eq("status_internet", "A")
        .in("status_contrato", ["A", "I", "N"])
        .gte("updated_at", startHourISO)
        .limit(2000);
      renovHora = new Set(((renovsHora as any[]) ?? []).map((r) => String(r.ixc_contrato_id || "").trim()).filter(Boolean)).size;
    }

    // 4) Pool elegível restante (virgens) — mesmos planos do cron bulk-pilot
    // (renovacao-bulk-pilot-auto-hourly): 400 MEGAS, 400 MEGAS PLUS,
    // 200 MEGAS PLUS, 200 MEGAS.
    const hojeISO = new Date().toISOString().slice(0, 10);
    const PLANOS_PILOTO = ["400 MEGAS", "400 MEGAS PLUS", "200 MEGAS PLUS", "200 MEGAS"];
    const virgensPorPlano: Record<string, number> = {};
    let virgens = 0;
    for (const plano of PLANOS_PILOTO) {
      const { count } = await admin
        .from("contratos_renovacao")
        .select("id", { count: "exact", head: true })
        .eq("plano_nome", plano)
        .eq("status_negociacao", "pendente")
        .eq("status_contrato", "A")
        .eq("status_internet", "A")
        .lte("data_expiracao", hojeISO)
        .is("ultimo_contato_at", null);
      virgensPorPlano[plano] = count ?? 0;
      virgens += count ?? 0;
    }
    const virgensBreak = PLANOS_PILOTO
      .filter((p) => virgensPorPlano[p] > 0)
      .map((p) => `${p.replace(" MEGAS", "MB")}: ${virgensPorPlano[p]}`)
      .join(" · ") || "0";

    // 4.1) Fila restante para 2ª chamada: outreach de 1ª chamada com sent_at
    // entre 24h e 7d atrás, sem interação, ainda pendente. Espelha a regra
    // do renovacao-ai-segunda-chamada (mem://features/renovacao-ia-bases).
    const now = Date.now();
    const fila2aFimISO = new Date(now - 24 * 3600_000).toISOString();
    const fila2aIniISO = new Date(now - 7 * 24 * 3600_000).toISOString();
    let fila2a = 0;
    try {
      const { data: cand1a } = await admin
        .from("renovacao_outreach")
        .select("phone, ixc_contrato_id, sent_at")
        .eq("persona", "Cecilia")
        .eq("template_name", "renovacao_presente_mega_v1")
        .in("status", ["sent", "delivered", "read"])
        .gte("sent_at", fila2aIniISO)
        .lt("sent_at", fila2aFimISO)
        .limit(5000);
      const contratosCand = Array.from(
        new Set(((cand1a as any[]) ?? [])
          .map((r) => String(r.ixc_contrato_id ?? "").trim())
          .filter(Boolean)),
      );
      if (contratosCand.length) {
        // remove os que já receberam 2ª chamada
        const { data: ja2a } = await admin
          .from("renovacao_outreach")
          .select("ixc_contrato_id")
          .eq("persona", "Cecilia")
          .eq("template_name", "renovacao_segunda_chamada_v1")
          .in("ixc_contrato_id", contratosCand);
        const bloqueados = new Set(((ja2a as any[]) ?? []).map((r) => String(r.ixc_contrato_id)));
        fila2a = contratosCand.filter((c) => !bloqueados.has(c)).length;
      }
    } catch (e) {
      console.warn("[renovacao-report-hourly] fila 2a fail", e);
    }

    const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

    const filaTotal = (virgens ?? 0) + fila2a;

    let msg: string;
    if (isAdhoc) {
      msg =
        `📊 *Renov_IA — Resumo ${dayLabel} (SP)*\n\n` +
        `Disparos: *${dia.total}* (1ª: ${dia.primeira} | 2ª: ${dia.segunda}) | Falhas: ${dia.falhas}\n` +
        `Interações: *${interDia}* (${pct(interDia, dia.total)}%)\n` +
        `🔁 Reengajamentos (24h Meta): *${reengajDia}*\n` +
        `Renovações: *${renovDia ?? 0}* (${pct(renovDia ?? 0, dia.total)}%)\n\n` +
        `📥 Fila restante: *${filaTotal}* (1ª virgens: ${virgens} | 2ª chamada 24h–7d: ${fila2a})\n` +
        `Virgens por plano: ${virgensBreak}\n` +
        `Meta diária: 400 disparos / 50 renovações`;
    } else {
      const hhmm = new Date(Date.now() - 3 * 3600_000).toISOString().slice(11, 16);
      msg =
        `📊 *Renov_IA — Relatório ${hhmm} (SP)*\n\n` +
        `⏱ *Última hora*\n` +
        `Disparos: *${hora.total}* (1ª: ${hora.primeira} | 2ª: ${hora.segunda}) | Falhas: ${hora.falhas}\n` +
        `Interações: *${interHora}* (${pct(interHora, hora.total)}%)\n` +
        `🔁 Reengajamentos (24h Meta): *${reengajHora}*\n` +
        `Renovações: *${renovHora ?? 0}*\n\n` +
        `📅 *Acumulado do dia*\n` +
        `Disparos: *${dia.total}* (1ª: ${dia.primeira} | 2ª: ${dia.segunda}) | Falhas: ${dia.falhas}\n` +
        `Interações: *${interDia}* (${pct(interDia, dia.total)}%)\n` +
        `🔁 Reengajamentos (24h Meta): *${reengajDia}*\n` +
        `Renovações: *${renovDia ?? 0}* (${pct(renovDia ?? 0, dia.total)}%)\n\n` +
        `📥 *Fila restante*: *${filaTotal}*\n` +
        `1ª chamada (virgens): ${virgens} | 2ª chamada (24h–7d): ${fila2a}\n` +
        `Por plano: ${virgensBreak}\n` +
        `Meta diária: 400 disparos / 50 renovações`;
    }


    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ error: "meta_creds_missing", relatorio: msg }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const destinos = overridePhones && overridePhones.length
      ? overridePhones.map((p) => ({ nome: p, phone: String(p).replace(/\D/g, "") }))
      : DESTINATARIOS_DEFAULT;

    const results = await Promise.all(
      destinos.map(async (d) => {
        const r = await sendText({ creds, phone: d.phone, text: msg });
        return { nome: d.nome, phone: d.phone, ok: r.ok, error: r.ok ? null : r.error };
      })
    );

    return new Response(JSON.stringify({ ok: true, relatorio: msg, results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    console.error("[renovacao-report-hourly]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
