// k2cob-atraso-report
// Relatório D+1..D+7 (bucket atr_ate_7) — a cada 30min, seg-sáb 09h-19h SP.
// Métricas: disparos, falhas, cliques PIX, PIX pagos, falar c/ atendente,
// recebidos sem interação, interações totais. Envia ao WhatsApp do Edson.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { resolveEvolutionInstance, sendEvolutionText } from "../_shared/evolution.ts";
import { getCloudCredentials, sendText } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const DESTINO = "5511981969605"; // Edson

function nowInSaoPaulo(): { hour: number; weekday: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    hour: "numeric", hour12: false, weekday: "short",
  }).formatToParts(new Date());
  const hourStr = parts.find((p) => p.type === "hour")?.value ?? "0";
  const wd = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
  const map: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
  return { hour: Number(hourStr) % 24, weekday: map[wd] ?? 1 };
}

function hhmmSP(): string {
  return new Date().toLocaleTimeString("pt-BR", {
    timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit",
  });
}

async function sendToPhone(phone: string, text: string) {
  const url = Deno.env.get("EVOLUTION_API_URL") || "";
  const apiKey = Deno.env.get("EVOLUTION_API_KEY") || "";
  const hint = Deno.env.get("EVOLUTION_INSTANCE") || "";
  if (url && apiKey) {
    try {
      const { instance } = await resolveEvolutionInstance({ url, apiKey, hint });
      const r = await sendEvolutionText({ url, apiKey, instance, phone, text });
      if (r.ok) return { via: "evolution", ok: true };
    } catch (e) {
      console.warn("[atraso-report] evolution throw", e instanceof Error ? e.message : String(e));
    }
  }
  const creds = getCloudCredentials();
  if (!creds) return { via: "none", ok: false, error: "no meta creds" };
  const r = await sendText({ creds, phone, text });
  return { via: "meta", ok: r.ok, error: r.ok ? undefined : (r.error ?? `status ${r.status}`) };
}

interface Metrics {
  disparados: number;
  falhas: number;
  clique_pix: number;
  pix_pagos: number;
  clique_atendente: number;
  recebeu_sem_interagir: number;
  interagiram: number;
  reengajamentos: number;
  fila_total: number;
  fila_por_dia: Record<number, number>;
}

// Templates/kinds considerados reengajamento na janela 24h da Meta para o bucket D+1..D+7.
const K2COB_ATRASO_REENGAJ_TEMPLATES = [
  "k2cob_reengajamento_d11",
  "k2cob_reengajamento_atraso",
  "k2cob_followup_atraso",
  "k2cob_nudge_atraso",
];


