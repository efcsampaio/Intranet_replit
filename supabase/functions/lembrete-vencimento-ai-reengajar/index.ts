// lembrete-vencimento-ai-reengajar
// ============================================================================
// Reengaja clientes da campanha "Lembrete D-1 / Sorte em Dia" (persona Isabela)
// que RECEBERAM o template, tiveram alguma resposta (abrindo janela de 24h da
// Meta) e depois pararam de interagir. Envia texto free-form dentro da janela.
//
// Critérios:
//   - conversa com queue_key='lembrete_d1' e status != encerrada/closed
//   - último inbound existe e é < max_hours atrás (default 23h)
//   - último outbound do bot é POSTERIOR ao último inbound (bot foi o último a
//     falar; cliente não voltou)
//   - alvo não está encerrado (encerrado_bot=false / motivo_encerramento null)
//
// POST { dry_run?, only_phones?, max_hours?, limit?, force? }
// Metadata: kind='lembrete_d1_reengajamento' — o report do D-1 já conta.
// ============================================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getLembreteCredentials, sendText, firstName } from "../_shared/whatsapp-cloud.ts";
import { loadBlacklist, loadOptouts, normalizeBlacklistPhone } from "../_shared/blacklist.ts";
import { botDispatchGuard } from "../_shared/business-hours.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPERVISOR_PHONE = Deno.env.get("LEMBRETE_D1_SUPERVISOR_PHONE") || "5511981969605";

function buildMessage(nome: string): string {
  const saudacao = nome ? `Oi, ${nome}!` : "Oi!";
  return `${saudacao} Aqui é a Isabela da K2 Network 😊

Passando rapidinho para não te deixar perder o prêmio da campanha *Sua Sorte em Dia* deste mês — pagando a sua fatura em dia você já concorre a até *R$ 500* automaticamente. 🎁

Posso te ajudar a gerar o *PIX* agora ou tirar alguma dúvida sobre a fatura? Me responda com *"PIX"* que eu já envio o código pra você. 💙`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const creds = getLembreteCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ error: "WHATSAPP_LEMBRETE_PHONE_ID nao configurado" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const body = await req.json().catch(() => ({}));
    const dry_run: boolean = body.dry_run === true;
    const max_hours: number = Number(body.max_hours ?? 23);
    const limit: number = Math.min(Math.max(Number(body.limit ?? 80), 1), 300);
    const only_phones: string[] | null = Array.isArray(body.only_phones) ? body.only_phones : null;

    // Janela do bot (seg-sáb 9h-20h SP). force_window ignora.
    const guard = botDispatchGuard(body, corsHeaders);
    if (guard) return guard;

    const bl = await loadBlacklist(admin);
    const optouts = await loadOptouts(admin);

    const since = new Date(Date.now() - max_hours * 3600 * 1000).toISOString();

    // Conversas candidatas: fila lembrete_d1 abertas com atividade recente
    const { data: convs } = await admin
      .from("whatsapp_conversations")
      .select("id, phone, status, last_message_at")
      .eq("queue_key", "lembrete_d1")
      .gte("last_message_at", since)
      .not("status", "in", "(closed,encerrada,encerrado,finalizado,finalizada)")
      .order("last_message_at", { ascending: false })
      .limit(limit * 4);

    const results: any[] = [];
    let sent = 0;
    let skipped = 0;

    for (const conv of (convs ?? []) as any[]) {
      if (sent >= limit) break;
      if (only_phones && !only_phones.includes(conv.phone)) continue;

      const phoneE164 = normalizeBlacklistPhone(conv.phone);
      if (bl.has({ phone: phoneE164 })) { skipped++; results.push({ phone: conv.phone, skip: "blacklist" }); continue; }
      if (phoneE164 && optouts.has(phoneE164)) { skipped++; results.push({ phone: conv.phone, skip: "optout" }); continue; }

      // Confere última mensagem: precisa ter algum inbound recente E bot ter falado depois
      const { data: msgs } = await admin
        .from("whatsapp_messages")
        .select("role, created_at, metadata")
        .eq("conversation_id", conv.id)
        .order("created_at", { ascending: false })
        .limit(20);
      const rows = (msgs ?? []) as any[];
      const lastIn = rows.find((m) => m.role === "user");
      const lastOut = rows.find((m) => m.role === "assistant");
      if (!lastIn) { skipped++; results.push({ phone: conv.phone, skip: "sem_inbound" }); continue; }
      if (lastIn.created_at < since) { skipped++; results.push({ phone: conv.phone, skip: "fora_24h" }); continue; }
      // Bot precisa ter falado depois do cliente (cliente parou de responder)
      if (!lastOut || lastOut.created_at < lastIn.created_at) {
        skipped++; results.push({ phone: conv.phone, skip: "cliente_foi_ultimo" }); continue;
      }
      // Não enviar mais de 1 reengajamento por conversa
      const jaReenj = rows.find((m) => (m.metadata as any)?.kind === "lembrete_d1_reengajamento");
      if (jaReenj) { skipped++; results.push({ phone: conv.phone, skip: "ja_reengajado" }); continue; }

      // GUARD: alvo encerrado (PIX enviado, escalou p/ humano, opt-out)
      const { data: alvo } = await admin
        .from("lembrete_vencimento_alvo")
        .select("id, client_name, encerrado_bot, motivo_encerramento")
        .eq("conversation_id", conv.id)
        .maybeSingle();
      if ((alvo as any)?.encerrado_bot || (alvo as any)?.motivo_encerramento) {
        skipped++; results.push({ phone: conv.phone, skip: "alvo_encerrado" }); continue;
      }

      const nome = firstName((alvo as any)?.client_name || "");
      const message = buildMessage(nome);

      if (dry_run) {
        results.push({ phone: conv.phone, status: "dry_run", message });
        sent++;
        continue;
      }

      const send = await sendText({ creds, phone: phoneE164, text: message });
      if (!send.ok) {
        results.push({ phone: conv.phone, ok: false, error: send.error });
        continue;
      }

      await admin.from("whatsapp_messages").insert({
        conversation_id: conv.id,
        role: "assistant",
        content: message,
        wa_message_id: send.messageId ?? null,
        status: "sent",
        metadata: { kind: "lembrete_d1_reengajamento", persona: "isabela" },
      });

      // relay opcional ao supervisor
      await sendText({
        creds, phone: SUPERVISOR_PHONE,
        text: `[Lembrete D-1 · ${nome || conv.phone}] 🔁 Reengajamento enviado (janela 24h).`,
      }).catch(() => {});

      sent++;
      results.push({ phone: conv.phone, ok: true, message_id: send.messageId });
    }

    return new Response(JSON.stringify({ ok: true, sent, skipped, total: results.length, results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    console.error("[lembrete-vencimento-ai-reengajar]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
