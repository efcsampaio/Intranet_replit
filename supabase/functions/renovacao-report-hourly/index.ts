// renovacao-report-hourly
// Envia relatório do piloto Renov_IA por WhatsApp (Meta Cloud) para
// Edson, Cleyton, Danilo e Janiel a cada hora.
// Pode ser chamado por cron (sem auth) ou manualmente.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const DESTINATARIOS = [
  { nome: "Edson",   phone: "5511981969605" },
  { nome: "Cleyton", phone: "5511992497924" },
  { nome: "Danilo",  phone: "5511953571064" },
  { nome: "Janiel",  phone: "5511963611460" },
];

function startOfTodaySaoPauloUTC(): Date {
  // SP = UTC-3. 00:00 SP = 03:00 UTC.
  const now = new Date();
  const sp = new Date(now.getTime() - 3 * 3600_000);
  const y = sp.getUTCFullYear(), m = sp.getUTCMonth(), d = sp.getUTCDate();
  return new Date(Date.UTC(y, m, d, 3, 0, 0));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const startDayISO = startOfTodaySaoPauloUTC().toISOString();
    const startHourISO = new Date(Date.now() - 3600_000).toISOString();

    // 1) Outreaches do dia e da última hora
    const { data: outsDia } = await admin
      .from("renovacao_outreach")
      .select("status, template_name, sent_at, phone")
      .gte("sent_at", startDayISO)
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

    // 2) Interações na fila renov_ia — dia e última hora
    const computeInter = async (ok: any[], sinceISO: string) => {
      const phones = Array.from(new Set(ok.map((o: any) => o.phone))).filter(Boolean);
      if (!phones.length) return 0;
      const { data: convs } = await admin
        .from("whatsapp_conversations")
        .select("id, phone")
        .in("phone", phones)
        .eq("queue_key", "renov_ia");
      const convIds = (convs ?? []).map((c: any) => c.id);
      if (!convIds.length) return 0;
      const { data: msgs } = await admin
        .from("whatsapp_messages")
        .select("conversation_id")
        .in("conversation_id", convIds)
        .in("role", ["user", "client"])
        .gte("created_at", sinceISO);
      return new Set((msgs ?? []).map((m: any) => m.conversation_id)).size;
    };
    const interDia  = await computeInter(dia.ok, startDayISO);
    const interHora = await computeInter(hora.ok, startHourISO);

    // 3) Renovações confirmadas — dia e última hora
    const { count: renovDia } = await admin
      .from("contratos_renovacao")
      .select("id", { count: "exact", head: true })
      .eq("status_negociacao", "renovado")
      .gte("ultimo_contato_at", startDayISO);
    const { count: renovHora } = await admin
      .from("contratos_renovacao")
      .select("id", { count: "exact", head: true })
      .eq("status_negociacao", "renovado")
      .gte("ultimo_contato_at", startHourISO);

    // 4) Pool elegível restante (virgens) plano 200 MEGAS
    const hojeISO = new Date().toISOString().slice(0, 10);
    const { count: virgens } = await admin
      .from("contratos_renovacao")
      .select("id", { count: "exact", head: true })
      .eq("plano_nome", "200 MEGAS")
      .eq("status_negociacao", "pendente")
      .eq("status_contrato", "A")
      .eq("status_internet", "A")
      .lte("data_expiracao", hojeISO)
      .is("ultimo_contato_at", null);

    const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
    const hhmm = new Date(Date.now() - 3 * 3600_000).toISOString().slice(11, 16);

    const msg =
      `📊 *Renov_IA — Relatório ${hhmm} (SP)*\n\n` +
      `⏱ *Última hora*\n` +
      `Disparos: *${hora.total}* (1ª: ${hora.primeira} | 2ª: ${hora.segunda}) | Falhas: ${hora.falhas}\n` +
      `Interações: *${interHora}* (${pct(interHora, hora.total)}%)\n` +
      `Renovações: *${renovHora ?? 0}*\n\n` +
      `📅 *Acumulado do dia*\n` +
      `Disparos: *${dia.total}* (1ª: ${dia.primeira} | 2ª: ${dia.segunda}) | Falhas: ${dia.falhas}\n` +
      `Interações: *${interDia}* (${pct(interDia, dia.total)}%)\n` +
      `Renovações: *${renovDia ?? 0}* (${pct(renovDia ?? 0, dia.total)}%)\n\n` +
      `Mailing virgem (200MB): *${virgens ?? 0}*\n` +
      `Meta diária: 400 disparos / 50 renovações`;


    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ error: "meta_creds_missing", relatorio: msg }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const results = await Promise.all(
      DESTINATARIOS.map(async (d) => {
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
