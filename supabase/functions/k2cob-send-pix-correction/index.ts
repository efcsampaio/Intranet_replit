// k2cob-send-pix-correction: envia mensagem de retratação com o valor correto
// para os clientes que receberam o rótulo PIX inflado (bug fmtMoney).
//
// Body: { conversation_ids?: string[], dry_run?: boolean, since?: string (ISO) }
// Default: pega todas conversas origem='click_pix_pilot' com pix_sent_at >= hoje (SP).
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

function startOfTodaySP(): string {
  const nowSP = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  nowSP.setHours(0, 0, 0, 0);
  return nowSP.toISOString();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") || Deno.env.get("IXC_API_TOKEN") || "";
    const WA_TOKEN = Deno.env.get("WHATSAPP_ACCESS_TOKEN")!;
    const WA_PHONE_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID")!;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const body = await req.json().catch(() => ({} as any));
    const dryRun = !!body?.dry_run;
    const since = body?.since || startOfTodaySP();

    let q = admin
      .from("k2cob_conversations")
      .select("id, phone, client_name, ixc_contract_id, pix_sent_at, origem, status")
      .eq("origem", "click_pix_pilot")
      .gte("pix_sent_at", since);
    if (Array.isArray(body?.conversation_ids) && body.conversation_ids.length) {
      q = q.in("id", body.conversation_ids);
    }
    const { data: convs, error: qErr } = await q;
    if (qErr) {
      return new Response(JSON.stringify({ error: "query_failed", details: qErr.message }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const results: any[] = [];
    let sessionCookie = "";
    const ixcUser = Deno.env.get("IXC_ADMIN_USERNAME") || "";
    const ixcPass = Deno.env.get("IXC_ADMIN_PASSWORD") || "";
    if (ixcUser && ixcPass) {
      const login = await adminLogin(ixcUser, ixcPass);
      if (login.ok) sessionCookie = login.cookie;
    }
    for (const conv of convs ?? []) {
      const item: any = {
        conv_id: conv.id,
        name: conv.client_name,
        phone: conv.phone,
        contract: conv.ixc_contract_id,
      };

      const pix = await fetchPixForContract(IXC_TOKEN, conv.ixc_contract_id, { sessionCookie });
      if (!pix.ok || !pix.valor) {
        item.skipped = pix.error || "no_valor";
        results.push(item);
        continue;
      }

      // Atualiza cache com valor correto
      await admin
        .from("k2cob_contratos_alvo")
        .update({
          pix_valor: pix.valor,
          pix_vencimento: pix.vencimento ?? null,
          pix_emv: pix.code ?? null,
          pix_titulo_id: pix.tituloId ?? null,
          pix_cached_at: new Date().toISOString(),
          pix_last_error: null,
        })
        .eq("ixc_contract_id", String(conv.ixc_contract_id));

      item.valor_correto = pix.valor;
      item.valor_original = pix.valorOriginal ?? null;
      item.multa = pix.multa ?? null;
      item.juros = pix.juros ?? null;

      if (dryRun) {
        item.would_send = true;
        results.push(item);
        continue;
      }

      const firstName = String(conv.client_name || "").split(/\s+/)[0] || "tudo bem";
      const encargos = [
        pix.valorOriginal ? `original R$${pix.valorOriginal}` : null,
        pix.multa && pix.multa !== "0,00" ? `multa R$${pix.multa}` : null,
        pix.juros && pix.juros !== "0,00" ? `juros R$${pix.juros}` : null,
      ].filter(Boolean).join(" + ");
      const text =
        `Oi, ${firstName}! 💙\n\n` +
        `Passei pra corrigir o valor informado antes — desculpa pela confusão. 🙏\n\n` +
        `O *valor atualizado do PIX* é *R$${pix.valor}*${encargos ? ` (${encargos})` : ""}.\n\n` +
        `Agora estou lendo o valor final diretamente do QR dinâmico do banco, já com os encargos do dia quando existirem.\n\n` +
        `Qualquer dúvida é só responder por aqui. Obrigada pela paciência! 💙\n` +
        `_K2 Network_`;

      const send = await sendWA(WA_TOKEN, WA_PHONE_ID, conv.phone, text);
      if (!send.ok) {
        item.error = `wa_send:${send.error || "fail"}`;
        results.push(item);
        continue;
      }

      await admin.from("k2cob_messages").insert({
        conversation_id: conv.id,
        direction: "outbound",
        body: text,
        wa_message_id: send.id,
        wa_status: "sent",
      });

      item.sent = true;
      results.push(item);
    }

    return new Response(
      JSON.stringify({ ok: true, total: (convs ?? []).length, results }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("[k2cob-send-pix-correction] error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
