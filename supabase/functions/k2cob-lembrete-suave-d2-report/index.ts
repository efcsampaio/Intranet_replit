// k2cob-lembrete-suave-d2-report
// Relatório operacional do template `k2cob_lembrete_suave_d2` (D+1 e backfill D+1..D+6).
// Mesmo formato do lembrete-sorte-em-dia-ultima-chamada-report.
// Cron sugerido: a cada 60 min em horário comercial (SP).
// Modo avulso: POST {date:"YYYY-MM-DD", phones?:["..."], force?:bool}
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText } from "../_shared/whatsapp-cloud.ts";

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

const TEMPLATE = "k2cob_lembrete_suave_d2";
const OUTREACH_TABLE = "k2cob_outreach";
const ALVO_TABLE = "k2cob_contratos_alvo";

function daySPRange(dateStr?: string): { startISO: string; endISO: string; label: string; dateISO: string } {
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
  const dateISO = `${y}-${String(m+1).padStart(2,"0")}-${String(d).padStart(2,"0")}`;
  return { startISO: start.toISOString(), endISO: end.toISOString(), label, dateISO };
}

interface Metrics {
  disparados: number;
  falhas: number;
  clique_pix: number;
  pix_pagos: number;
  pix_pagos_valor: number;
  clique_atendente: number;
  pix_pagos_atendente: number;
  pix_pagos_atendente_valor: number;
  valor_pago_total: number;
  recebeu_sem_interagir: number;
  interagiram: number;
  fila_pendente?: number;
}

async function fetchAllOutreach(admin: any, sinceISO: string, untilISO: string) {
  const rows: any[] = [];
  const PAGE = 1000;
  let from = 0;
  for (let i = 0; i < 20; i++) {
    const { data, error } = await admin
      .from(OUTREACH_TABLE)
      .select("ixc_contract_id, conversation_id, wa_message_id, sent_at")
      .eq("template_name", TEMPLATE)
      .gte("sent_at", sinceISO)
      .lt("sent_at", untilISO)
      .order("sent_at", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) { console.error("[suave-d2] outreach err", error); break; }
    const chunk = (data ?? []) as any[];
    rows.push(...chunk);
    if (chunk.length < PAGE) break;
    from += PAGE;
  }
  return rows;
}

