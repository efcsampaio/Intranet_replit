// renovacao-ai-pre-assinatura-nudge
// Cobre o gap "pré-assinatura" do Renov_IA: clientes que interagiram com a
// Cecília, ainda não têm contrato criado no IXC (assinatura_digital != 'P')
// nem renovaram, e a última mensagem nossa foi há > 2h, dentro da janela
// Meta de 24h.
//
// Regras:
//  - Janela horária: 09:00–19:00 America/Sao_Paulo, seg-sáb (domingo pausa).
//  - Cadência: 1 nudge a cada 2h; primeiro só depois de 2h da última msg nossa.
//  - Skip se cliente respondeu nos últimos 30 min (IA principal cuida).
//  - Skip se último inbound do cliente > 22h (fora da janela Meta, com margem).
//  - Limite: máx. 3 nudges por conversa.
//  - Skip se contrato já está "Aguardando Assinatura" (outro job cuida).
//  - Skip se cliente afirmou que assinou/renovou (guard textual).
//
// POST { dry_run?: boolean, only_phones?: string[], force?: boolean, limit?: number }
//   - force=true ignora janela horária e cadência (uso manual / teste)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPERVISOR_PHONE = Deno.env.get("RENOVACAO_AI_SUPERVISOR_PHONE") || "5511981969605";
const KIND = "renovacao_ai_pre_assinatura_nudge";
// Kinds que também contam pra cadência (evita empilhar nudges de vários jobs)
const NUDGE_KINDS = new Set([
  KIND,
  "renovacao_ai_aguardando_assinatura_nudge",
  "renovacao_ai_reengajamento",
  "renovacao_ai_followup_contrato",
]);

function firstName(nome: string | null): string {
  if (!nome) return "";
  const p = nome.trim().split(/\s+/)[0] || "";
  return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
}

function nowInSP() {
  const s = new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" });
  const d = new Date(s);
  return { hour: d.getHours(), dow: d.getDay() };
}

function insideBusinessWindow(): boolean {
  const { hour, dow } = nowInSP();
  if (dow === 0) return false;           // domingo pausa
  return hour >= 9 && hour < 19;
}

// Retomada suave — assume que o cliente já conversou, não empurra link ainda
function buildNudgeMessage(nome: string, nudgeIndex: number): string {
  const ola = nome ? `Oi, ${nome}!` : "Oi!";
  if (nudgeIndex === 1) {
    return `${ola} Aqui é a Cecília da K2 Network 💙

Vi que a gente estava conversando sobre o seu *presente de +100 Mega* 🎁 mais cedo — quer que eu continue de onde a gente parou?

É rapidinho e *sem custo adicional* (sua mensalidade continua igual). Me avisa por aqui, tá bom? 😊`;
  }
  if (nudgeIndex === 2) {
    return `${nome ? nome + ", " : ""}passei aqui de novo pra não deixar seu *upgrade de +100 Mega* 🎁 escapar.

Se tiver alguma dúvida (velocidade, prazo, como fica a mensalidade, etc.), me pergunta que eu esclareço na hora. 💙`;
  }
  return `${nome ? nome + ", " : ""}último toque carinhoso do dia 🌙

Seu *presente de +100 Mega* segue reservado por aqui. Quando puder me responder, a gente conclui bem rapidinho. 🙌`;
}

