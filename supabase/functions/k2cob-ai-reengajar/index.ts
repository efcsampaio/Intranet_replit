// k2cob-ai-reengajar
// ============================================================================
// Reengaja clientes do fluxo K2Cob (persona Isabela) que RECEBERAM template
// de cobrança, tiveram alguma resposta (abrindo janela 24h da Meta) e depois
// pararam de interagir. Envia texto free-form dentro da janela.
//
// Critérios:
//   - conversa em k2cob_conversations com status abertos e last_inbound_at recente
//   - último inbound existe e é < max_hours atrás (default 23h)
//   - último outbound do bot é POSTERIOR ao inbound (cliente parou)
//   - conversa não está paga (payment_confirmed_at IS NULL) nem fechada
//   - ainda não teve reengajamento nesta janela (verifica k2cob_outreach)
//
// POST { dry_run?, only_phones?, max_hours?, limit?, force? }
// Registra em k2cob_outreach com template_name='k2cob_nudge_atraso' e
// bucket_key='atr_ate_7' — o k2cob-atraso-report já conta esse template.
// ============================================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText, firstName } from "../_shared/whatsapp-cloud.ts";
import { loadBlacklist, loadOptouts, loadRetencaoFinalProtegidos, normalizeBlacklistPhone } from "../_shared/blacklist.ts";
import { botDispatchGuard } from "../_shared/business-hours.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const NUDGE_TEMPLATE_NAME = "k2cob_nudge_atraso"; // logical label — texto free-form
const REPORT_BUCKET = "atr_ate_7";

