// lembrete-sorte-em-dia-ultima-chamada
// =====================================================================
// Última chamada da campanha "Sua Sorte em Dia".
// Alvo: clientes cujo boleto vence hoje (America/Sao_Paulo) e que já
// receberam o D-1 mas NÃO interagiram (não clicaram em PIX, não pediram
// atendente e não foram encerrados pelo bot).
//
// Template Meta: lembrete_sorte_em_dia_ultima_chamada_v1 (pt_BR)
//   Header {{1}} = primeiro nome
//   Body   {{1}} = data de vencimento dd/mm
//          {{2}} = primeiro nome
//   Botões: quick-reply "Quero receber o PIX", "Falar com atendente",
//           "Já paguei" + URL do regulamento (fixo no template).
//
// Reaproveita a conversa lembrete_d1 do cliente para que o clique em
// PIX/atendente caia no mesmo bot (lembrete-vencimento-ai-respond).
// =====================================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getLembreteCredentials, firstName } from "../_shared/whatsapp-cloud.ts";
import { loadBlacklist, loadOptouts, normalizeBlacklistPhone } from "../_shared/blacklist.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const TEMPLATE_NAME =
  Deno.env.get("LEMBRETE_ULTIMA_CHAMADA_TEMPLATE") ||
  "lembrete_sorte_em_dia_ultima_chamada_v1";
const TEMPLATE_LANG =
  Deno.env.get("LEMBRETE_ULTIMA_CHAMADA_TEMPLATE_LANG") || "pt_BR";
const GRAPH_VERSION = "v21.0";

function formatVencimento(iso: string | null): string {
  if (!iso) return "hoje";
  const [_, m, d] = iso.split("-");
  return `${d}/${m}`;
}

