// renovacao-ai-encerrar-sem-interacao
// Encerra conversas Renov_IA cujo cliente NÃO interagiu nem na primeira
// abordagem nem na segunda chamada, quando a segunda chamada já passou de 48h.
// - Marca whatsapp_conversations como closed (outcome='sem_interacao_renov_ia')
// - Atualiza contratos_renovacao.ultimo_contato_at = now() para que o contato
//   vá para o FINAL da fila de mailing (renovacao-bulk-pilot ordena asc nulls first).
//
// POST { dry_run?: boolean, hours?: number (default 48), limit?: number }

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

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
    const limit: number = Math.min(500, Number(body.limit ?? 200));
    const cutoff = new Date(Date.now() - hours * 3600_000).toISOString();

    // 1) Outreaches de SEGUNDA chamada com sent_at <= cutoff (>=48h).
    const { data: segundas, error: e1 } = await admin
      .from("renovacao_outreach")
      .select("phone, renovacao_id, sent_at, template_name, metadata")
      .lte("sent_at", cutoff)
      .or("template_name.eq.renovacao_segunda_chamada_v1,metadata->>kind.eq.segunda_chamada")
      .order("sent_at", { ascending: false })
      .limit(2000);
    if (e1) throw e1;

    // Deduplica por telefone mantendo a mais recente
    const segundaByPhone = new Map<string, { sent_at: string; renovacao_id: string | null }>();
    for (const r of segundas ?? []) {
      if (r.phone && !segundaByPhone.has(r.phone)) {
        segundaByPhone.set(r.phone, { sent_at: r.sent_at, renovacao_id: r.renovacao_id });
      }
    }
    const phones = Array.from(segundaByPhone.keys());
    if (!phones.length) {
      return json({ ok: true, candidates: 0, encerrados: 0, dry_run });
    }

    // 2) Conversas Renov_IA abertas para esses telefones.
    const { data: convs, error: e2 } = await admin
      .from("whatsapp_conversations")
      .select("id, phone, status, queue_key")
      .in("phone", phones)
      .eq("queue_key", "renov_ia")
      .neq("status", "closed")
      .limit(limit);
    if (e2) throw e2;
    if (!convs?.length) {
      return json({ ok: true, candidates: phones.length, encerrados: 0, dry_run });
    }

    const convIds = convs.map((c) => c.id);
    // 3) Inbounds (user) para essas conversas.
    const { data: msgs, error: e3 } = await admin
      .from("whatsapp_messages")
      .select("conversation_id, role, created_at")
      .in("conversation_id", convIds)
      .in("role", ["user", "client"]);
    if (e3) throw e3;
    const hasInbound = new Set((msgs ?? []).map((m: any) => m.conversation_id));

    const semInteracao = convs.filter((c) => !hasInbound.has(c.id));
    const results: any[] = [];

    for (const c of semInteracao) {
      const meta = segundaByPhone.get(c.phone!);
      if (!meta) continue;
      if (dry_run) {
        results.push({ conversation_id: c.id, phone: c.phone, renovacao_id: meta.renovacao_id });
        continue;
      }
      const nowIso = new Date().toISOString();
      await admin.from("whatsapp_conversations").update({
        status: "closed",
        outcome: "sem_interacao_renov_ia",
        closed_at: nowIso,
        closing_note: "Encerrado automaticamente: cliente não interagiu após segunda chamada (>48h).",
        human_handoff: false,
        last_message_at: nowIso,
      }).eq("id", c.id);

      if (meta.renovacao_id) {
        await admin.from("contratos_renovacao").update({
          ultimo_contato_at: nowIso,
        }).eq("id", meta.renovacao_id);
      }

      await admin.from("whatsapp_messages").insert({
        conversation_id: c.id,
        role: "system",
        direction: "internal",
        content: "🔚 Encerrado automaticamente — sem interação após segunda chamada (>48h). Contato devolvido ao final da fila de mailing.",
        status: "sent",
        metadata: { kind: "renov_ia_auto_close", reason: "no_response_after_segunda" },
      });

      results.push({ conversation_id: c.id, phone: c.phone, renovacao_id: meta.renovacao_id, closed: true });
    }

    return json({
      ok: true,
      candidates: phones.length,
      conversas_abertas: convs.length,
      sem_interacao: semInteracao.length,
      encerrados: dry_run ? 0 : results.filter((r) => r.closed).length,
      dry_run,
      results,
    });
  } catch (e: any) {
    console.error("[renovacao-ai-encerrar-sem-interacao]", e?.stack || e?.message || String(e));
    return json({ error: e?.message ?? String(e) }, 500);
  }
});

function json(body: any, status = 200) {
  if (typeof body === "number") { status = body; body = arguments[1]; }
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
