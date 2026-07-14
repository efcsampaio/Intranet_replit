// lembrete-vencimento-dispatch
// =====================================================================
// Dispara o template Sorte em Dia (persona Isabela) para alvos cuja
// data_disparo = hoje (America/Sao_Paulo).
//
// Template: k2_isabela_lembrete_d1 (a ser aprovado na Meta)
//   - Header: VIDEO (media handle é injetado a partir de WHATSAPP_LEMBRETE_VIDEO_ID)
//     Enquanto não configurado, o dispatch envia sem header.
//   - Body: {{1}}=nome (primeiro nome)
//   - Botões quick-reply: "Clique para gerar PIX" | "Falar com atendente"
//
// Filtra blacklist, opt-out e duplicidade via dispatch_status='sent'.
// =====================================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getLembreteCredentials, firstName } from "../_shared/whatsapp-cloud.ts";
import { loadBlacklist, loadOptouts, normalizeBlacklistPhone } from "../_shared/blacklist.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const TEMPLATE_NAME = Deno.env.get("LEMBRETE_D1_TEMPLATE") || "k2_isabela_lembrete_d1";
const TEMPLATE_LANG = Deno.env.get("LEMBRETE_D1_TEMPLATE_LANG") || "pt_BR";
const VIDEO_HANDLE = Deno.env.get("WHATSAPP_LEMBRETE_VIDEO_ID") || ""; // media id da Meta
const VIDEO_URL = Deno.env.get("WHATSAPP_LEMBRETE_VIDEO_URL") || ""; // link publico do mp4

const GRAPH_VERSION = "v21.0";
const IXC_BASE = "https://sistemak2.com.br/webservice/v1";

// Rede de segurança contra pagamentos ocorridos DEPOIS do lembrete-vencimento-sync:
// consulta o IXC em tempo real p/ um lote de titulos e devolve os IDs já quitados
// (status R ou data_pagamento preenchida). Sem isto, clientes que pagaram entre a
// última sincronização do k2cob_titulos_historico e o disparo recebem lembrete
// indevido — foi o que aconteceu no ciclo do dia 15.
async function ixcTitulosPagos(ixcToken: string, tituloIds: string[]): Promise<Set<string>> {
  const pagos = new Set<string>();
  const ids = tituloIds.filter(Boolean);
  if (ids.length === 0) return pagos;
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const params = new URLSearchParams({
      qtype: "fn_areceber.id",
      query: chunk.join(","),
      oper: "IN",
      page: "1",
      rp: String(chunk.length),
      sortname: "fn_areceber.id",
      sortorder: "asc",
    });
    try {
      const res = await fetch(`${IXC_BASE}/fn_areceber`, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: `Basic ${btoa(ixcToken)}`,
          ixcsoft: "listar",
        },
        body: params.toString(),
      });
      const text = await res.text();
      if (!res.ok) {
        console.warn(`[dispatch] IXC pagos ${res.status}: ${text.slice(0, 200)}`);
        continue;
      }
      const j = JSON.parse(text);
      const regs: any[] = Array.isArray(j?.registros) ? j.registros : [];
      for (const r of regs) {
        const dp = String(r?.data_pagamento ?? "").trim();
        const st = String(r?.status ?? "").trim().toUpperCase();
        const dpValido = dp && dp !== "0000-00-00" && dp !== "0000-00-00 00:00:00";
        if (dpValido || st === "R" || st === "C") pagos.add(String(r.id));
      }
    } catch (e) {
      console.warn(`[dispatch] IXC pagos chunk falhou: ${(e as any)?.message}`);
    }
  }
  return pagos;
}

async function sendSorteTemplate(opts: {
  creds: { token: string; phoneNumberId: string };
  phone: string;
  nomePrimeiro: string;
}): Promise<{ ok: boolean; messageId?: string; error?: string; status: number }> {
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${opts.creds.phoneNumberId}/messages`;
  const components: Array<Record<string, unknown>> = [];
  if (VIDEO_HANDLE) {
    components.push({
      type: "header",
      parameters: [{ type: "video", video: { id: VIDEO_HANDLE } }],
    });
  } else if (VIDEO_URL) {
    components.push({
      type: "header",
      parameters: [{ type: "video", video: { link: VIDEO_URL } }],
    });
  }
  components.push({
    type: "body",
    parameters: [{ type: "text", text: opts.nomePrimeiro || "cliente" }],
  });
  const body = {
    messaging_product: "whatsapp",
    to: opts.phone,
    type: "template",
    template: {
      name: TEMPLATE_NAME,
      language: { code: TEMPLATE_LANG },
      components,
    },
  };
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${opts.creds.token}` },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    clearTimeout(to);
    const j = await res.json().catch(() => ({}));
    return {
      ok: res.ok,
      status: res.status,
      messageId: j?.messages?.[0]?.id,
      error: res.ok ? undefined : `HTTP ${res.status}: ${JSON.stringify(j?.error || j).slice(0, 300)}`,
    };
  } catch (e) {
    clearTimeout(to);
    return { ok: false, status: 0, error: (e as any)?.message || String(e) };
  }
}

