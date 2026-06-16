// k2cob-promote-eligible: one-shot. Varre a fila (status='aguardando' vindas
// dos disparos automáticos) e, para os primeiros N contratos cujo IXC tem PIX
// vinculado, envia o EMV pelo bot e move a conversa para 'aguardando_pagamento'
// (origem='click_pix_pilot'), simulando o caminho do clique no botão.
//
// Body: { limit?: number, dry_run?: boolean, max_scan?: number }
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { fetchPixForContract } from "../_shared/ixc-pix.ts";
import { adminLogin } from "../_shared/ixc-session.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

async function sendWA(token: string, phoneId: string, to: string, body: string) {
  const r = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      type: "text",
      text: { body, preview_url: false },
    }),
  });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, id: j?.messages?.[0]?.id ?? null, error: j?.error?.message ?? null };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") || Deno.env.get("IXC_API_TOKEN") || "";
    const WA_TOKEN = Deno.env.get("WHATSAPP_ACCESS_TOKEN")!;
    const WA_PHONE_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID")!;
    if (!IXC_TOKEN) {
      return new Response(JSON.stringify({ error: "missing_ixc_token" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const body = await req.json().catch(() => ({} as any));
    const limit = Math.max(1, Math.min(20, Number(body?.limit ?? 10)));
    const maxScan = Math.max(limit, Math.min(100, Number(body?.max_scan ?? 60)));
    const dryRun = !!body?.dry_run;

    const { data: convs, error: qErr } = await admin
      .from("k2cob_conversations")
      .select("id, phone, client_name, ixc_client_id, ixc_contract_id, status, origem, assigned_to")
      .eq("status", "aguardando")
      .eq("origem", "disparo_template_auto")
      .is("assigned_to", null)
      .order("last_inbound_at", { ascending: false })
      .limit(maxScan);

    // Busca status dos contratos para saber quem está bloqueado (CA)
    const contractIds = (convs ?? []).map((c: any) => String(c.ixc_contract_id)).filter(Boolean);
    const { data: alvosStatus } = await admin
      .from("k2cob_contratos_alvo")
      .select("ixc_contract_id, status_internet")
      .in("ixc_contract_id", contractIds);
    const bloqueadoMap = new Map<string, boolean>();
    for (const a of (alvosStatus ?? [])) {
      bloqueadoMap.set(String(a.ixc_contract_id), a.status_internet === "CA");
    }
    if (qErr) {
      return new Response(JSON.stringify({ error: "query_failed", details: qErr.message }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Excluir clientes que já estão em qualquer conversa "aguardando_pagamento"
    // (mesmo telefone OU mesmo contrato) — não duplicar entre cards.
    const { data: jaAg } = await admin
      .from("k2cob_conversations")
      .select("phone, ixc_contract_id")
      .eq("status", "aguardando_pagamento");
    const phonesJa = new Set((jaAg ?? []).map((r: any) => String(r.phone || "")).filter(Boolean));
    const contratosJa = new Set((jaAg ?? []).map((r: any) => String(r.ixc_contract_id || "")).filter(Boolean));
    const elegiveis = (convs ?? []).filter((c: any) =>
      !phonesJa.has(String(c.phone || "")) &&
      !contratosJa.has(String(c.ixc_contract_id || "")),
    );

    const results: any[] = [];
    let promoted = 0;
    let sessionCookie = "";
    const ixcUser = Deno.env.get("IXC_ADMIN_USERNAME") || "";
    const ixcPass = Deno.env.get("IXC_ADMIN_PASSWORD") || "";
    async function ensureSession() {
      if (sessionCookie) return;
      if (!ixcUser || !ixcPass) return;
      const login = await adminLogin(ixcUser, ixcPass);
      if (login.ok) sessionCookie = login.cookie;
    }
    await ensureSession();

    // Cota piloto: manter sempre 40 conversas ATIVAS no card "Aguardando
    // pagamento" com origem='click_pix_pilot'. Quando uma conversa é
    // encerrada (status != 'aguardando_pagamento'), o slot abre e a próxima
    // execução promove outro cliente para preencher.
    const PILOT_CAP = 40;
    const { count: pilotCountInitial } = await admin
      .from("k2cob_conversations")
      .select("id", { count: "exact", head: true })
      .eq("origem", "click_pix_pilot")
      .eq("status", "aguardando_pagamento");
    if (Number(pilotCountInitial ?? 0) >= PILOT_CAP) {
      return new Response(
        JSON.stringify({
          ok: true,
          skipped: "pilot_quota_reached",
          pilot_count: pilotCountInitial,
          pilot_cap: PILOT_CAP,
          promoted: 0,
          results: [],
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    for (const conv of elegiveis) {
      if (promoted >= limit) break;
      // Re-checa a cota a cada iteração (pode estourar dentro do loop)
      const { count: pilotNow } = await admin
        .from("k2cob_conversations")
        .select("id", { count: "exact", head: true })
        .eq("origem", "click_pix_pilot")
        .eq("status", "aguardando_pagamento");
      if (Number(pilotNow ?? 0) >= PILOT_CAP) break;
      const item: any = {
        conv_id: conv.id,
        phone: conv.phone,
        name: conv.client_name,
        contract: conv.ixc_contract_id,
      };

      let pix = await fetchPixForContract(IXC_TOKEN, conv.ixc_contract_id, { sessionCookie });
      // sessão IXC expira após ~5min de inatividade — reloga uma vez e tenta de novo
      if (!pix.ok && /sess(ã|a)o|session/i.test(String(pix.error || ""))) {
        sessionCookie = "";
        await ensureSession();
        pix = await fetchPixForContract(IXC_TOKEN, conv.ixc_contract_id, { sessionCookie });
      }

      // Atualiza cache do alvo (mesmo em falha — registra erro)
      await admin
        .from("k2cob_contratos_alvo")
        .update({
          pix_emv: pix.ok ? (pix.code ?? null) : null,
          pix_valor: pix.valor ?? null,
          pix_vencimento: pix.vencimento ?? null,
          pix_titulo_id: pix.tituloId ?? null,
          pix_cached_at: new Date().toISOString(),
          pix_last_error: pix.ok ? null : (pix.error ?? "unknown"),
        })
        .eq("ixc_contract_id", String(conv.ixc_contract_id));

      if (!pix.ok || !pix.code) {
        item.skipped = pix.error || "no_pix";
        results.push(item);
        continue;
      }

      item.titulo = pix.tituloId;
      item.valor = pix.valor;
      item.valor_original = pix.valorOriginal ?? null;
      item.multa = pix.multa ?? null;
      item.juros = pix.juros ?? null;

      if (dryRun) {
        item.would_promote = true;
        results.push(item);
        promoted++;
        continue;
      }

      const firstName = String(conv.client_name || "").split(/\s+/)[0] || "tudo bem";
      const encargos = [
        pix.valorOriginal ? `orig. R$${pix.valorOriginal}` : null,
        pix.multa && pix.multa !== "0,00" ? `multa R$${pix.multa}` : null,
        pix.juros && pix.juros !== "0,00" ? `juros R$${pix.juros}` : null,
      ].filter(Boolean).join(" + ");
      const isBloqueado = bloqueadoMap.get(String(conv.ixc_contract_id)) === true;
      const pixCodeText = String(pix.code).replace(/`/g, "").trim();
      const replyText =
        `Aqui está, ${firstName}! 💙\n\n` +
        `*PIX (copia e cola)* — Valor atualizado R$${pix.valor}${encargos ? ` (${encargos})` : ""} · Venc. ${pix.vencimento}\n` +
        `Beneficiário: K2 Network\n\n` +
        `Vou te enviar o código PIX na próxima mensagem para ficar fácil de copiar.\n\n` +
        `Depois é só colar no app do seu banco, na opção *Pix Copia e Cola*.` +
        (isBloqueado ? ` A reativação é automática assim que o pagamento for identificado. 🙏` : "");

      const send = await sendWA(WA_TOKEN, WA_PHONE_ID, conv.phone, replyText);
      if (!send.ok) {
        item.error = `wa_send:${send.error || "fail"}`;
        results.push(item);
        continue;
      }
      const sendPix = await sendWA(WA_TOKEN, WA_PHONE_ID, conv.phone, pixCodeText);
      if (!sendPix.ok) {
        item.error = `wa_send_pix:${sendPix.error || "fail"}`;
        results.push(item);
        continue;
      }

      const nowIso = new Date().toISOString();

      // Garantido pelo gate no topo do loop: aqui sempre é pilot.
      const convPatch: Record<string, unknown> = {
        status: "aguardando_pagamento",
        origem: "click_pix_pilot",
        assigned_to: null,
        assigned_at: null,
        last_message_at: nowIso,
        pix_sent_at: nowIso,
        pix_titulo_id: pix.tituloId ?? null,
        payment_confirmed_at: null,
      };

      await admin.from("k2cob_conversations").update(convPatch).eq("id", conv.id);
      // Limpa telemetria de checagem (fora do realtime)
      await admin
        .from("k2cob_payment_checks")
        .delete()
        .eq("conversation_id", conv.id);

      await admin.from("k2cob_messages").insert([
        {
          conversation_id: conv.id,
          direction: "outbound",
          body: replyText,
          wa_message_id: send.id,
          wa_status: "sent",
        },
        {
          conversation_id: conv.id,
          direction: "outbound",
          body: pixCodeText,
          wa_message_id: sendPix.id,
          wa_status: "sent",
        },
      ]);

      item.sent = true;
      item.pilot = true;
      results.push(item);
      promoted++;
    }

    return new Response(
      JSON.stringify({ ok: true, promoted, scanned: (convs ?? []).length, results }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("[k2cob-promote-eligible] error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
