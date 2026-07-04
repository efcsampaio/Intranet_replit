// lembrete-vencimento-report
// Relatório operacional da campanha "Lembrete D-1 / Sorte em Dia".
// Cron: a cada 30 minutos (janela: últimos 30min + acumulado do dia SP).
// Modo avulso: POST {date:"YYYY-MM-DD", phones?:["..."]}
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
  clique_atendente: number;
  recebeu_sem_interagir: number;
  interagiram: number;
}

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";
const IXC_TOKEN =
  Deno.env.get("IXC_API_TOKEN") || Deno.env.get("DEVLEM1_API_TOKEN") || "";

const saoPauloToday = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());

// Retorna true se o contrato NÃO tem mais títulos em aberto vencidos.
async function isContractPaid(contractId: string): Promise<boolean> {
  if (!IXC_TOKEN || !contractId) return false;
  const today = saoPauloToday();
  const grid = JSON.stringify([
    { TB: "fn_areceber.id_contrato", OP: "=", P: String(contractId) },
    { TB: "fn_areceber.status", OP: "=", P: "A" },
    { TB: "fn_areceber.data_vencimento", OP: "<=", P: today },
  ]);
  try {
    const res = await fetch(`${IXC_BASE_URL}/fn_areceber`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${btoa(IXC_TOKEN)}`,
        ixcsoft: "listar",
      },
      body: new URLSearchParams({
        qtype: "fn_areceber.id_contrato",
        query: String(contractId),
        oper: "=", page: "1", rp: "50",
        sortname: "fn_areceber.data_vencimento", sortorder: "asc",
        grid_param: grid,
      }).toString(),
    });
    const j = await res.json().catch(() => null);
    const regs = Array.isArray(j?.registros) ? j.registros : [];
    return regs.length === 0;
  } catch {
    return false;
  }
}

async function countPixPagos(contractIds: string[]): Promise<number> {
  if (!contractIds.length) return 0;
  const uniq = Array.from(new Set(contractIds.filter(Boolean).map(String)));
  let pagos = 0;
  const CONC = 6;
  for (let i = 0; i < uniq.length; i += CONC) {
    const slice = uniq.slice(i, i + CONC);
    const results = await Promise.all(slice.map(isContractPaid));
    pagos += results.filter(Boolean).length;
  }
  return pagos;
}

async function computeMetrics(
  admin: ReturnType<typeof createClient>,
  dateISO: string,
  sinceISO: string,
  untilISO: string,
): Promise<Metrics> {
  // Alvos do dia (todos os que já tiveram data_disparo == dia)
  const { data: alvosDia } = await admin
    .from("lembrete_vencimento_alvo")
    .select("id, ixc_contract_id, dispatch_status, dispatched_at, motivo_encerramento, conversation_id")
    .eq("data_disparo", dateISO);

  const alvos = (alvosDia ?? []) as any[];
  // Filtra pela janela via dispatched_at (para "última meia hora" usa a janela; para dia inteiro sinceISO<=start do dia)
  const inWindow = (ts?: string | null) => !!ts && ts >= sinceISO && ts < untilISO;

  const sentAlvos = alvos.filter((a) => a.dispatch_status === "sent" && inWindow(a.dispatched_at));
  const disparados = sentAlvos.length;

  // Falhas reais vêm via webhook Meta e ficam em lembrete_vencimento_outreach.wa_status='failed'.
  // A coluna alvo.dispatch_status só marca falha quando o POST inicial ao Graph API dá erro,
  // o que quase nunca ocorre — por isso o report antigo mostrava sempre 0.
  const alvoIds = alvos.map((a) => a.id);
  let falhas = 0;
  if (alvoIds.length) {
    const CHUNK = 200;
    for (let i = 0; i < alvoIds.length; i += CHUNK) {
      const slice = alvoIds.slice(i, i + CHUNK);
      const { count } = await admin
        .from("lembrete_vencimento_outreach")
        .select("id", { count: "exact", head: true })
        .in("alvo_id", slice)
        .in("wa_status", ["failed", "error"])
        .gte("created_at", sinceISO)
        .lt("created_at", untilISO);
      falhas += count ?? 0;
    }
  }

  const convIds = sentAlvos.map((a) => a.conversation_id).filter(Boolean) as string[];

  let clique_pix = 0;
  let clique_atendente = 0;
  let interagiram = 0;
  let pix_pagos = 0;

  const clickedPixAlvos = sentAlvos.filter((a) => a.motivo_encerramento === "cliente_solicitou_pix");
  clique_pix = clickedPixAlvos.length;
  pix_pagos = await countPixPagos(clickedPixAlvos.map((a) => a.ixc_contract_id));

  if (convIds.length) {
    // Mensagens inbound do usuário — batch em chunks p/ não estourar URL
    const interSet = new Set<string>();
    const atendenteSet = new Set<string>();
    const CHUNK = 100;
    for (let i = 0; i < convIds.length; i += CHUNK) {
      const slice = convIds.slice(i, i + CHUNK);
      const { data: msgs, error } = await admin
        .from("whatsapp_messages")
        .select("conversation_id, content, metadata, created_at")
        .in("conversation_id", slice)
        .in("role", ["user", "client"])
        .gte("created_at", sinceISO);
      if (error) { console.error("[report] msgs chunk err", error); continue; }
      for (const m of (msgs ?? []) as any[]) {
        interSet.add(m.conversation_id);
        const btn = String(m.metadata?.button ?? "").toLowerCase();
        const txt = String(m.content ?? "").toLowerCase();
        if (btn.includes("atendente") || /falar\s*com\s*atendente|👨‍?💼?\s*falar/.test(txt)) {
          atendenteSet.add(m.conversation_id);
        }
      }
    }
    interagiram = interSet.size;
    clique_atendente = atendenteSet.size;
  }

  const recebeu_sem_interagir = Math.max(0, disparados - interagiram);

  return { disparados, falhas, clique_pix, pix_pagos, clique_atendente, recebeu_sem_interagir, interagiram };
}


function fmtBlock(title: string, m: Metrics): string {
  const taxa = m.disparados > 0 ? Math.round((m.interagiram / m.disparados) * 100) : 0;
  const taxaPago = m.clique_pix > 0 ? Math.round((m.pix_pagos / m.clique_pix) * 100) : 0;
  return (
    `${title}\n` +
    `Disparados: *${m.disparados}* | Falhas: ${m.falhas}\n` +
    `💰 Quero PIX: *${m.clique_pix}*\n` +
    `✅ PIX pagos: *${m.pix_pagos}* (${taxaPago}% dos cliques)\n` +
    `👤 Falar c/ atendente: *${m.clique_atendente}*\n` +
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

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { startISO, endISO, label, dateISO } = daySPRange(specificDate);
    const now = new Date();
    const halfHourAgoISO = new Date(now.getTime() - 30 * 60_000).toISOString();
    const nowISO = now.toISOString();

    const dia = await computeMetrics(admin, dateISO, startISO, endISO);
    const janela = isAdhoc ? null : await computeMetrics(admin, dateISO, halfHourAgoISO, nowISO);

    const hhmm = new Date(Date.now() - 3 * 3600_000).toISOString().slice(11, 16);
    let msg: string;
    if (isAdhoc) {
      msg =
        `📊 *Lembrete D-1 — Resumo ${label} (SP)*\n\n` +
        fmtBlock("📅 *Acumulado do dia*", dia);
    } else {
      msg =
        `📊 *Lembrete D-1 — ${hhmm} (SP)*\n\n` +
        fmtBlock("⏱ *Últimos 30 min*", janela!) +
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
    console.error("[lembrete-vencimento-report]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
