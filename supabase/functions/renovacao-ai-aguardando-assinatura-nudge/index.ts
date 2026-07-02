// renovacao-ai-aguardando-assinatura-nudge
// Nudge conversacional (free-form, dentro da janela Meta de 24h) para clientes
// com contrato "Aguardando Assinatura" no IXC (assinatura_digital='P').
//
// Regras:
//  - Janela horária: 08:00–20:00 America/Sao_Paulo, seg-sáb (domingo pausa).
//  - Cadência: 1 nudge a cada 2h; primeiro só depois de 2h da última mensagem.
//  - Limite: máx. 5 nudges por contrato.
//  - Skip se cliente respondeu nos últimos 30 min.
//  - Skip se contrato já saiu de "Aguardando Assinatura" (assinou).
//  - Skip se último inbound do cliente > 24h (fora da janela Meta).
//
// POST { dry_run?: boolean, only_phones?: string[], force?: boolean }
//   - force=true ignora janela horária e cadência (uso manual / teste)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPERVISOR_PHONE = Deno.env.get("RENOVACAO_AI_SUPERVISOR_PHONE") || "5511981969605";
const LINK = "https://sistemak2.com.br/central_assinante_web/login";
const KIND = "renovacao_ai_aguardando_assinatura_nudge";

function firstName(nome: string | null): string {
  if (!nome) return "";
  const p = nome.trim().split(/\s+/)[0] || "";
  return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
}

// hora corrente em São Paulo (0-23) e dia da semana (0=Dom, 6=Sáb)
function nowInSP() {
  const s = new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" });
  const d = new Date(s);
  return { hour: d.getHours(), dow: d.getDay() };
}

function insideBusinessWindow(): boolean {
  const { hour, dow } = nowInSP();
  if (dow === 0) return false;           // domingo pausa
  return hour >= 8 && hour < 20;
}