async function computeMetrics(
  admin: any,
  sinceISO: string,
  untilISO: string,
): Promise<Metrics> {
  const outreachRows = await fetchAllOutreach(admin, sinceISO, untilISO);

  // Por contrato: guarda a primeira sent_at e a conversation_id.
  const byContract = new Map<string, { sentAt: string; convId: string | null; hasMsgId: boolean }>();
  for (const r of outreachRows) {
    const cid = String(r.ixc_contract_id);
    const prev = byContract.get(cid);
    if (!prev) {
      byContract.set(cid, {
        sentAt: r.sent_at,
        convId: r.conversation_id ?? null,
        hasMsgId: !!r.wa_message_id,
      });
    } else {
      if (r.wa_message_id) prev.hasMsgId = true;
      if (!prev.convId && r.conversation_id) prev.convId = r.conversation_id;
      // mantém a sent_at mais antiga (primeira tentativa)
      if (new Date(r.sent_at).getTime() < new Date(prev.sentAt).getTime()) prev.sentAt = r.sent_at;
    }
  }

  const sentContracts = Array.from(byContract.entries()).filter(([, v]) => v.hasMsgId);
  const disparados = sentContracts.length;
  const falhas = byContract.size - disparados;

  // Buscar conversas: pix_sent_at, payment_confirmed_at, status.
  const convIds = Array.from(new Set(
    sentContracts.map(([, v]) => v.convId).filter(Boolean) as string[],
  ));

  type ConvInfo = {
    pix_sent_at: string | null;
    payment_confirmed_at: string | null;
    status: string | null;
    ixc_contract_id: string | null;
  };
  const convById = new Map<string, ConvInfo>();
  if (convIds.length) {
    const CHUNK = 200;
    for (let i = 0; i < convIds.length; i += CHUNK) {
      const slice = convIds.slice(i, i + CHUNK);
      const { data } = await admin
        .from("k2cob_conversations")
        .select("id, pix_sent_at, payment_confirmed_at, status, ixc_contract_id")
        .in("id", slice);
      for (const c of (data ?? []) as any[]) {
        convById.set(c.id, {
          pix_sent_at: c.pix_sent_at,
          payment_confirmed_at: c.payment_confirmed_at,
          status: c.status,
          ixc_contract_id: c.ixc_contract_id,
        });
      }
    }
  }

  // Mensagens inbound no período p/ contar interações + atendente por texto.
  const inboundByConv = new Map<string, { hasAny: boolean; hasAtendente: boolean }>();
  if (convIds.length) {
    const CHUNK = 100;
    for (let i = 0; i < convIds.length; i += CHUNK) {
      const slice = convIds.slice(i, i + CHUNK);
      const { data, error } = await admin
        .from("k2cob_messages")
        .select("conversation_id, body, created_at")
        .in("conversation_id", slice)
        .eq("direction", "inbound")
        .gte("created_at", sinceISO)
        .lt("created_at", untilISO);
      if (error) { console.warn("[suave-d2] msgs err", error.message); continue; }
      for (const m of (data ?? []) as any[]) {
        const cur = inboundByConv.get(m.conversation_id) ?? { hasAny: false, hasAtendente: false };
        cur.hasAny = true;
        const t = String(m.body ?? "").toLowerCase();
        if (/atendente|falar\s*com/.test(t)) cur.hasAtendente = true;
        inboundByConv.set(m.conversation_id, cur);
      }
    }
  }

  // Buscar valor_em_aberto por contrato (para valor pago total).
  const contractIds = sentContracts.map(([cid]) => cid);
  const valorByContract = new Map<string, number>();
  if (contractIds.length) {
    const CHUNK = 300;
    for (let i = 0; i < contractIds.length; i += CHUNK) {
      const slice = contractIds.slice(i, i + CHUNK);
      const { data } = await admin
        .from(ALVO_TABLE)
        .select("ixc_contract_id, valor_em_aberto")
        .in("ixc_contract_id", slice);
      for (const a of (data ?? []) as any[]) {
        valorByContract.set(String(a.ixc_contract_id), Number(a.valor_em_aberto ?? 0));
      }
    }
  }

  let clique_pix = 0;
  let clique_atendente = 0;
  let pix_pagos = 0;
  let pix_pagos_atendente = 0;
  let pix_pagos_valor = 0;
  let pix_pagos_atendente_valor = 0;
  let interagiram = 0;

  for (const [contractId, meta] of sentContracts) {
    const sentAtMs = new Date(meta.sentAt).getTime();
    const conv = meta.convId ? convById.get(meta.convId) : null;
    const inb = meta.convId ? inboundByConv.get(meta.convId) : null;

    const clickedPix = !!(conv?.pix_sent_at && new Date(conv.pix_sent_at).getTime() >= sentAtMs);
    const paid = !!(conv?.payment_confirmed_at && new Date(conv.payment_confirmed_at).getTime() >= sentAtMs);
    const asked = !!inb?.hasAtendente || conv?.status === "aguardando";
    const clickedAtendente = asked && !clickedPix;

    if (inb?.hasAny) interagiram++;
    if (clickedPix) clique_pix++;
    if (clickedAtendente) clique_atendente++;

    if (paid) {
      const valor = valorByContract.get(contractId) ?? 0;
      if (clickedPix) { pix_pagos++; pix_pagos_valor += valor; }
      else if (clickedAtendente) { pix_pagos_atendente++; pix_pagos_atendente_valor += valor; }
      else { pix_pagos++; pix_pagos_valor += valor; } // pagou espontaneamente
    }
  }

  const valor_pago_total = pix_pagos_valor + pix_pagos_atendente_valor;
  const recebeu_sem_interagir = Math.max(0, disparados - interagiram);

  return {
    disparados, falhas,
    clique_pix, pix_pagos, pix_pagos_valor,
    clique_atendente, pix_pagos_atendente, pix_pagos_atendente_valor,
    valor_pago_total,
    recebeu_sem_interagir, interagiram,
  };
}

