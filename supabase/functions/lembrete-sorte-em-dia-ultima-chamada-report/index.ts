// lembrete-sorte-em-dia-ultima-chamada-report
// Relatório operacional da campanha "Sorte em Dia — Última Chamada" (D-1 11:00 SP).
// Mesma métrica do relatório D-1, mas lê lembrete_sorte_ultima_chamada_outreach.
// Cron: a cada 30 minutos (janela: últimos 30min + acumulado do dia SP).
// Modo avulso: POST {date:"YYYY-MM-DD", phones?:["..."]}
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText } from "../_shared/whatsapp-cloud.ts";
import { countPixPagosByAlvo, type AlvoPixInput } from "../_shared/lembrete-pix-paid.ts";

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

const OUTREACH_TABLE = "lembrete_sorte_ultima_chamada_outreach";
const ALVO_TABLE = "lembrete_vencimento_alvo";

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
  pix_aguardando: number;
  clique_atendente: number;
  pix_pagos_atendente: number;
  pix_pagos_atendente_valor: number;
  pix_aguardando_atendente: number;
  valor_pago_total: number;
  recebeu_sem_interagir: number;
  interagiram: number;
  reengajamentos: number;
  fila_pendente?: number;
}

const SORTE_REENGAJ_KINDS = [
  "pix_followup_sorte_em_dia",
  "sorte_em_dia_reengajamento",
  "sorte_em_dia_followup",
  "sorte_em_dia_nudge",
  "ultima_chamada_reengajamento",
];

async function countReengajamentos(
  admin: ReturnType<typeof createClient>,
  kinds: string[],
  sinceISO: string,
  untilISO: string,
): Promise<number> {
  let total = 0;
  for (const kind of kinds) {
    const { count } = await admin
      .from("whatsapp_messages")
      .select("id", { count: "exact", head: true })
      .eq("role", "assistant")
      .contains("metadata", { kind })
      .gte("created_at", sinceISO)
      .lt("created_at", untilISO);
    total += count ?? 0;
  }
  return total;
}