async function sendTemplate(opts: {
  creds: { token: string; phoneNumberId: string };
  phone: string;
  nomePrimeiro: string;
  dataVencimento: string;
}): Promise<{ ok: boolean; messageId?: string; error?: string; status: number }> {
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${opts.creds.phoneNumberId}/messages`;
  const body = {
    messaging_product: "whatsapp",
    to: opts.phone,
    type: "template",
    template: {
      name: TEMPLATE_NAME,
      language: { code: TEMPLATE_LANG },
      components: [
        {
          type: "body",
          parameters: [
            { type: "text", text: opts.nomePrimeiro },
            { type: "text", text: opts.dataVencimento },
          ],
        },
      ],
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
      error: res.ok
        ? undefined
        : `HTTP ${res.status}: ${JSON.stringify(j?.error || j).slice(0, 300)}`,
    };
  } catch (e) {
    clearTimeout(to);
    return { ok: false, status: 0, error: (e as any)?.message || String(e) };
  }
}

function templatePreview(nome: string, data: string): string {
  return (
    `⏰ *Última chance, ${nome}!*\n\n` +
    `Hoje é o último dia pra você garantir sua participação na Campanha *Sorte em Dia* da K2 Network deste mês. 🍀\n\n` +
    `Seu título com vencimento em *${data}* precisa ser pago até hoje pra você concorrer aos prêmios do sorteio — quem paga em dia, concorre. Simples assim. 💙\n\n` +
    `Se preferir receber o PIX na hora, é só responder *QUERO PIX* aqui mesmo.\n\n` +
    `Não fique de fora dessa!\n\n` +
    `[botões]  Quero receber o PIX  |  Falar com atendente  |  Já paguei`
  );
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supa = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
  const creds = getLembreteCredentials();
  if (!creds) {
    return new Response(
      JSON.stringify({ error: "WHATSAPP_LEMBRETE_PHONE_ID não configurado" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  const body = await req.json().catch(() => ({}));
  const limit = Math.min(Math.max(Number(body?.limit ?? 200), 1), 1500);
  const dryRun = !!body?.dry_run;
  const force = !!body?.force;
  const ids: string[] = Array.isArray(body?.ids)
    ? body.ids.filter((x: unknown) => typeof x === "string")
    : [];

  const hojeSP = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const dataVenc: string = typeof body?.date === "string" ? body.date : hojeSP;

  // Janela: seg-sáb 09h-17h SP (fluxo precisa terminar até 17h). Ignora se force ou ids.
  const spFmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    hour12: false,
    weekday: "short",
  }).formatToParts(new Date());
  const horaSP = Number(spFmt.find((p) => p.type === "hour")?.value ?? "0") % 24;
  const wdSP = spFmt.find((p) => p.type === "weekday")?.value ?? "";
  const isSunday = wdSP === "Sun";
  if (!force && ids.length === 0 && (isSunday || horaSP < 9 || horaSP >= 17)) {
    return new Response(
      JSON.stringify({
        ok: true,
        skipped: "outside_window",
        reason: "fora do horário (seg-sáb 9h-17h SP)",
        horaSP,
        weekdaySP: wdSP,
        sent: 0,
        failed: 0,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  const bl = await loadBlacklist(supa);
  const optouts = await loadOptouts(supa);

  // Alvos: vencimento = hoje SP, dispatch_status IN (sent, pending) — ou seja,
  // já foi enviado o D-1 ontem OU está pendente. encerrado_bot=false garante
  // que o cliente NÃO clicou em PIX, atendente, opt-out ou similar.
  let alvos: any[] = [];
  if (ids.length > 0) {
    const { data, error } = await supa
      .from("lembrete_vencimento_alvo")
      .select("id, ixc_contract_id, ixc_client_id, phone, client_name, data_vencimento")
      .eq("data_vencimento", dataVenc)
      .in("dispatch_status", ["sent", "pending"])
      .eq("encerrado_bot", false)
      .is("motivo_encerramento", null)
      .not("phone", "is", null)
      .neq("phone", "")
      .in("id", ids)
      .limit(ids.length);
    if (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    alvos = data ?? [];
  } else {
    // Pagina para escapar do cap de 1000 do PostgREST. Sem paginar, sempre
    // pegávamos os mesmos 1000 primeiros — depois que viravam outreach,
    // todo o restante da fila ficava invisível e o dispatcher travava.
    const PAGE = 1000;
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await supa
        .from("lembrete_vencimento_alvo")
        .select("id, ixc_contract_id, ixc_client_id, phone, client_name, data_vencimento")
        .eq("data_vencimento", dataVenc)
        .in("dispatch_status", ["sent", "pending"])
        .eq("encerrado_bot", false)
        .is("motivo_encerramento", null)
        .not("phone", "is", null)
        .neq("phone", "")
        .order("id")
        .range(offset, offset + PAGE - 1);
      if (error) {
        return new Response(JSON.stringify({ error: error.message }), {
          status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const rows = data ?? [];
      alvos.push(...rows);
      if (rows.length < PAGE) break;
      if (alvos.length >= 20000) break; // safety
    }
  }

  // Deduplica: pula quem já tem registro nesta campanha (última chamada).
  // Também paginado — sem isso o Set ficava truncado em 1000 registros.
  const jaSet = new Set<string>();
  {
    const PAGE = 1000;
    for (let offset = 0; ; offset += PAGE) {
      const { data } = await supa
        .from("lembrete_sorte_ultima_chamada_outreach")
        .select("alvo_id")
        .eq("data_vencimento", dataVenc)
        .order("alvo_id")
        .range(offset, offset + PAGE - 1);
      const rows = data ?? [];
      rows.forEach((r: any) => jaSet.add(r.alvo_id));
      if (rows.length < PAGE) break;
      if (jaSet.size >= 20000) break;
    }
  }

  // Pre-flight: pula quem já pagou. Consulta k2cob_titulos_historico pelos
  // contratos dos alvos e monta set de contratos com título pago na data.
  // Também marca esses alvos como encerrados para não voltarem em futuras runs.
  const contractIds = Array.from(
    new Set((alvos ?? []).map((a: any) => a.ixc_contract_id).filter(Boolean)),
  );
  const pagosSet = new Set<string>();
  for (let i = 0; i < contractIds.length; i += 500) {
    const chunk = contractIds.slice(i, i + 500);
    const { data: pagos } = await supa
      .from("k2cob_titulos_historico")
      .select("ixc_contract_id")
      .in("ixc_contract_id", chunk)
      .eq("data_vencimento", dataVenc)
      .not("data_pagamento", "is", null);
    (pagos ?? []).forEach((r: any) => pagosSet.add(String(r.ixc_contract_id)));
  }
  if (pagosSet.size > 0 && !dryRun) {
    await supa
      .from("lembrete_vencimento_alvo")
      .update({ encerrado_bot: true, motivo_encerramento: "pago" })
      .eq("data_vencimento", dataVenc)
      .in("ixc_contract_id", Array.from(pagosSet))
      .eq("encerrado_bot", false);
  }

  const results: any[] = [];
  let sent = 0;
  let skipped = 0;

  for (const alvo of (alvos ?? []) as any[]) {
    if (sent >= limit) break;
    if (jaSet.has(alvo.id)) {
      skipped++;
      results.push({ id: alvo.id, skipped: "ja_enviado" });
      continue;
    }
    if (pagosSet.has(String(alvo.ixc_contract_id))) {
      skipped++;
      results.push({ id: alvo.id, skipped: "pago" });
      continue;
    }
    const phoneE164 = normalizeBlacklistPhone(alvo.phone);
    if (
      bl.has({
        phone: phoneE164,
        clientId: alvo.ixc_client_id,
        contractId: alvo.ixc_contract_id,
      })
    ) {
      await supa.from("lembrete_sorte_ultima_chamada_outreach").upsert(
        {
          alvo_id: alvo.id,
          ixc_contract_id: alvo.ixc_contract_id,
          ixc_client_id: alvo.ixc_client_id,
          phone: phoneE164,
          template_name: TEMPLATE_NAME,
          wa_status: "skipped",
          wa_error: "blacklist",
          data_vencimento: alvo.data_vencimento,
        },
        { onConflict: "alvo_id" },
      );
      skipped++;
      results.push({ id: alvo.id, skipped: "blacklist" });
      continue;
    }
    if (phoneE164 && optouts.has(phoneE164)) {
      await supa.from("lembrete_sorte_ultima_chamada_outreach").upsert(
        {
          alvo_id: alvo.id,
          ixc_contract_id: alvo.ixc_contract_id,
          ixc_client_id: alvo.ixc_client_id,
          phone: phoneE164,
          template_name: TEMPLATE_NAME,
          wa_status: "skipped",
          wa_error: "optout",
          data_vencimento: alvo.data_vencimento,
        },
        { onConflict: "alvo_id" },
      );
      skipped++;
      results.push({ id: alvo.id, skipped: "optout" });
      continue;
    }

    const nomePrimeiro = firstName(alvo.client_name) || "cliente";
    const dataFmt = formatVencimento(alvo.data_vencimento);

    if (dryRun) {
      results.push({ id: alvo.id, phone: phoneE164, nome: nomePrimeiro, data: dataFmt, dry_run: true });
      sent++;
      continue;
    }

    const send = await sendTemplate({
      creds,
      phone: phoneE164,
      nomePrimeiro,
      dataVencimento: dataFmt,
    });

    if (!send.ok) {
      await supa.from("lembrete_sorte_ultima_chamada_outreach").upsert(
        {
          alvo_id: alvo.id,
          ixc_contract_id: alvo.ixc_contract_id,
          ixc_client_id: alvo.ixc_client_id,
          phone: phoneE164,
          template_name: TEMPLATE_NAME,
          wa_status: "failed",
          wa_error: (send.error || "").slice(0, 500),
          data_vencimento: alvo.data_vencimento,
        },
        { onConflict: "alvo_id" },
      );
      results.push({ id: alvo.id, ok: false, error: send.error });
      continue;
    }

    // Reaproveita a conversa lembrete_d1 (a mesma que o bot já usa).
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
      const { data: created } = await supa
        .from("whatsapp_conversations")
        .insert({
          phone: phoneE164,
          status: "aguardando",
          queue_key: "lembrete_d1",
          human_handoff: false,
        })
        .select("id")
        .maybeSingle();
      conversationId = (created as any)?.id ?? null;
    }

    if (conversationId) {
      await supa.from("whatsapp_messages").insert({
        conversation_id: conversationId,
        role: "assistant",
        content: templatePreview(nomePrimeiro, dataFmt),
        wa_message_id: send.messageId ?? null,
        status: "sent",
        metadata: {
          kind: "lembrete_sorte_ultima_chamada_template",
          template: TEMPLATE_NAME,
          wa_message_id: send.messageId,
          alvo_id: alvo.id,
          persona: "isabela",
          campanha: "sorte_em_dia_ultima_chamada",
        },
      });
    }

    await supa.from("lembrete_sorte_ultima_chamada_outreach").upsert(
      {
        alvo_id: alvo.id,
        ixc_contract_id: alvo.ixc_contract_id,
        ixc_client_id: alvo.ixc_client_id,
        phone: phoneE164,
        template_name: TEMPLATE_NAME,
        wa_message_id: send.messageId ?? null,
        wa_status: "sent",
        wa_error: null,
        conversation_id: conversationId,
        data_vencimento: alvo.data_vencimento,
      },
      { onConflict: "alvo_id" },
    );

    sent++;
    results.push({ id: alvo.id, ok: true, messageId: send.messageId });
  }

  return new Response(
    JSON.stringify({ ok: true, data_vencimento: dataVenc, sent, skipped, total_candidatos: alvos?.length ?? 0, results }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
});