function phoneVariants(p: string): string[] {
  const d = (p || "").replace(/\D/g, "");
  const set = new Set<string>();
  if (!d) return [];
  const digits11 = d.slice(-11);
  set.add(d);
  set.add(digits11);
  set.add(`55${digits11}`);
  return Array.from(set).filter(Boolean);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const creds = getCloudCredentials();

    const body = await req.json().catch(() => ({}));
    const dry_run: boolean = body.dry_run === true;
    const force: boolean = body.force === true;
    const only_phones: string[] | null = Array.isArray(body.only_phones) ? body.only_phones : null;
    const limit: number = Math.min(Math.max(Number(body.limit ?? 80), 1), 300);

    if (!force && !insideBusinessWindow()) {
      return new Response(JSON.stringify({ ok: true, skipped: "fora_do_horario_comercial" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const MAX_NUDGES = 3;
    const MIN_GAP_HOURS = 2;
    const META_WINDOW_HOURS = 22;
    const MIN_QUIET_AFTER_INBOUND_MIN = 30;

    // 1) Base: conversas Renov_IA abertas com inbound nas últimas 22h
    const sinceInbound = new Date(Date.now() - META_WINDOW_HOURS * 3600_000).toISOString();
    const { data: convs, error: eConv } = await admin
      .from("whatsapp_conversations")
      .select("id, phone, queue_key, status, last_message_at")
      .eq("queue_key", "renov_ia")
      .not("status", "in", "(closed,encerrada)")
      .gte("last_message_at", sinceInbound)
      .order("last_message_at", { ascending: false })
      .limit(600);
    if (eConv) throw eConv;
    if (!convs?.length) {
      return new Response(JSON.stringify({ ok: true, results: [], total_candidatos: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const results: any[] = [];
    const now = Date.now();
    let processed = 0;
    let sent = 0;

    for (const conv of convs) {
      if (processed >= limit) { results.push({ status: "limit_batch_reached" }); break; }
      processed++;

      const variants = phoneVariants(conv.phone);
      if (only_phones && !variants.some((v) => only_phones.includes(v))) continue;

      // 2) Mensagens
      const { data: msgs } = await admin
        .from("whatsapp_messages")
        .select("role, created_at, metadata, content")
        .eq("conversation_id", conv.id)
        .order("created_at", { ascending: false })
        .limit(80);
      const lastIn = (msgs || []).find((m: any) => m.role === "user");
      const lastOut = (msgs || []).find((m: any) => m.role === "assistant");

      if (!lastIn) { results.push({ conv: conv.id, status: "sem_inbound" }); continue; }
      const lastInMs = new Date(lastIn.created_at).getTime();
      const hoursSinceIn = (now - lastInMs) / 3_600_000;
      if (hoursSinceIn > META_WINDOW_HOURS) {
        results.push({ conv: conv.id, status: "fora_janela_meta" });
        continue;
      }
      if (!force && (now - lastInMs) < MIN_QUIET_AFTER_INBOUND_MIN * 60_000) {
        results.push({ conv: conv.id, status: "cliente_respondeu_recente" });
        continue;
      }

      // Cadência: última msg nossa >= 2h
      if (!force && lastOut) {
        const gapH = (now - new Date(lastOut.created_at).getTime()) / 3_600_000;
        if (gapH < MIN_GAP_HOURS) {
          results.push({ conv: conv.id, status: "cadencia_curta", gap_h: gapH.toFixed(2) });
          continue;
        }
      }

      // Guard textual: cliente já disse que assinou/renovou
      const SIGNED_RE = /\b(j[aá]\s+assine[i]?|assinei|assinado|renove[i]?|renovado|conclu[ií](do)?)\b/i;
      if ((msgs || []).some((m: any) => m.role === "user" && SIGNED_RE.test(String(m.content || "")))) {
        results.push({ conv: conv.id, status: "cliente_afirmou_assinatura" });
        continue;
      }

      // Guard: já rolou nudge de aguardando-assinatura nas últimas 6h (outro job cuida)
      const outrosNudgesRecentes = (msgs || []).filter((m: any) =>
        m.role === "assistant" &&
        m?.metadata?.kind && m.metadata.kind !== KIND && NUDGE_KINDS.has(m.metadata.kind) &&
        (now - new Date(m.created_at).getTime()) < 6 * 3600_000
      );
      if (outrosNudgesRecentes.length > 0) {
        results.push({ conv: conv.id, status: "outro_nudge_recente", kind: outrosNudgesRecentes[0]?.metadata?.kind });
        continue;
      }

      // Conta nudges deste tipo já enviados
      const nudgesEnviados = (msgs || []).filter((m: any) =>
        m.role === "assistant" && m?.metadata?.kind === KIND
      ).length;
      if (nudgesEnviados >= MAX_NUDGES) {
        results.push({ conv: conv.id, status: "limite_atingido", nudges: nudgesEnviados });
        continue;
      }

      // Skip se contrato já está aguardando assinatura (outro job cuida) — busca
      // outreach do telefone e checa raw_ixc.
      const { data: outreach } = await admin
        .from("renovacao_outreach")
        .select("ixc_contrato_id, contratos_renovacao(cliente_nome, data_assinatura, status_negociacao, data_expiracao, data_renovacao_efetiva, raw_ixc)")
        .in("phone", variants)
        .order("sent_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const contrato: any = (outreach as any)?.contratos_renovacao ?? null;
      const ad = String(contrato?.raw_ixc?.assinatura_digital || "").toUpperCase();
      const todaySPStr = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }))
        .toISOString().slice(0, 10);

      // Já assinou / renovou → skip definitivo
      if (contrato) {
        const jaRenovado =
          ["renovado", "renovado_ia", "encerrado", "cancelado"].includes(String(contrato.status_negociacao || "")) ||
          (contrato.data_assinatura && ad !== "P") ||
          (contrato.data_expiracao && String(contrato.data_expiracao) > todaySPStr) ||
          (contrato.data_renovacao_efetiva && String(contrato.data_renovacao_efetiva) >= todaySPStr);
        if (jaRenovado) {
          results.push({ conv: conv.id, status: "ja_renovado" });
          continue;
        }
        // Aguardando assinatura → deixa o outro job cuidar
        if (ad === "P") {
          results.push({ conv: conv.id, status: "delegado_aguardando_assinatura" });
          continue;
        }
      }

      const nome = firstName(contrato?.cliente_nome ?? null);
      const text = buildNudgeMessage(nome, nudgesEnviados + 1);

      if (dry_run) {
        results.push({ conv: conv.id, phone: conv.phone, status: "dry_run", nudge_idx: nudgesEnviados + 1, preview: text.slice(0, 120) });
        continue;
      }
      if (!creds) { results.push({ conv: conv.id, status: "no_creds" }); continue; }

      const r = await sendText({ creds, phone: conv.phone, text });
      if (!r.ok) {
        results.push({ conv: conv.id, status: "send_error", error: r.error || "send_failed" });
        continue;
      }
      await admin.from("whatsapp_messages").insert({
        conversation_id: conv.id,
        role: "assistant",
        content: text,
        wa_message_id: r.messageId ?? null,
        metadata: { kind: KIND, persona: "cecilia", nudge_idx: nudgesEnviados + 1 },
      });
      sent++;
      results.push({ conv: conv.id, phone: conv.phone, status: "sent", nudge_idx: nudgesEnviados + 1 });
    }

    if (!dry_run && sent > 0 && creds) {
      await sendText({
        creds, phone: SUPERVISOR_PHONE,
        text: `[Renov_IA · Nudge Pré-Assinatura] ✉️ ${sent} enviados (candidatos: ${convs.length}).`,
      }).catch(() => {});
    }

    return new Response(JSON.stringify({
      ok: true,
      total_candidatos: convs.length,
      total_processados: processed,
      sent,
      dry_run: results.filter((r) => r.status === "dry_run").length,
      results,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e: any) {
    console.error("[renovacao-ai-pre-assinatura-nudge]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
