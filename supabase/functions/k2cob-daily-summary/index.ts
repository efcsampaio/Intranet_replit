// k2cob-daily-summary: envia resumo diário do K2Cob aos masters inscritos.
// Acionada via pg_cron 1x ao dia (19h Brasília) ou manualmente para teste.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

function brl(n: number) {
  return (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function startOfDayBR(): { isoStart: string; isoEnd: string; dataBr: string } {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric", month: "2-digit", day: "2-digit",
  });
  const hojeBR = fmt.format(new Date()); // YYYY-MM-DD
  const isoStart = `${hojeBR}T00:00:00-03:00`;
  const isoEnd = `${hojeBR}T23:59:59-03:00`;
  const [y, m, d] = hojeBR.split("-");
  return { isoStart, isoEnd, dataBr: `${d}/${m}/${y}` };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const { isoStart, isoEnd, dataBr } = startOfDayBR();

    const [dispatchRes, paidRes, repliedRes, handoffRes] = await Promise.all([
      sb.from("k2cob_outreach")
        .select("ixc_contract_id", { count: "exact", head: true })
        .gte("sent_at", isoStart).lte("sent_at", isoEnd),
      sb.from("k2cob_conversations")
        .select("id, ixc_contract_id", { count: "exact" })
        .gte("payment_confirmed_at", isoStart).lte("payment_confirmed_at", isoEnd),
      sb.from("k2cob_conversations")
        .select("id", { count: "exact", head: true })
        .gte("last_inbound_at", isoStart).lte("last_inbound_at", isoEnd),
      sb.from("k2cob_conversations")
        .select("id", { count: "exact", head: true })
        .eq("status", "aguardando")
        .gte("last_inbound_at", isoStart).lte("last_inbound_at", isoEnd),
    ]);

    const disparos = dispatchRes.count ?? 0;
    const responderam = repliedRes.count ?? 0;
    const fila = handoffRes.count ?? 0;
    const pagos = paidRes.count ?? 0;

    // Soma do valor recuperado: para cada contrato com PIX pago hoje, busca valor_em_aberto do alvo
    let valorRecuperado = 0;
    const paidConvs = (paidRes.data ?? []) as Array<{ ixc_contract_id: string | null }>;
    const contratosPagos = Array.from(new Set(paidConvs.map((c) => c.ixc_contract_id).filter(Boolean))) as string[];
    if (contratosPagos.length) {
      const { data: alvos } = await sb
        .from("k2cob_contratos_alvo")
        .select("valor_em_aberto")
        .in("ixc_contract_id", contratosPagos);
      valorRecuperado = (alvos ?? []).reduce((s: number, r: any) => s + Number(r.valor_em_aberto ?? 0), 0);
    }

    const taxaResposta = disparos ? Math.round((responderam / disparos) * 100) : 0;

    const message =
      `📈 *K2Cob — Resumo do dia ${dataBr}*\n\n` +
      `Disparos: *${disparos}*\n` +
      `Responderam: *${responderam}* (${taxaResposta}%)\n` +
      `Na fila p/ atendente: *${fila}*\n` +
      `PIX pagos: *${pagos}*\n` +
      `Valor recuperado: *${brl(valorRecuperado)}*`;

    const notify = await fetch(`${SUPABASE_URL}/functions/v1/notify-master`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      },
      body: JSON.stringify({
        kind: "k2cob_daily_summary",
        message,
        meta: { disparos, responderam, fila, pagos, valor_recuperado: valorRecuperado, data: dataBr },
      }),
    });
    const notifyJson = await notify.json().catch(() => ({}));

    return new Response(
      JSON.stringify({ ok: true, disparos, responderam, fila, pagos, valor_recuperado: valorRecuperado, notify: notifyJson }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