async function computeMetrics(
  admin: ReturnType<typeof createClient>,
  _dateISO: string,
  sinceISO: string,
  untilISO: string,
): Promise<Metrics> {
  const outreachRows: any[] = [];
  const PAGE = 1000;
  let from = 0;
  for (let i = 0; i < 8; i++) {
    const { data, error } = await admin
      .from(OUTREACH_TABLE)
      .select("alvo_id, wa_status, wa_message_id, created_at, conversation_id")
      .gte("created_at", sinceISO)
      .lt("created_at", untilISO)
      .order("created_at", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) { console.error("[sorte-report] outreach page err", error); break; }
    const rows = (data ?? []) as any[];
    outreachRows.push(...rows);
    if (rows.length < PAGE) break;
    from += PAGE;
  }

  const byAlvo = new Map<string, { hasMsgId: boolean; convId: string | null }>();
  for (const r of outreachRows) {
    if (!r.alvo_id) continue;
    const prev = byAlvo.get(r.alvo_id) ?? { hasMsgId: false, convId: null };
    if (r.wa_message_id) prev.hasMsgId = true;
    if (!prev.convId && r.conversation_id) prev.convId = r.conversation_id;
    byAlvo.set(r.alvo_id, prev);
  }

  const sentAlvoIds = Array.from(byAlvo.entries()).filter(([, v]) => v.hasMsgId).map(([k]) => k);
  const falhas = Array.from(byAlvo.values()).filter((v) => !v.hasMsgId).length;
  const disparados = sentAlvoIds.length;

  const alvoInfo = new Map<string, {
    ixc_contract_id: string | null;
    ixc_titulo_id: string | null;
    data_vencimento: string | null;
    pix_pago_confirmed_at: string | null;
    motivo_encerramento: string | null;
    conversation_id: string | null;
    valor: number | null;
  }>();
  if (sentAlvoIds.length) {
    const CHUNK = 200;
    for (let i = 0; i < sentAlvoIds.length; i += CHUNK) {
      const slice = sentAlvoIds.slice(i, i + CHUNK);
      const { data } = await admin
        .from(ALVO_TABLE)
        .select("id, ixc_contract_id, ixc_titulo_id, data_vencimento, pix_pago_confirmed_at, motivo_encerramento, conversation_id, valor")
        .in("id", slice);
      for (const a of (data ?? []) as any[]) {
        alvoInfo.set(a.id, {
          ixc_contract_id: a.ixc_contract_id,
          ixc_titulo_id: a.ixc_titulo_id ?? null,
          data_vencimento: a.data_vencimento ?? null,
          pix_pago_confirmed_at: a.pix_pago_confirmed_at ?? null,
          motivo_encerramento: a.motivo_encerramento,
          conversation_id: a.conversation_id,
          valor: a.valor != null ? Number(a.valor) : null,
        });
      }
    }
  }

  const convIdsSet = new Set<string>();
  for (const id of sentAlvoIds) {
    const c = byAlvo.get(id)?.convId;
    if (c) convIdsSet.add(c);
  }
  for (const info of alvoInfo.values()) if (info.conversation_id) convIdsSet.add(info.conversation_id);
  const convIds = Array.from(convIdsSet);

  let clique_atendente = 0;
  let interagiram = 0;
  const atendenteConvSet = new Set<string>();

  if (convIds.length) {
    const interSet = new Set<string>();
    const CHUNK = 100;
    for (let i = 0; i < convIds.length; i += CHUNK) {
      const slice = convIds.slice(i, i + CHUNK);
      const { data: msgs, error } = await admin
        .from("whatsapp_messages")
        .select("conversation_id, content, metadata, created_at")
        .in("conversation_id", slice)
        .in("role", ["user", "client"])
        .gte("created_at", sinceISO);
      if (error) { console.error("[sorte-report] msgs chunk err", error); continue; }
      for (const m of (msgs ?? []) as any[]) {
        interSet.add(m.conversation_id);
        const btn = String(m.metadata?.button ?? "").toLowerCase();
        const txt = String(m.content ?? "").toLowerCase();
        if (btn.includes("atendente") || /falar\s*com\s*atendente|👨‍?💼?\s*falar/.test(txt)) {
          atendenteConvSet.add(m.conversation_id);
        }
      }
    }
    interagiram = interSet.size;
    clique_atendente = atendenteConvSet.size;
  }

  const buildPixInput = (id: string): AlvoPixInput | null => {
    const info = alvoInfo.get(id);
    if (!info) return null;
    return {
      id,
      ixc_contract_id: info.ixc_contract_id,
      ixc_titulo_id: info.ixc_titulo_id,
      data_vencimento: info.data_vencimento,
      pix_pago_confirmed_at: info.pix_pago_confirmed_at,
    } as AlvoPixInput;
  };

  const clickedPixAlvoIds = sentAlvoIds.filter((id) => alvoInfo.get(id)?.motivo_encerramento === "cliente_solicitou_pix");
  const clique_pix = clickedPixAlvoIds.length;
  const pixInputs = clickedPixAlvoIds.map(buildPixInput).filter(Boolean) as AlvoPixInput[];
  const pixRes = await countPixPagosByAlvo(admin, pixInputs);
  const pix_pagos = pixRes.pagos;
  const pix_aguardando = pixRes.aguardando;
  const pix_pagos_valor = pixRes.detalhes
    .filter((d) => d.status === "paid")
    .reduce((sum, d) => sum + (alvoInfo.get(d.alvo_id)?.valor ?? 0), 0);

  const clickedPixSet = new Set(clickedPixAlvoIds);
  const atendenteAlvoIds = sentAlvoIds.filter((id) => {
    if (clickedPixSet.has(id)) return false;
    const info = alvoInfo.get(id);
    return !!info?.conversation_id && atendenteConvSet.has(info.conversation_id);
  });
  const atendenteInputs = atendenteAlvoIds.map(buildPixInput).filter(Boolean) as AlvoPixInput[];
  const atendenteRes = await countPixPagosByAlvo(admin, atendenteInputs);
  const pix_pagos_atendente = atendenteRes.pagos;
  const pix_aguardando_atendente = atendenteRes.aguardando;
  const pix_pagos_atendente_valor = atendenteRes.detalhes
    .filter((d) => d.status === "paid")
    .reduce((sum, d) => sum + (alvoInfo.get(d.alvo_id)?.valor ?? 0), 0);

  const valor_pago_total = pix_pagos_valor + pix_pagos_atendente_valor;

  const recebeu_sem_interagir = Math.max(0, disparados - interagiram);
  const reengajamentos = await countReengajamentos(admin, SORTE_REENGAJ_KINDS, sinceISO, untilISO);

  return {
    disparados, falhas,
    clique_pix, pix_pagos, pix_pagos_valor, pix_aguardando,
    clique_atendente, pix_pagos_atendente, pix_pagos_atendente_valor, pix_aguardando_atendente,
    valor_pago_total,
    recebeu_sem_interagir, interagiram, reengajamentos,
  };
}