// Escolhe o texto conforme o índice do nudge (1-based)
function buildNudgeMessage(nome: string, nudgeIndex: number): string {
  const ola = nome ? `${nome}, ` : "";
  if (nudgeIndex === 1) {
    // Mensagem 1 (após ~2h): lembrete gentil com link + passo a passo
    return `Oi${nome ? ", " + nome : ""}! Aqui é a Cecília da K2 Network 💙

Passei rapidinho pra te lembrar que o seu *presente de +100 Mega* 🎁 já está reservado — falta só a *assinatura do contrato* pra liberar (sem custo adicional, viu? sua mensalidade continua igual).

${LINK}

📍 Depois de entrar:
1️⃣ Menu lateral → *Meus Contratos*
2️⃣ Abra o contrato ativo
3️⃣ Toque em *Renovar / Assinar Contrato* e confirme

Login: e-mail cadastrado · Senha: CPF/CNPJ só números
Qualquer dúvida me chama por aqui, tá bom? 😊`;
  }
  if (nudgeIndex === 2) {
    // Mensagem 2 (após 4h): reforço curto — upgrade é automático
    return `${ola}só passando aqui de novo 😊

Assim que você concluir a assinatura do contrato, o *upgrade de +100 Mega* entra automaticamente — não precisa fazer mais nada do seu lado.

${LINK}

Se travar em alguma etapa, me avisa que eu te ajudo. 🙌`;
  }
  // A partir do 3º nudge, rotaciona entre 3 variações
  const rot = ((nudgeIndex - 3) % 3);
  if (rot === 0) {
    return `${ola}deu algum probleminha pra assinar? 🤔

Me conta o que apareceu na tela (pode até mandar um print) que eu te oriento na hora. Estou aqui pra facilitar. 💙

${LINK}`;
  }
  if (rot === 1) {
    return `${ola}se preferir, posso te guiar passo a passo por aqui mesmo — é bem rapidinho, uns 2 minutinhos. 🕐

Me avisa se quer que a gente faça juntos, ou se prefere tentar sozinho:
${LINK}`;
  }
  return `${ola}seu *presente de +100 Mega* 🎁 continua reservado por aqui!

Só um lembrete carinhoso pra não perder a oportunidade. Quando puder assinar, o upgrade é automático. 💙

${LINK}`;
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
    const limit: number = Math.min(Math.max(Number(body.limit ?? 120), 1), 500);
    const only_replied: boolean = body.only_replied !== false; // default true

    if (!force && !insideBusinessWindow()) {
      return new Response(JSON.stringify({ ok: true, skipped: "fora_do_horario_comercial" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const MAX_NUDGES = 5;
    const MIN_GAP_HOURS = 2;
    const META_WINDOW_HOURS = 23;   // margem
    const MIN_QUIET_AFTER_INBOUND_MIN = 30;

    // 1) Base de candidatos = contratos que passaram pela Cecília nos últimos 30 dias
    //    (renovacao_outreach) e ainda NÃO assinaram (data_assinatura null ou raw='P').
    //    Isso cobre clientes que já saíram da fila renov_ia (foram para "Renovação"
    //    após handoff) mas continuam pendentes de assinatura no IXC.
    const since30d = new Date(Date.now() - 30 * 24 * 3600_000).toISOString();
    let outreachQuery = admin
      .from("renovacao_outreach")
      .select("ixc_contrato_id, phone, sent_at, status")
      .gte("sent_at", since30d)
      .not("ixc_contrato_id", "is", null)
      .order("sent_at", { ascending: false })
      .limit(2000);
    if (only_replied) outreachQuery = outreachQuery.eq("status", "replied");
    const { data: outreachRows, error: outreachErr } = await outreachQuery;
    if (outreachErr) throw outreachErr;

    // dedup por contrato — mantém phone do outreach mais recente como fallback
    const contratoIdToPhone = new Map<string, string>();
    for (const r of outreachRows || []) {
      const cid = String((r as any).ixc_contrato_id);
      if (!contratoIdToPhone.has(cid)) {
        const p = String((r as any).phone || "").replace(/\D/g, "");
        if (p) contratoIdToPhone.set(cid, p);
        else contratoIdToPhone.set(cid, "");
      }
    }
    const contratoIds = Array.from(contratoIdToPhone.keys());

    let contratosMap = new Map<string, any>();
    if (contratoIds.length) {
      const CHUNK = 200;
      for (let i = 0; i < contratoIds.length; i += CHUNK) {
        const slice = contratoIds.slice(i, i + CHUNK);
        const { data } = await admin
          .from("contratos_renovacao")
          .select("id, ixc_contrato_id, cliente_nome, cliente_telefone, data_assinatura, data_expiracao, data_renovacao_efetiva, status_negociacao, raw_ixc")
          .in("ixc_contrato_id", slice);
        for (const c of data || []) contratosMap.set(String(c.ixc_contrato_id), c);
      }
    }

    // hoje 00:00 America/Sao_Paulo em ISO (para comparar data_expiracao)
    const todaySPStr = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }))
      .toISOString().slice(0, 10);

    const aguardando = contratoIds
      .map((cid) => {
        const c = contratosMap.get(cid) || {};
        const raw = c.raw_ixc || {};
        const ad = String(raw.assinatura_digital || "").toUpperCase();
        return {
          ixc_contrato_id: cid,
          cliente_nome: c.cliente_nome || null,
          // prioriza telefone do IXC; cai pro do outreach quando null
          cliente_telefone: c.cliente_telefone || contratoIdToPhone.get(cid) || null,
          data_assinatura: c.data_assinatura || null,
          data_expiracao: c.data_expiracao || null,
          data_renovacao_efetiva: c.data_renovacao_efetiva || null,
          status_negociacao: c.status_negociacao || null,
          _ad: ad,
        };
      })
      // Skip quem já assinou (tem data e não está mais pendente)
      .filter((x) => !(x.data_assinatura && x._ad !== "P"))
      // Skip se status_negociacao já foi marcado como renovado/encerrado
      .filter((x) => !["renovado", "renovado_ia", "encerrado", "cancelado"].includes(String(x.status_negociacao || "")))
      // Skip se contrato já expira depois de hoje (renovação efetiva ocorreu no IXC)
      .filter((x) => !(x.data_expiracao && String(x.data_expiracao) > todaySPStr))
      .filter((x) => !(x.data_renovacao_efetiva && String(x.data_renovacao_efetiva) >= todaySPStr))
      .filter((x) => !!x.cliente_telefone);

    if (aguardando.length === 0) {
      return new Response(JSON.stringify({ ok: true, results: [], total_aguardando: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const results: any[] = [];
    const now = Date.now();
    let processed = 0;

    for (const c of aguardando) {
      if (processed >= limit) { results.push({ status: "limit_batch_reached" }); break; }
      processed++;
      const rawPhone = String(c.cliente_telefone || "").replace(/\D/g, "");
      if (!rawPhone) continue;
      // normaliza p/ variantes (com/sem 55)
      const digits11 = rawPhone.slice(-11);
      const variants = Array.from(new Set([digits11, `55${digits11}`, rawPhone]));

      if (only_phones && !variants.some((v) => only_phones.includes(v))) continue;

      // 2) Conversa
      const { data: conv } = await admin
        .from("whatsapp_conversations")
        .select("id, phone, queue_key, status")
        .in("phone", variants)
        .order("last_message_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!conv) { results.push({ contrato: c.ixc_contrato_id, status: "sem_conversa" }); continue; }

      // 3) Mensagens recentes (traz content pra procurar sinais de "já assinei")
      const { data: msgs } = await admin
        .from("whatsapp_messages")
        .select("role, created_at, metadata, content")
        .eq("conversation_id", conv.id)
        .order("created_at", { ascending: false })
        .limit(80);
      const lastIn = (msgs || []).find((m: any) => m.role === "user");
      const lastOut = (msgs || []).find((m: any) => m.role === "assistant");

      if (!lastIn) { results.push({ contrato: c.ixc_contrato_id, status: "sem_inbound" }); continue; }

      // Guard: cliente já afirmou que assinou / renovou → não incomodar mais.
      const SIGNED_RE = /\b(j[aá]\s+assine[i]?|assinei|assinado|renove[i]?|renovado|conclu[ií](do)?)\b/i;
      const clientSaidSigned = (msgs || []).some((m: any) =>
        m.role === "user" && SIGNED_RE.test(String(m.content || ""))
      );
      if (clientSaidSigned) {
        results.push({ contrato: c.ixc_contrato_id, status: "cliente_afirmou_assinatura" });
        continue;
      }

      // Guard: houve handoff da Cecília com motivo relacionado à assinatura
      const HANDOFF_SIGNED_RE = /afirma\s+ter\s+assinado|cliente\s+assinou|assinatura\s+conclu/i;
      const handoffSigned = (msgs || []).some((m: any) =>
        (m.role === "system" || m.role === "assistant") && HANDOFF_SIGNED_RE.test(String(m.content || ""))
      );
      if (handoffSigned) {
        results.push({ contrato: c.ixc_contrato_id, status: "handoff_por_assinatura" });
        continue;
      }

      const lastInMs = new Date(lastIn.created_at).getTime();
      const hoursSinceIn = (now - lastInMs) / 3_600_000;
      if (hoursSinceIn > META_WINDOW_HOURS) {
        results.push({ contrato: c.ixc_contrato_id, status: "fora_janela_meta" });
        continue;
      }
      if (!force && (now - lastInMs) < MIN_QUIET_AFTER_INBOUND_MIN * 60_000) {
        results.push({ contrato: c.ixc_contrato_id, status: "cliente_respondeu_recente" });
        continue;
      }

      // Se cliente foi o último e faz < 30min, deixa a IA principal responder
      if (!force && lastOut && new Date(lastOut.created_at).getTime() < lastInMs
          && (now - lastInMs) < 30 * 60_000) {
        results.push({ contrato: c.ixc_contrato_id, status: "aguarda_ia_principal" });
        continue;
      }

      // Cadência mínima desde última msg de qualquer origem nossa
      if (!force && lastOut) {
        const gapH = (now - new Date(lastOut.created_at).getTime()) / 3_600_000;
        if (gapH < MIN_GAP_HOURS) {
          results.push({ contrato: c.ixc_contrato_id, status: "cadencia_curta", gap_h: gapH.toFixed(2) });
          continue;
        }
      }

      // Conta nudges já enviados
      const nudgesEnviados = (msgs || []).filter((m: any) =>
        m.role === "assistant" && m?.metadata?.kind === KIND
      ).length;
      if (nudgesEnviados >= MAX_NUDGES) {
        results.push({ contrato: c.ixc_contrato_id, status: "limite_atingido", nudges: nudgesEnviados });
        continue;
      }

      // Hard guard (mesmo com force=true): nunca disparar 2 nudges em menos de 90min
      const lastNudge = (msgs || []).find((m: any) =>
        m.role === "assistant" && m?.metadata?.kind === KIND
      );
      if (lastNudge) {
        const gapMin = (now - new Date(lastNudge.created_at).getTime()) / 60_000;
        if (gapMin < 90) {
          results.push({ contrato: c.ixc_contrato_id, status: "nudge_recente_skip", gap_min: gapMin.toFixed(1) });
          continue;
        }
      }

      const nome = firstName(c.cliente_nome);
      const text = buildNudgeMessage(nome, nudgesEnviados + 1);

      if (dry_run) {
        results.push({ contrato: c.ixc_contrato_id, phone: conv.phone, status: "dry_run", nudge_idx: nudgesEnviados + 1, preview: text.slice(0, 120) });
        continue;
      }
      if (!creds) { results.push({ contrato: c.ixc_contrato_id, status: "no_creds" }); continue; }

      // Se a conversa estiver na fila "renovacao" (humano), migra para "renov_ia"
      // ANTES do nudge — evita colisão humano+IA disparando ao mesmo tempo.
      let migratedFromQueue: string | null = null;
      if ((conv as any).queue_key && (conv as any).queue_key !== "renov_ia") {
        migratedFromQueue = String((conv as any).queue_key);
        await admin.from("whatsapp_conversations").update({
          queue_key: "renov_ia",
          status: "open",
          updated_at: new Date().toISOString(),
        }).eq("id", conv.id);
        await admin.from("whatsapp_messages").insert({
          conversation_id: conv.id,
          role: "system",
          direction: "internal",
          content: `↪️ Migrado de "${migratedFromQueue}" para "renov_ia" — cliente 2h+ sem interação com status Aguardando Assinatura; Cecília retomará o contato.`,
          status: "sent",
          metadata: { kind: "renov_ia_queue_migration", from: migratedFromQueue, to: "renov_ia", reason: "aguardando_assinatura_nudge" },
        });
      }

      const r = await sendText({ creds, phone: conv.phone, text, previewUrl: true });
      if (!r.ok) {
        results.push({ contrato: c.ixc_contrato_id, status: "send_error", error: r.error || "send_failed" });
        continue;
      }
      await admin.from("whatsapp_messages").insert({
        conversation_id: conv.id,
        role: "assistant",
        content: text,
        wa_message_id: r.messageId ?? null,
        metadata: { kind: KIND, persona: "cecilia", nudge_idx: nudgesEnviados + 1 },
      });

      results.push({
        contrato: c.ixc_contrato_id, phone: conv.phone, status: "sent",
        nudge_idx: nudgesEnviados + 1, message_id: r.messageId ?? null,
        migrated_from: migratedFromQueue,
      });
    }

    const sent = results.filter((r) => r.status === "sent").length;
    const dry = results.filter((r) => r.status === "dry_run").length;

    // Relay resumido pro supervisor (só quando houve envios reais)
    if (!dry_run && sent > 0 && creds) {
      await sendText({
        creds, phone: SUPERVISOR_PHONE,
        text: `[Renov_IA · Nudge Assinatura] ✉️ ${sent} enviados nesta rodada (base aguardando: ${aguardando.length}).`,
      }).catch(() => {});
    }

    return new Response(JSON.stringify({
      ok: true,
      total_aguardando: aguardando.length,
      total_processados: results.length,
      sent, dry_run: dry,
      results,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e: any) {
    console.error("[renovacao-ai-aguardando-assinatura-nudge]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