async function fetchOutreachPage(admin: any, sinceISO: string, untilISO: string) {
  const rows: any[] = [];
  const PAGE = 1000;
  let from = 0;
  for (let i = 0; i < 8; i++) {
    const { data, error } = await admin
      .from("k2cob_outreach")
      .select("id, conversation_id, wa_message_id, template_name, dias_atraso_at_send, sent_at")
      .eq("bucket_key", "atr_ate_7")
      .gte("sent_at", sinceISO)
      .lt("sent_at", untilISO)
      .range(from, from + PAGE - 1);
    if (error) { console.error("[atraso-report] outreach err", error); break; }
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
  includeFila: boolean,
): Promise<Metrics> {
  const outreach = await fetchOutreachPage(admin, sinceISO, untilISO);

  const disparados = outreach.filter((r) => r.wa_message_id).length;
  const falhas = outreach.filter((r) => !r.wa_message_id).length;

  const convIds = Array.from(
    new Set(outreach.filter((r) => r.conversation_id).map((r) => r.conversation_id as string))
  );

  const interSet = new Set<string>();
  const pixSet = new Set<string>();
  const atendenteSet = new Set<string>();
  const pagosSet = new Set<string>();

  if (convIds.length) {
    const CHUNK = 200;
    // Mensagens inbound desde o envio
    for (let i = 0; i < convIds.length; i += CHUNK) {
      const slice = convIds.slice(i, i + CHUNK);
      const { data: msgs } = await admin
        .from("k2cob_messages")
        .select("conversation_id, body, created_at")
        .in("conversation_id", slice)
        .eq("direction", "inbound")
        .gte("created_at", sinceISO)
        .lt("created_at", untilISO);
      for (const m of (msgs ?? []) as any[]) {
        interSet.add(m.conversation_id);
        const b = String(m.body ?? "").toLowerCase();
        if (b.includes("pix") || b.includes("regulariz")) pixSet.add(m.conversation_id);
        if (b.includes("atendente")) atendenteSet.add(m.conversation_id);
      }
    }
    // Pagamentos confirmados na janela
    for (let i = 0; i < convIds.length; i += CHUNK) {
      const slice = convIds.slice(i, i + CHUNK);
      const { data: paidRows } = await admin
        .from("k2cob_conversations")
        .select("id, payment_confirmed_at")
        .in("id", slice)
        .gte("payment_confirmed_at", sinceISO)
        .lt("payment_confirmed_at", untilISO);
      for (const c of (paidRows ?? []) as any[]) pagosSet.add(c.id);
    }
  }

  const interagiram = interSet.size;
  const clique_pix = pixSet.size;
  const clique_atendente = atendenteSet.size;
  const pix_pagos = pagosSet.size;
  const recebeu_sem_interagir = Math.max(0, disparados - interagiram);

  // Reengajamentos: envios do bucket na janela cujo template é de reativação.
  const reengajamentos = outreach.filter((r) =>
    r.wa_message_id && K2COB_ATRASO_REENGAJ_TEMPLATES.includes(String(r.template_name ?? ""))
  ).length;

  let fila_total = 0;
  const fila_por_dia: Record<number, number> = {};
  if (includeFila) {
    const { data: fila } = await admin
      .from("k2cob_contratos_alvo")
      .select("id, dias_atraso")
      .eq("status_label", "em_atraso")
      .gte("dias_atraso", 1)
      .lte("dias_atraso", 7);
    for (const r of (fila ?? []) as any[]) {
      const d = Number(r.dias_atraso ?? 0);
      fila_por_dia[d] = (fila_por_dia[d] ?? 0) + 1;
      fila_total++;
    }
  }

  return { disparados, falhas, clique_pix, pix_pagos, clique_atendente, recebeu_sem_interagir, interagiram, reengajamentos, fila_total, fila_por_dia };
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
    `🔁 Reengajamentos (24h Meta): *${m.reengajamentos}*\n` +
    `📈 Interações totais: ${m.interagiram} (${taxa}%)`
  );
}


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const body = await req.json().catch(() => ({}));
    const dryRun = !!(body as any)?.dry_run;
    const force = !!(body as any)?.force;

    if (!force) {
      const { hour, weekday } = nowInSaoPaulo();
      if (weekday === 7 || hour < 9 || hour >= 19) {
        return new Response(JSON.stringify({ ok: true, skipped: "outside_window", hour, weekday }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const now = new Date();
    const sinceHalfHour = new Date(now.getTime() - 30 * 60_000).toISOString();
    const nowISO = now.toISOString();
    const spDateStr = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(now);
    const startOfDaySP = new Date(`${spDateStr}T00:00:00-03:00`).toISOString();

    const [janela, dia] = await Promise.all([
      computeMetrics(admin, sinceHalfHour, nowISO, false),
      computeMetrics(admin, startOfDaySP, nowISO, true),
    ]);

    const linhas: string[] = [];
    linhas.push(`📊 *K2Cob D+1..D+7 — ${hhmmSP()} (SP)*`);
    linhas.push(``);
    linhas.push(fmtBlock("⏱ *Últimos 30 min*", janela));
    linhas.push(``);
    linhas.push(fmtBlock("📅 *Acumulado do dia*", dia));
    if (dia.fila_total > 0) {
      linhas.push(``);
      const parts = Object.keys(dia.fila_por_dia)
        .sort((a, b) => Number(a) - Number(b))
        .map((d) => `D+${d}: ${dia.fila_por_dia[Number(d)]}`);
      linhas.push(`📥 *Fila restante D+1..D+7*: *${dia.fila_total}*`);
      linhas.push(parts.join(" | "));
    }
    const texto = linhas.join("\n");

    if (dryRun) {
      return new Response(JSON.stringify({ ok: true, dry_run: true, texto }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const result = await sendToPhone(DESTINO, texto);
    return new Response(JSON.stringify({ ok: true, janela, dia, result }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("[k2cob-atraso-report] error", e);
    return new Response(JSON.stringify({ error: String((e as any)?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