function fmtBlock(title: string, m: Metrics): string {
  const taxa = m.disparados > 0 ? Math.round((m.interagiram / m.disparados) * 100) : 0;
  const taxaPago = m.clique_pix > 0 ? Math.round((m.pix_pagos / m.clique_pix) * 100) : 0;
  const taxaPagoAtd = m.clique_atendente > 0 ? Math.round((m.pix_pagos_atendente / m.clique_atendente) * 100) : 0;
  const aguardandoLine = m.pix_aguardando > 0
    ? `\n⏳ Aguardando IXC: *${m.pix_aguardando}*`
    : "";
  const aguardandoAtdLine = m.pix_aguardando_atendente > 0
    ? `\n⏳ Aguardando IXC: *${m.pix_aguardando_atendente}*`
    : "";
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
    `✅ PIX pagos (Quero PIX): *${m.pix_pagos}* (${taxaPago}% dos cliques)${aguardandoLine}\n` +
    `👤 Falar c/ atendente: *${m.clique_atendente}*\n` +
    `✅ PIX pagos (via atendente): *${m.pix_pagos_atendente}* (${taxaPagoAtd}% dos cliques)${aguardandoAtdLine}${valorPagoLine}\n` +
    `📭 Recebeu e não interagiu: *${m.recebeu_sem_interagir}*\n` +
    `🔁 Reengajamentos (24h Meta): *${m.reengajamentos}*\n` +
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

    // Janela: seg-sáb 10h-21h SP (mesma do vencimento). Ad-hoc/force ignora.
    if (!isAdhoc && !force) {
      const spParts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false, weekday: "short",
      }).formatToParts(new Date());
      const horaSP = Number(spParts.find(p => p.type === "hour")?.value ?? "0") % 24;
      const wdSP = spParts.find(p => p.type === "weekday")?.value ?? "";
      if (wdSP === "Sun" || horaSP < 10 || horaSP >= 21) {
        return new Response(JSON.stringify({
          ok: true, skipped: "outside_window",
          reason: "fora da janela do relatório (seg-sáb 10h-21h SP)",
          horaSP, weekdaySP: wdSP,
        }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { startISO, endISO, label, dateISO } = daySPRange(specificDate);

    // Guard: só envia relatório em dias que a campanha está agendada no
    // dispatch_calendar_schedule. Sorte Última Chamada só roda em 5/10/15/23/30.
    if (!isAdhoc && !force) {
      const { data: sched } = await admin
        .from("dispatch_calendar_schedule")
        .select("id, status")
        .eq("campaign_key", "sorte_ultima_chamada")
        .eq("scheduled_date", dateISO)
        .in("status", ["planned", "running", "done"])
        .limit(1);
      if (!sched || sched.length === 0) {
        return new Response(JSON.stringify({
          ok: true, skipped: "no_campaign_today",
          reason: `sem campanha 'sorte_ultima_chamada' agendada para ${dateISO}`,
        }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }
    const now = new Date();
    const oneHourAgoISO = new Date(now.getTime() - 60 * 60_000).toISOString();
    const nowISO = now.toISOString();

    const dia = await computeMetrics(admin, dateISO, startISO, endISO);
    const janela = isAdhoc ? null : await computeMetrics(admin, dateISO, oneHourAgoISO, nowISO);

    // Fila restante = alvos elegíveis hoje (vencimento=hoje, dispatch_status sent/pending,
    // encerrado_bot=false, motivo_encerramento null) que AINDA NÃO têm outreach nesta campanha.
    // IMPORTANTE: PostgREST tem cap de 1000 linhas por request mesmo com .range(0, 9999),
    // então paginamos ambas as tabelas para não subestimar a fila (bug detectado em 10/07/2026,
    // fila real 1886 aparecia como 119 por causa do cap).
    const PAGE = 1000;
    const fetchAll = async (buildQuery: () => any): Promise<any[]> => {
      const acc: any[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await buildQuery().range(from, from + PAGE - 1);
        if (error) { console.warn("[fila] page fail", error?.message); break; }
        const rows = data ?? [];
        acc.push(...rows);
        if (rows.length < PAGE) break;
        if (from > 100_000) break; // guarda de sanidade
      }
      return acc;
    };
    const elegiveis = await fetchAll(() => admin
      .from("lembrete_vencimento_alvo")
      .select("id")
      .eq("data_vencimento", dateISO)
      .in("dispatch_status", ["sent", "pending"])
      .eq("encerrado_bot", false)
      .is("motivo_encerramento", null)
      .not("phone", "is", null)
      .neq("phone", ""));
    const jaEnviados = await fetchAll(() => admin
      .from("lembrete_sorte_ultima_chamada_outreach")
      .select("alvo_id")
      .eq("data_vencimento", dateISO));
    const enviadosSet = new Set(jaEnviados.map((r: any) => r.alvo_id));
    const fila = elegiveis.filter((r: any) => !enviadosSet.has(r.id)).length;
    dia.fila_pendente = fila;

    const hhmm = new Date(Date.now() - 3 * 3600_000).toISOString().slice(11, 16);
    let msg: string;
    if (isAdhoc) {
      msg =
        `📊 *Sorte em Dia — Última Chamada — Resumo ${label} (SP)*\n\n` +
        fmtBlock("📅 *Acumulado do dia*", dia);
    } else {
      msg =
        `📊 *Sorte em Dia — Última Chamada — ${hhmm} (SP)*\n\n` +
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
    console.error("[lembrete-sorte-em-dia-ultima-chamada-report]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