function buildMessage(nome: string): string {
  const saudacao = nome ? `Oi, ${nome}!` : "Oi!";
  return `${saudacao} Sou a Isabela da K2 Network 💙

Vi que sua fatura ainda está em aberto e queria te ajudar a regularizar rapidinho antes que gere qualquer bloqueio.

Se quiser, me responde com *"PIX"* que eu já envio o código pra você quitar em segundos — ou *"atendente"* se preferir falar com alguém do time. 😊`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ error: "WHATSAPP_ACCESS_TOKEN nao configurado" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const body = await req.json().catch(() => ({}));
    const dry_run: boolean = body.dry_run === true;
    // mode:
    //   "silencio_apos_bot" (default) — cliente parou de responder DEPOIS que o bot falou (nudge clássico)
    //   "reply_pending"                — cliente respondeu (ex.: fora do horário) e o bot ainda NÃO respondeu.
    //                                    Usado para varrer respostas noturnas na 1ª janela útil do dia.
    const mode: "silencio_apos_bot" | "reply_pending" =
      body.mode === "reply_pending" ? "reply_pending" : "silencio_apos_bot";
    const default_max = mode === "reply_pending" ? 16 : 23;
    const max_hours: number = Number(body.max_hours ?? default_max);
    const limit: number = Math.min(Math.max(Number(body.limit ?? 60), 1), 300);
    const only_phones: string[] | null = Array.isArray(body.only_phones) ? body.only_phones : null;

    // Janela do bot (seg-sáb 9h-20h SP). force_window ignora.
    const guard = botDispatchGuard(body, corsHeaders);
    if (guard) return guard;

    const bl = await loadBlacklist(admin);
    const optouts = await loadOptouts(admin);
    const protegidos = await loadRetencaoFinalProtegidos(admin);

    const since = new Date(Date.now() - max_hours * 3600 * 1000).toISOString();

    // Conversas candidatas: k2cob abertas, com inbound recente, sem pagamento confirmado
    const { data: convs } = await admin
      .from("k2cob_conversations")
      .select("id, phone, ixc_client_id, ixc_contract_id, client_name, status, last_inbound_at, payment_confirmed_at, closed_at")
      .in("status", ["aguardando", "em_andamento", "aguardando_pagamento", "aguardando_reagendamento", "aguardando_cliente"])
      .is("payment_confirmed_at", null)
      .is("closed_at", null)
      .gte("last_inbound_at", since)
      .order("last_inbound_at", { ascending: false })
      .limit(limit * 4);

    const results: any[] = [];
    let sent = 0;
    let skipped = 0;

    for (const conv of (convs ?? []) as any[]) {
      if (sent >= limit) break;
      if (only_phones && !only_phones.includes(conv.phone)) continue;

      const phoneE164 = normalizeBlacklistPhone(conv.phone);
      if (bl.has({ phone: phoneE164, clientId: conv.ixc_client_id, contractId: conv.ixc_contract_id })) {
        skipped++; results.push({ phone: conv.phone, skip: "blacklist" }); continue;
      }
      if (phoneE164 && optouts.has(phoneE164)) {
        skipped++; results.push({ phone: conv.phone, skip: "optout" }); continue;
      }
      if (conv.ixc_contract_id && protegidos.has(String(conv.ixc_contract_id))) {
        skipped++; results.push({ phone: conv.phone, skip: "retencao_final" }); continue;
      }

      // Última mensagem: precisa ter inbound recente E bot ter falado depois
      const { data: msgs } = await admin
        .from("k2cob_messages")
        .select("direction, created_at")
        .eq("conversation_id", conv.id)
        .order("created_at", { ascending: false })
        .limit(20);
      const rows = (msgs ?? []) as any[];
      const lastIn = rows.find((m) => m.direction === "inbound");
      const lastOut = rows.find((m) => m.direction === "outbound");
      if (!lastIn) { skipped++; results.push({ phone: conv.phone, skip: "sem_inbound" }); continue; }
      if (lastIn.created_at < since) { skipped++; results.push({ phone: conv.phone, skip: "fora_janela" }); continue; }

      if (mode === "silencio_apos_bot") {
        // nudge clássico: só se BOT foi o último a falar
        if (!lastOut || lastOut.created_at < lastIn.created_at) {
          skipped++; results.push({ phone: conv.phone, skip: "cliente_foi_ultimo" }); continue;
        }
      } else {
        // reply_pending: só se CLIENTE foi o último (bot deve resposta)
        if (lastOut && lastOut.created_at >= lastIn.created_at) {
          skipped++; results.push({ phone: conv.phone, skip: "ja_respondido" }); continue;
        }
      }

      // Não enviar mais de 1 follow-up por conversa nas últimas 24h
      const { data: jaOutreach } = await admin
        .from("k2cob_outreach")
        .select("id")
        .eq("conversation_id", conv.id)
        .eq("template_name", NUDGE_TEMPLATE_NAME)
        .gte("sent_at", new Date(Date.now() - 20 * 3600 * 1000).toISOString())
        .limit(1);
      if ((jaOutreach ?? []).length > 0) {
        skipped++; results.push({ phone: conv.phone, skip: "ja_reengajado" }); continue;
      }

      const nome = firstName(conv.client_name || "");
      const message = buildMessage(nome);

      if (dry_run) {
        results.push({ phone: conv.phone, status: "dry_run", message });
        sent++;
        continue;
      }

      const send = await sendText({ creds, phone: phoneE164, text: message });
      if (!send.ok) {
        // grava tentativa falha para observabilidade
        await admin.from("k2cob_outreach").insert({
          conversation_id: conv.id,
          ixc_client_id: conv.ixc_client_id,
          ixc_contract_id: conv.ixc_contract_id,
          template_name: NUDGE_TEMPLATE_NAME,
          bucket_key: REPORT_BUCKET,
          sent_at: new Date().toISOString(),
        });
        results.push({ phone: conv.phone, ok: false, error: send.error });
        continue;
      }

      const { data: k2msg } = await admin.from("k2cob_messages").insert({
        conversation_id: conv.id,
        direction: "outbound",
        body: message,
        wa_message_id: send.messageId ?? null,
        wa_status: "sent",
        sent_by: null,
      }).select("id").maybeSingle();

      await admin.from("k2cob_outreach").insert({
        conversation_id: conv.id,
        ixc_client_id: conv.ixc_client_id,
        ixc_contract_id: conv.ixc_contract_id,
        message_id: (k2msg as any)?.id ?? null,
        wa_message_id: send.messageId ?? null,
        template_name: NUDGE_TEMPLATE_NAME,
        bucket_key: REPORT_BUCKET,
        sent_at: new Date().toISOString(),
      });

      sent++;
      results.push({ phone: conv.phone, ok: true, message_id: send.messageId });
    }

    return new Response(JSON.stringify({ ok: true, sent, skipped, total: results.length, results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    console.error("[k2cob-ai-reengajar]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
