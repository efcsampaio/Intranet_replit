// renovacao-assinatura-72h-report
// Relatório WhatsApp do piloto "Assinatura 72h+" (Cecília / K2 Network).
// Cron: a cada 30 min, 08h–21h SP, seg-sáb. Modo avulso: body { phones?: [] }.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const TEMPLATE = Deno.env.get("RENOVACAO_ASSINATURA_72H_TEMPLATE") || "renov_ia_assinatura_72h";

const DESTINATARIOS_DEFAULT = [
  { nome: "Edson",   phone: "5511981969605" },
  { nome: "Cleyton", phone: "5511992497924" },
  { nome: "Danilo",  phone: "5511953571064" },
  { nome: "Janiel",  phone: "5511963611460" },
];

function nowSP() {
  const s = new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" });
  const d = new Date(s);
  return { hour: d.getHours(), dow: d.getDay(), hhmm: `${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}` };
}
function inWindow(force = false): boolean {
  if (force) return true;
  const { hour, dow } = nowSP();
  if (dow === 0) return false; // domingo pausa
  return hour >= 8 && hour < 21;
}
function daySPRange(): { startISO: string; endISO: string; label: string } {
  const sp = new Date(Date.now() - 3 * 3600_000);
  const y = sp.getUTCFullYear(), m = sp.getUTCMonth(), d = sp.getUTCDate();
  const start = new Date(Date.UTC(y, m, d, 3, 0, 0));
  const end = new Date(start.getTime() + 24 * 3600_000);
  const label = `${String(d).padStart(2,"0")}/${String(m+1).padStart(2,"0")}/${y}`;
  return { startISO: start.toISOString(), endISO: end.toISOString(), label };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    let body: any = {};
    try { body = req.method === "POST" ? await req.json() : {}; } catch {}
    const force = body?.force === true;
    const override: string[] | undefined = Array.isArray(body?.phones) ? body.phones : undefined;

    if (!inWindow(force)) {
      return new Response(JSON.stringify({ ok: true, skipped: "fora_janela" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { startISO, endISO, label } = daySPRange();
    const startHourISO = new Date(Date.now() - 3600_000).toISOString();

    // Outreaches do template no dia (paginado para não capar em 1000)
    const rows: any[] = [];
    const PAGE = 1000;
    for (let offset = 0; ; offset += PAGE) {
      const { data: page } = await admin
        .from("renovacao_outreach")
        .select("status, sent_at, phone, button_clicked, replied_at")
        .eq("template_name", TEMPLATE)
        .gte("sent_at", startISO)
        .lt("sent_at", endISO)
        .order("sent_at", { ascending: true })
        .range(offset, offset + PAGE - 1);
      const chunk = page || [];
      rows.push(...chunk);
      if (chunk.length < PAGE) break;
    }


    const rows = outs || [];
    const rowsHora = rows.filter((o: any) => o.sent_at >= startHourISO);
    const calc = (rs: any[]) => {
      const ok = rs.filter((o: any) => o.status && !["failed", "pending"].includes(o.status));
      return { total: ok.length, falhas: rs.filter((o: any) => o.status === "failed").length, ok };
    };
    const dia = calc(rows);
    const hora = calc(rowsHora);

    // Breakdown de interações por tipo:
    //  - Botão "Assinar Agora" (button_clicked = 'assinar_agora')
    //  - Botão "Não quero o presente" (button_clicked = 'recusa_presente')
    //  - Resposta em texto livre (replied_at preenchido sem botão)
    const breakdown = (rs: any[]) => {
      let assinar = 0, recusa = 0, textoLivre = 0;
      for (const o of rs) {
        const btn = o.button_clicked;
        if (btn === "assinar_agora") assinar++;
        else if (btn === "recusa_presente") recusa++;
        else if (o.replied_at) textoLivre++;
      }
      return { assinar, recusa, textoLivre, total: assinar + recusa + textoLivre };
    };
    const intDia = breakdown(dia.ok);
    const intHora = breakdown(hora.ok);


    // Recusas do dia
    const { count: recusasDia } = await admin
      .from("contratos_renovacao").select("id", { count: "exact", head: true })
      .gte("assinatura_recusada_at", startISO).lt("assinatura_recusada_at", endISO);

    // Assinaturas concluídas hoje (geral, via data_assinatura do IXC)
    const { count: assinDiaGeral } = await admin
      .from("contratos_renovacao").select("id", { count: "exact", head: true })
      .gte("data_assinatura", startISO).lt("data_assinatura", endISO);

    // Assinaturas ATRIBUÍVEIS à Cecília 72h+ (recebeu template nos últimos 7d E assinou hoje)
    let assinAtrib = 0;
    try {
      const since7d = new Date(Date.now() - 7 * 86_400_000).toISOString();
      const { data: outs7d } = await admin
        .from("renovacao_outreach")
        .select("ixc_contrato_id")
        .eq("template_name", TEMPLATE)
        .gte("sent_at", since7d);
      const cids = Array.from(new Set((outs7d || []).map((o: any) => String(o.ixc_contrato_id)).filter(Boolean)));
      for (let i = 0; i < cids.length; i += 200) {
        const { count } = await admin
          .from("contratos_renovacao").select("id", { count: "exact", head: true })
          .in("ixc_contrato_id", cids.slice(i, i + 200))
          .gte("data_assinatura", startISO).lt("data_assinatura", endISO);
        assinAtrib += count || 0;
      }
    } catch (_) { /* ignore */ }

    // Fila restante elegível (AA + 72h+ + sem cooldown + sem recusa)
    const { data: cohort } = await admin
      .from("contratos_renovacao")
      .select("ixc_contrato_id, renovacao_cooldown_until, assinatura_reminder_count")
      .eq("status_internet", "AA").in("status_contrato", ["A", "N"])
      .is("assinatura_recusada_at", null).limit(2000);
    const nowMs = Date.now();
    const ids = (cohort || []).map((c: any) => String(c.ixc_contrato_id)).filter(Boolean);
    const firstAt = new Map<string, string>();
    const CHUNK = 200;
    for (let i = 0; i < ids.length; i += CHUNK) {
      const { data } = await admin
        .from("renovacao_outreach").select("ixc_contrato_id, sent_at")
        .in("ixc_contrato_id", ids.slice(i, i + CHUNK))
        .not("sent_at", "is", null).order("sent_at", { ascending: true });
      for (const r of data || []) {
        const cid = String((r as any).ixc_contrato_id);
        if (!firstAt.has(cid)) firstAt.set(cid, (r as any).sent_at);
      }
    }
    let fila = 0;
    for (const c of cohort || []) {
      const cid = String((c as any).ixc_contrato_id);
      const f = firstAt.get(cid);
      if (!f) continue;
      if ((nowMs - new Date(f).getTime()) / 3_600_000 < 72) continue;
      if ((c as any).renovacao_cooldown_until && new Date((c as any).renovacao_cooldown_until).getTime() > nowMs) continue;
      if (Number((c as any).assinatura_reminder_count || 0) >= 3) continue;
      fila++;
    }

    const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
    const { hhmm } = nowSP();
    const msg =
      `🎁 *Assinatura 72h+ (Cecília) — ${hhmm} (SP)*\n\n` +
      `⏱ *Última hora*\n` +
      `Disparos: *${hora.total}* | Falhas: ${hora.falhas}\n` +
      `Interações: *${intHora.total}* (${pct(intHora.total, hora.total)}%)\n` +
      `   ✍️ Assinar Agora: ${intHora.assinar} · 🚫 Não quero: ${intHora.recusa} · 💬 Texto livre: ${intHora.textoLivre}\n\n` +
      `📅 *Acumulado ${label}*\n` +
      `Disparos: *${dia.total}* | Falhas: ${dia.falhas}\n` +
      `Interações: *${intDia.total}* (${pct(intDia.total, dia.total)}%)\n` +
      `   ✍️ Assinar Agora (botão): ${intDia.assinar}\n` +
      `   🚫 Não quero o presente (botão): ${intDia.recusa}\n` +
      `   💬 Resposta em texto livre: ${intDia.textoLivre}\n\n` +
      `✅ Assinaturas atribuíveis (Cecília 72h): *${assinAtrib}*\n` +
      `📄 Assinaturas no dia (geral): *${assinDiaGeral ?? 0}*\n` +
      `🚫 Recusas confirmadas (contrato marcado): *${recusasDia ?? 0}*\n\n` +
      `📥 Fila restante elegível (AA 72h+): *${fila}*`;

    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ error: "meta_creds_missing", relatorio: msg }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const destinos = override && override.length
      ? override.map((p) => ({ nome: p, phone: String(p).replace(/\D/g, "") }))
      : DESTINATARIOS_DEFAULT;
    const results = await Promise.all(destinos.map(async (d) => {
      const r = await sendText({ creds, phone: d.phone, text: msg });
      return { nome: d.nome, ok: r.ok, error: r.ok ? null : r.error };
    }));

    return new Response(JSON.stringify({ ok: true, relatorio: msg, results }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e: any) {
    console.error("[renovacao-assinatura-72h-report]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