// Texto preview usado no espelho da conversa (histórico do agente humano).
function templatePreview(nome: string): string {
  const n = nome || "cliente";
  return (
    `Olá, ${n}! seu boleto da internet K2 está próximo do vencimento.\n\n` +
    `Com a campanha *Sua Sorte em Dia*, são 10 ganhadores por mês levando prêmios de até R$ 500 em dinheiro.\n\n` +
    `⏰ Pagar em dia você já garante sua participação\n` +
    `✔️ Mantenha sua fatura K2 em dia.\n` +
    `✔️ Receba seu número da sorte passando o mês sem atraso.\n` +
    `✔️ Concorra aos prêmios!\n\n` +
    `A participação é automática: fechou o mês sem atraso, já está concorrendo.\n\n` +
    `Regulamento: k2network.com.br/sorteemdia\n\n` +
    `[botões]  Clique para gerar PIX  |  Falar com atendente`
  );
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supa = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const creds = getLembreteCredentials();
  if (!creds) {
    return new Response(JSON.stringify({ error: "WHATSAPP_LEMBRETE_PHONE_ID nao configurado" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const body = await req.json().catch(() => ({}));
  const limit = Math.min(Math.max(Number(body?.limit ?? 50), 1), 500);
  const dryRun = !!body?.dry_run;
  const force = !!body?.force;
  const ids: string[] = Array.isArray(body?.ids) ? body.ids.filter((x: unknown) => typeof x === "string") : [];
  // Data-alvo = hoje SP (permite override via ?date=YYYY-MM-DD para replay)
  const hojeSP = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const dataDisparo: string = typeof body?.date === "string" ? body.date : hojeSP;

  // Janela de disparo do bot: segunda a sábado, 09h às 20h America/Sao_Paulo.
  // Disparos manuais (ids) ou force=true (retentativa/replay) ignoram a janela.
  const spFmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false, weekday: "short",
  }).formatToParts(new Date());
  const horaSP = Number(spFmt.find(p => p.type === "hour")?.value ?? "0") % 24;
  const wdSP = spFmt.find(p => p.type === "weekday")?.value ?? "";
  const isSunday = wdSP === "Sun";
  if (!force && ids.length === 0 && (isSunday || horaSP < 9 || horaSP >= 20)) {
    return new Response(JSON.stringify({
      ok: true, skipped: "outside_window",
      reason: "fora do horário do bot (seg-sáb 9h-20h SP)",
      horaSP, weekdaySP: wdSP, sent: 0, failed: 0,
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const bl = await loadBlacklist(supa);
  const optouts = await loadOptouts(supa);

  let query = supa
    .from("lembrete_vencimento_alvo")
    .select("id, ixc_contract_id, ixc_client_id, ixc_titulo_id, phone, client_name, valor, data_vencimento")
    .eq("dispatch_status", "pending")
    // Segurança extra: nunca redisparar alvo que já foi encerrado pelo bot
    // (cliente clicou em PIX, atendente, opt-out, etc.). O sync pode reverter
    // dispatch_status para 'pending' num novo ciclo — este filtro impede o
    // re-envio mesmo assim.
    .eq("encerrado_bot", false)
    .is("motivo_encerramento", null)
    .not("phone", "is", null)
    .neq("phone", "");

  if (ids.length > 0) {
    query = query.in("id", ids).limit(ids.length);
  } else {
    query = query.eq("data_disparo", dataDisparo).order("data_vencimento", { ascending: true }).limit(limit * 3);
  }
  const { data: alvos, error } = await query;

  if (error) {
    return new Response(JSON.stringify({ error: error.message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  // === Rede de segurança: consulta IXC em tempo real p/ descartar títulos já pagos. ===
  // O k2cob_titulos_historico pode estar desatualizado (o sync do lembrete usa dados
  // de dias atrás), então validamos aqui no momento do envio.
  const ixcToken = Deno.env.get("DEVLEM1_API_TOKEN") || "";
  let pagosSet = new Set<string>();
  if (ixcToken && (alvos ?? []).length > 0 && !dryRun) {
    const idsCheck = Array.from(new Set((alvos as any[]).map((a) => String(a.ixc_titulo_id || "")).filter(Boolean)));
    pagosSet = await ixcTitulosPagos(ixcToken, idsCheck);
    if (pagosSet.size > 0) {
      console.log(`[dispatch] IXC guard descartou ${pagosSet.size} títulos já pagos de ${idsCheck.length} verificados`);
    }
  }

  const results: any[] = [];
  let sent = 0;
  let skipped = 0;

  for (const alvo of (alvos ?? []) as any[]) {
    if (sent >= limit) break;
    if (pagosSet.has(String(alvo.ixc_titulo_id || ""))) {
      await supa.from("lembrete_vencimento_alvo").update({
        dispatch_status: "skipped", dispatch_reason: "ixc_pago",
        encerrado_bot: true, motivo_encerramento: "pago_pre_disparo",
      }).eq("id", alvo.id);
      skipped++; results.push({ id: alvo.id, skipped: "ixc_pago" });
      continue;
    }
    const phoneE164 = normalizeBlacklistPhone(alvo.phone);
    if (bl.has({ phone: phoneE164, clientId: alvo.ixc_client_id, contractId: alvo.ixc_contract_id })) {
      await supa.from("lembrete_vencimento_alvo").update({
        dispatch_status: "skipped", dispatch_reason: "blacklist",
      }).eq("id", alvo.id);
      skipped++; results.push({ id: alvo.id, skipped: "blacklist" });
      continue;
    }
    if (phoneE164 && optouts.has(phoneE164)) {
      await supa.from("lembrete_vencimento_alvo").update({
        dispatch_status: "skipped", dispatch_reason: "optout",
      }).eq("id", alvo.id);
      skipped++; results.push({ id: alvo.id, skipped: "optout" });
      continue;
    }

    const nomePrimeiro = firstName(alvo.client_name) || "cliente";

    if (dryRun) {
      results.push({ id: alvo.id, phone: phoneE164, nome: nomePrimeiro, dry_run: true });
      sent++;
      continue;
    }

    const send = await sendSorteTemplate({ creds, phone: phoneE164, nomePrimeiro });

    if (!send.ok) {
      await supa.from("lembrete_vencimento_alvo").update({
        dispatch_status: "failed", dispatch_reason: (send.error || "meta_error").slice(0, 250),
      }).eq("id", alvo.id);
      await supa.from("lembrete_vencimento_outreach").upsert({
        alvo_id: alvo.id,
        ixc_contract_id: alvo.ixc_contract_id,
        ixc_client_id: alvo.ixc_client_id,
        phone: phoneE164,
        template_name: TEMPLATE_NAME,
        wa_status: "failed",
        wa_error: (send.error || "").slice(0, 500),
      }, { onConflict: "alvo_id" });
      results.push({ id: alvo.id, ok: false, error: send.error });
      continue;
    }

    // Usa uma conversa própria da fila Lembrete D-1. Não reaproveita conversa
    // de outras filas por telefone (renov_ia, renovacao, agenda, k2cob etc.),
    // senão o card/modal do D-1 passa a listar atendimentos que pertencem a
    // outro fluxo e o bot grava respostas no histórico errado.
    let conversationId: string | null = null;
    const { data: existing } = await supa
      .from("whatsapp_conversations")
      .select("id")
      .eq("phone", phoneE164)
      .eq("queue_key", "lembrete_d1")
      .not("status", "in", "(closed,encerrada,encerrado,finalizado,finalizada)")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existing?.id) {
      conversationId = (existing as any).id;
    } else {
      const { data: created, error: convErr } = await supa
        .from("whatsapp_conversations")
        .insert({
          phone: phoneE164,
          // Fica em 'aguardando' — só vira 'encerrada' quando o bot enviar o PIX
          // (fluxo em lembrete-vencimento-ai-respond) ou o operador encerrar.
          status: "aguardando",
          queue_key: "lembrete_d1",
          human_handoff: false,
        })
        .select("id").maybeSingle();
      if (convErr) {
        console.error("lembrete-dispatch: falha ao criar whatsapp_conversations", convErr);
      }
      conversationId = (created as any)?.id ?? null;
    }

    if (conversationId) {
      await supa.from("whatsapp_messages").insert({
        conversation_id: conversationId,
        role: "assistant",
        content: templatePreview(nomePrimeiro),
        wa_message_id: send.messageId ?? null,
        status: "sent",
        metadata: {
          kind: "lembrete_d1_template",
          template: TEMPLATE_NAME,
          wa_message_id: send.messageId,
          alvo_id: alvo.id,
          persona: "isabela",
        },
      });
    }

    await supa.from("lembrete_vencimento_alvo").update({
      dispatch_status: "sent",
      wa_message_id: send.messageId ?? null,
      conversation_id: conversationId,
      dispatched_at: new Date().toISOString(),
    }).eq("id", alvo.id);

    await supa.from("lembrete_vencimento_outreach").upsert({
      alvo_id: alvo.id,
      ixc_contract_id: alvo.ixc_contract_id,
      ixc_client_id: alvo.ixc_client_id,
      phone: phoneE164,
      template_name: TEMPLATE_NAME,
      wa_message_id: send.messageId ?? null,
      wa_status: "sent",
      wa_error: null,
      conversation_id: conversationId,
    }, { onConflict: "alvo_id" });

    sent++;
    results.push({ id: alvo.id, ok: true, messageId: send.messageId });
  }

  return new Response(JSON.stringify({ ok: true, data_disparo: dataDisparo, sent, skipped, results }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
});
