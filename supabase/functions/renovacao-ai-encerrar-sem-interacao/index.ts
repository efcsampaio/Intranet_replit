// renovacao-ai-encerrar-sem-interacao
// Encerra conversas Renov_IA em dois cenários:
//
// 1) SUCESSO (renovado): cliente já assinou a renovação (contratos_renovacao
//    com status_negociacao='renovado' OU data_renovacao_ixc >= hoje-45d com
//    status_internet ∈ (A,CM,CA,FA)). Encerra com outcome='renovado'.
//
// 2) INSUCESSO (segunda chamada expirada): outreach de segunda chamada
//    enviado há >= 48h e sem NOVO inbound do cliente depois do disparo.
//    Encerra com outcome='sem_interacao_renov_ia' e devolve ao FINAL da fila
//    (contratos_renovacao.ultimo_contato_at = now()).
//
// POST { dry_run?: boolean, hours?: number (default 48), limit?: number }
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: any, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function phoneVariants(p: string): string[] {
  const d = (p || "").replace(/\D/g, "");
  const set = new Set<string>();
  if (!d) return [];
  set.add(d);
  if (d.startsWith("55") && d.length >= 12) set.add(d.slice(2));
  else if (d.length >= 10 && d.length <= 11) set.add("55" + d);
  return Array.from(set);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const body = await req.json().catch(() => ({}));
    const dry_run: boolean = body.dry_run === true;
    const hours: number = Math.max(1, Number(body.hours ?? 48));
    const limit: number = Math.min(1000, Number(body.limit ?? 400));
    const cutoff = new Date(Date.now() - hours * 3600_000).toISOString();
    const nowIso = new Date().toISOString();
    const todaySP = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
    const cutoff45 = new Date(Date.now() - 45 * 86400_000).toISOString().slice(0, 10);

    // ------------------------------------------------------------------
    // Bloco 1 — Conversas Renov_IA abertas
    // ------------------------------------------------------------------
    const { data: openConvs, error: eConv } = await admin
      .from("whatsapp_conversations")
      .select("id, phone, status, queue_key, last_message_at")
      .eq("queue_key", "renov_ia")
      .neq("status", "closed")
      .neq("status", "encerrada")
      .limit(5000);
    if (eConv) throw eConv;
    if (!openConvs?.length) return json({ ok: true, encerrados_sucesso: 0, encerrados_insucesso: 0, dry_run });

    const phoneSet = Array.from(new Set(openConvs.flatMap((c: any) => phoneVariants(c.phone))));

    // ------------------------------------------------------------------
    // Bloco 2 — Detectar quem já RENOVOU (sucesso)
    // ------------------------------------------------------------------
    // NOTE: com 913+ conversas abertas, phoneSet estoura o limite do `.in()`
    // do PostgREST (URL). Buscamos globalmente e filtramos em memória.
    const phoneSetKey = new Set(phoneSet);

    const { data: renovadosRows } = await admin
      .from("contratos_renovacao")
      .select("cliente_telefone, ixc_contrato_id, status_negociacao, data_renovacao_ixc, status_internet, status_contrato")
      .in("status_internet", ["A", "CM", "CA", "FA"])
      .in("status_contrato", ["A", "I", "N"])
      .gte("data_renovacao_ixc", cutoff45)
      .limit(20000);

    const renovadoByPhoneKey = new Map<string, any>();
    for (const r of renovadosRows ?? []) {
      const isRenovado = r.status_negociacao === "renovado" || (r.data_renovacao_ixc && r.data_renovacao_ixc >= cutoff45);
      if (!isRenovado) continue;
      const variants = phoneVariants(String(r.cliente_telefone || ""));
      if (!variants.some((v) => phoneSetKey.has(v))) continue;
      for (const v of variants) {
        if (!renovadoByPhoneKey.has(v)) renovadoByPhoneKey.set(v, r);
      }
    }

    // ------------------------------------------------------------------
    // Bloco 3 — Detectar quem recebeu SEGUNDA CHAMADA há >= 48h
    // ------------------------------------------------------------------
    const { data: segundas } = await admin
      .from("renovacao_outreach")
      .select("phone, renovacao_id, sent_at, template_name, metadata")
      .lte("sent_at", cutoff)
      .or("template_name.eq.renovacao_segunda_chamada_v1,metadata->>kind.eq.segunda_chamada")
      .order("sent_at", { ascending: false })
      .limit(20000);
    const segundaByPhoneKey = new Map<string, { sent_at: string; renovacao_id: string | null }>();
    for (const r of segundas ?? []) {
      const variants = phoneVariants(String(r.phone || ""));
      if (!variants.some((v) => phoneSetKey.has(v))) continue;
      for (const v of variants) {
        if (!segundaByPhoneKey.has(v)) segundaByPhoneKey.set(v, { sent_at: r.sent_at, renovacao_id: r.renovacao_id });
      }
    }

    // ------------------------------------------------------------------
    // Bloco 4 — Inbounds do cliente por conversa (para checar se houve resposta após segunda)
    // ------------------------------------------------------------------
    const convIds = openConvs.map((c: any) => c.id);
    const { data: msgs } = await admin
      .from("whatsapp_messages")
      .select("conversation_id, role, created_at")
      .in("conversation_id", convIds)
      .in("role", ["user", "client"])
      .order("created_at", { ascending: false })
      .limit(20000);
    const lastInboundByConv = new Map<string, string>();
    for (const m of msgs ?? []) {
      if (!lastInboundByConv.has(m.conversation_id)) lastInboundByConv.set(m.conversation_id, m.created_at);
    }

    // ------------------------------------------------------------------
    // Bloco 5 — Classificar e encerrar
    // ------------------------------------------------------------------
    let encerradosSucesso = 0;
    let encerradosInsucesso = 0;
    const results: any[] = [];
    let processed = 0;

    for (const c of openConvs as any[]) {
      if (processed >= limit) break;
      const variants = phoneVariants(c.phone);

      // 1) Sucesso — cliente já renovou
      let renov: any = null;
      for (const v of variants) { if (renovadoByPhoneKey.has(v)) { renov = renovadoByPhoneKey.get(v); break; } }
      if (renov) {
        processed++;
        if (!dry_run) {
          await admin.from("whatsapp_conversations").update({
            status: "closed",
            outcome: "renovado",
            closed_at: nowIso,
            closing_note: `Encerrado automaticamente: cliente já renovou no IXC (contrato ${renov.ixc_contrato_id}).`,
            human_handoff: false,
            last_message_at: nowIso,
          }).eq("id", c.id);
          await admin.from("whatsapp_messages").insert({
            conversation_id: c.id,
            role: "system",
            direction: "internal",
            content: `✅ Encerrado automaticamente — cliente já renovou no IXC (contrato ${renov.ixc_contrato_id}, data renovação ${renov.data_renovacao_ixc}).`,
            status: "sent",
            metadata: { kind: "renov_ia_auto_close_sucesso", ixc_contrato_id: renov.ixc_contrato_id },
          });
        }
        encerradosSucesso++;
        results.push({ conversation_id: c.id, phone: c.phone, outcome: "renovado", ixc: renov.ixc_contrato_id });
        continue;
      }

      // 2) Insucesso — recebeu segunda chamada há >=48h e não respondeu depois disso
      let seg: { sent_at: string; renovacao_id: string | null } | null = null;
      for (const v of variants) { if (segundaByPhoneKey.has(v)) { seg = segundaByPhoneKey.get(v)!; break; } }
      if (seg) {
        const lastIn = lastInboundByConv.get(c.id);
        const respondeuDepoisDaSegunda = !!(lastIn && lastIn > seg.sent_at);
        if (!respondeuDepoisDaSegunda) {
          processed++;
          if (!dry_run) {
            await admin.from("whatsapp_conversations").update({
              status: "closed",
              outcome: "sem_interacao_renov_ia",
              closed_at: nowIso,
              closing_note: "Encerrado automaticamente: cliente não interagiu após segunda chamada (>48h). Devolvido ao final do mailing.",
              human_handoff: false,
              last_message_at: nowIso,
            }).eq("id", c.id);
            if (seg.renovacao_id) {
              await admin.from("contratos_renovacao").update({ ultimo_contato_at: nowIso }).eq("id", seg.renovacao_id);
            }
            await admin.from("whatsapp_messages").insert({
              conversation_id: c.id,
              role: "system",
              direction: "internal",
              content: "🔚 Encerrado automaticamente — sem interação após segunda chamada (>48h). Contato devolvido ao final da fila de mailing.",
              status: "sent",
              metadata: { kind: "renov_ia_auto_close_insucesso", reason: "no_response_after_segunda" },
            });
          }
          encerradosInsucesso++;
          results.push({ conversation_id: c.id, phone: c.phone, outcome: "sem_interacao_renov_ia", renovacao_id: seg.renovacao_id });
        }
      }
    }

    return json({
      ok: true,
      open_conversas: openConvs.length,
      encerrados_sucesso: encerradosSucesso,
      encerrados_insucesso: encerradosInsucesso,
      total_encerrados: encerradosSucesso + encerradosInsucesso,
      dry_run,
      sample: results.slice(0, 20),
    });
  } catch (e: any) {
    console.error("[renovacao-ai-encerrar-sem-interacao]", e?.stack || e?.message || String(e));
    return json({ error: e?.message ?? String(e) }, 500);
  }
});