function fmtBlock(title: string, m: Metrics): string {
  const taxa = m.disparados > 0 ? Math.round((m.interagiram / m.disparados) * 100) : 0;
  const taxaPago = m.clique_pix > 0 ? Math.round((m.pix_pagos / m.clique_pix) * 100) : 0;
  const taxaPagoAtd = m.clique_atendente > 0 ? Math.round((m.pix_pagos_atendente / m.clique_atendente) * 100) : 0;
  const valorPagoLine = m.valor_pago_total > 0
    ? `\n💵 Valor pago total: *R$ ${m.valor_pago_total.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}*`
    : "";
  const filaLine = (m.fila_pendente ?? 0) > 0
    ? `\n📥 Fila restante hoje: *${m.fila_pendente}*`
    : "";
  return (
    `${title}\n` +
    `Disparados: *${m.disparados}* | Falhas: ${m.falhas}${filaLine}\n` +
    `💰 Quero PIX: *${m.clique_pix}*\n` +
    `✅ PIX pagos (Quero PIX): *${m.pix_pagos}* (${taxaPago}% dos cliques)\n` +
    `👤 Falar c/ atendente: *${m.clique_atendente}*\n` +
    `✅ PIX pagos (via atendente): *${m.pix_pagos_atendente}* (${taxaPagoAtd}% dos cliques)${valorPagoLine}\n` +
    `📭 Recebeu e não interagiu: *${m.recebeu_sem_interagir}*\n` +
    `📈 Interações totais: ${m.interagiram} (${taxa}%)`
  );
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    let body: any = {};
    try { body = req.method === "POST" ? await req.json() : {}; } catch { /* ignore */ }
    const specificDate: string | undefined = body?.date;
    const overridePhones: string[] | undefined = Array.isArray(body?.phones) ? body.phones : undefined;
    const isAdhoc = !!specificDate;
    const force = !!body?.force;

    // Janela: seg-sáb 09h-21h SP. Ad-hoc/force ignora.
    if (!isAdhoc && !force) {
      const spParts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false, weekday: "short",
      }).formatToParts(new Date());
      const horaSP = Number(spParts.find(p => p.type === "hour")?.value ?? "0") % 24;
      const wdSP = spParts.find(p => p.type === "weekday")?.value ?? "";
      if (wdSP === "Sun" || horaSP < 9 || horaSP >= 21) {
        return new Response(JSON.stringify({
          ok: true, skipped: "outside_window",
          reason: "fora da janela do relatório (seg-sáb 09h-21h SP)",
          horaSP, weekdaySP: wdSP,
        }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { startISO, endISO, label } = daySPRange(specificDate);
    const now = new Date();
    const oneHourAgoISO = new Date(now.getTime() - 60 * 60_000).toISOString();
    const nowISO = now.toISOString();

    const dia = await computeMetrics(admin, startISO, endISO);
    const janela = isAdhoc ? null : await computeMetrics(admin, oneHourAgoISO, nowISO);

    // Fila restante = alvos elegíveis (em_atraso, dias 1..6, valor>0) que
    // ainda NÃO receberam o template no acumulado do dia.
    const PAGE = 1000;
    const fetchAll = async (buildQuery: () => any): Promise<any[]> => {
      const acc: any[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await buildQuery().range(from, from + PAGE - 1);
        if (error) { console.warn("[fila] page fail", error?.message); break; }
        const rows = data ?? [];
        acc.push(...rows);
        if (rows.length < PAGE) break;
        if (from > 100_000) break;
      }
      return acc;
    };
    const elegiveis = await fetchAll(() => admin
      .from(ALVO_TABLE)
      .select("ixc_contract_id")
      .eq("status_label", "em_atraso")
      .gt("valor_em_aberto", 0)
      .gte("dias_atraso", 1)
      .lte("dias_atraso", 6)
      .not("phone", "is", null)
      .neq("phone", ""));
    const jaHoje = await fetchAll(() => admin
      .from(OUTREACH_TABLE)
      .select("ixc_contract_id")
      .eq("template_name", TEMPLATE)
      .gte("sent_at", startISO)
      .lt("sent_at", endISO));
    const jaHojeSet = new Set(jaHoje.map((r: any) => String(r.ixc_contract_id)));
    dia.fila_pendente = elegiveis.filter((r: any) => !jaHojeSet.has(String(r.ixc_contract_id))).length;

    const hhmm = new Date(Date.now() - 3 * 3600_000).toISOString().slice(11, 16);
    let msg: string;
    if (isAdhoc) {
      msg =
        `📊 *K2Cob — Lembrete Suave D+2 — Resumo ${label} (SP)*\n\n` +
        fmtBlock("📅 *Acumulado do dia*", dia);
    } else {
      msg =
        `📊 *K2Cob — Lembrete Suave D+2 — ${hhmm} (SP)*\n\n` +
        fmtBlock("⏱ *Última hora*", janela!) +
        `\n\n` +
        fmtBlock("📅 *Acumulado do dia*", dia);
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
    console.error("[k2cob-lembrete-suave-d2-report]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
