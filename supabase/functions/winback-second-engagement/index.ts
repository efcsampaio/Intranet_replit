// Cron: para campanhas de win-back onde o cliente respondeu / demonstrou
// interesse mas parou de interagir há ≥2h, encaminha imediatamente para o
// atendimento humano (handoff comercial) com um briefing mostrando onde a
// conversa parou, e classifica como "interesse" (bucket "Prontos para o
// comercial"). Também mantém o JOB B legado de handoff agendado para
// segundas chamadas antigas que ainda existam na base.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  isWithinBusinessHours,
} from "../_shared/business-hours.ts";
import {
  getCloudCredentials,
  sanitizePhone,
  sendHandoffMessage,
} from "../_shared/whatsapp-cloud.ts";
import { loadBlacklist } from "../_shared/blacklist.ts";
import { routeConversationToComercialQueue } from "../_shared/route-to-comercial-queue.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const TWO_HOURS_MS = 2 * 60 * 60 * 1000;

function truncate(s: string, max = 220): string {
  const t = (s || "").trim();
  if (t.length <= max) return t;
  return t.slice(0, max - 1) + "…";
}

function buildSilentHandoffBriefing(opts: {
  c: any;
  phone: string;
  tail: { role: string; content: string; created_at: string }[];
}): string {
  const { c, phone, tail } = opts;
  const lines = tail.map((m) => {
    const who = m.role === "user" ? "👤 Cliente" : "🤖 Elis";
    const when = m.created_at
      ? new Date(m.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })
      : "";
    return `${who} (${when}):\n${truncate(m.content)}`;
  });
  return (
    `🎯 *LEAD WIN-BACK — PRONTO PARA O COMERCIAL*\n\n` +
    `👤 *${c.client_name ?? "—"}*\n` +
    `📱 wa.me/${phone}\n` +
    `📍 ${c.city ?? "—"}\n` +
    (c.old_plan_name ? `*Plano antigo:* ${c.old_plan_name}\n` : "") +
    `\n_Cliente engajou com a Elis mas ficou ≥ 2h sem responder. ` +
    `Assumir o atendimento humano agora pelo WhatsApp e continuar do ponto em que a conversa parou._\n\n` +
    (lines.length
      ? `*Últimas mensagens:*\n\n${lines.join("\n\n")}`
      : `_Sem histórico recente de mensagens disponível._`)
  );
}

function buildHumanHandoffBriefing(c: any, phone: string): string {
  return (
    `📞 *ACIONAMENTO TELEFÔNICO — Win-Back sem retorno*\n\n` +
    `👤 *${c.client_name}*\n` +
    `📱 wa.me/${phone}\n` +
    `📍 ${c.city ?? "—"}\n` +
    (c.old_plan_name ? `*Plano antigo:* ${c.old_plan_name}\n` : "") +
    `\n_Cliente demonstrou interesse mas não retornou. Tentar contato por telefone agora._`
  );
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const HANDOFF_NUMBER = Deno.env.get("COMMERCIAL_HANDOFF_NUMBER") || "";

    const body = await req.json().catch(() => ({}));
    const force: boolean = Boolean((body as any)?.force);
    const limit: number = Math.min(Number((body as any)?.limit ?? 50), 200);
    const now = new Date();

    if (!force && !isWithinBusinessHours(now)) {
      return new Response(
        JSON.stringify({ ok: true, skipped: "outside_business_hours" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(
        JSON.stringify({ ok: false, error: "WhatsApp Cloud not configured" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
      auth: { persistSession: false },
    });

    const cutoffIso = new Date(now.getTime() - TWO_HOURS_MS).toISOString();

    const blacklist = await loadBlacklist(admin);

    // === JOB A — handoff direto p/ comercial após 2h em silêncio ==============
    // Mudança de regra (jun/2026): para campanhas onde o cliente já interagiu
    // com a Elis e ficou ≥ 2h sem responder, NÃO enviamos mais a 2ª chamada
    // automática (a "mensagem dos 3 planos"). Em vez disso, encaminhamos
    // direto para o atendimento humano, com briefing mostrando onde a conversa
    // parou, e classificamos a campanha como "interesse" — assim o cliente
    // aparece no bucket "Prontos para o comercial".
    const { data: dueSecond, error: dueErr } = await admin
      .from("churn_campaigns")
      .select(
        "id,client_name,phone,city,old_plan_name,conversation_id,status_winback,responded_at,ultimo_contato_em,segunda_chamada_em,handoff_humano_em,handoff_sent_at",
      )
      .is("segunda_chamada_em", null)
      .is("handoff_humano_em", null)
      .is("handoff_sent_at", null)
      .not("responded_at", "is", null)
      .lte("responded_at", cutoffIso)
      .in("status_winback", ["interesse", "acionado", "respondeu", "aguardando_segunda_chamada"])
      .or("campaign_lifecycle.eq.ativa,campaign_lifecycle.is.null")
      .limit(limit);

    if (dueErr) {
      console.error("[winback-2nd] query dueSecond error", dueErr.message);
    }

    let handoffOkCount = 0;
    let handoffFailCount = 0;
    const secondResults: any[] = [];

    for (const c of dueSecond ?? []) {
      const phone = sanitizePhone(c.phone || "");
      if (!phone) {
        handoffFailCount++;
        continue;
      }
      if (blacklist.has({ phone })) {
        await admin.from("churn_campaigns").update({ status_winback: "blacklist" }).eq("id", c.id);
        continue;
      }

      // Carrega últimas mensagens para detectar silêncio + montar briefing.
      let tail: { role: string; content: string; created_at: string }[] = [];
      let lastClientMsgAt: string | null = null;
      let lastAssistantMsgAt: string | null = null;
      if (c.conversation_id) {
        const { data: msgs } = await admin
          .from("whatsapp_messages")
          .select("role,content,created_at")
          .eq("conversation_id", c.conversation_id)
          .order("created_at", { ascending: false })
          .limit(8);
        tail = ((msgs ?? []) as any[]).slice().reverse().map((m) => ({
          role: m.role, content: m.content ?? "", created_at: m.created_at,
        }));
        for (const m of msgs ?? []) {
          if (!lastClientMsgAt && (m as any).role === "user") lastClientMsgAt = (m as any).created_at;
          if (!lastAssistantMsgAt && (m as any).role === "assistant") lastAssistantMsgAt = (m as any).created_at;
          if (lastClientMsgAt && lastAssistantMsgAt) break;
        }
      }
      // Só encaminha se a última mensagem foi da Elis (cliente em silêncio)
      // E essa última msg foi ≥ 2h atrás.
      const lastClient = lastClientMsgAt ? new Date(lastClientMsgAt).getTime() : 0;
      const lastAssistant = lastAssistantMsgAt ? new Date(lastAssistantMsgAt).getTime() : 0;
      const silentSince = lastAssistant && lastAssistant > lastClient ? lastAssistant : 0;
      if (!silentSince || now.getTime() - silentSince < TWO_HOURS_MS) {
        secondResults.push({ id: c.id, skipped: "not_silent_enough" });
        continue;
      }

      const briefing = buildSilentHandoffBriefing({ c, phone, tail });

      let handoffOk = false;
      if (HANDOFF_NUMBER) {
        try {
          const r = await sendHandoffMessage({
            admin,
            creds,
            phone: HANDOFF_NUMBER,
            channel: "comercial",
            customerName: c.client_name,
            briefing,
          });
          handoffOk = r.ok;
          if (!r.ok) {
            console.error("[winback-2nd] handoff direto (2h silent) falhou", { id: c.id, error: r.error });
          }
        } catch (e) {
          console.error("[winback-2nd] handoff direto (2h silent) exception", e);
        }
      } else {
        console.warn("[winback-2nd] COMMERCIAL_HANDOFF_NUMBER ausente — apenas registra");
      }

      // Classifica como "interesse" -> entra no funil de winback.
      // NÃO seta status=ready_for_sales: "Prontos para o comercial" é EXCLUSIVO
      // para clientes que clicaram o botão "quero a proposta" (handoff via tool
      // call no whatsapp-ai-respond). Aqui só registramos o handoff humano por
      // silêncio prolongado e marcamos segunda_chamada_em/handoff_humano_em
      // para impedir re-disparo.
      await admin
        .from("churn_campaigns")
        .update({
          status_winback: "interesse",
          segunda_chamada_em: now.toISOString(),
          handoff_humano_em: now.toISOString(),
          handoff_briefing: briefing,
          handoff_sent_at: handoffOk ? now.toISOString() : null,
          ultimo_contato_em: now.toISOString(),
        })
        .eq("id", c.id);

      if (handoffOk) handoffOkCount++; else handoffFailCount++;
      secondResults.push({ id: c.id, sent: handoffOk, action: "commercial_handoff_2h_silent" });
    }


    // === JOB B — handoff humano (acionamento telefônico) ======================
    // Candidatos: segunda chamada enviada, sem nova resposta do cliente,
    // e handoff_humano_due_at já passou.
    const { data: dueHandoff, error: hErr } = await admin
      .from("churn_campaigns")
      .select(
        "id,client_name,phone,city,old_plan_name,conversation_id,segunda_chamada_em,handoff_humano_due_at",
      )
      .is("handoff_humano_em", null)
      .not("segunda_chamada_em", "is", null)
      .not("handoff_humano_due_at", "is", null)
      .lte("handoff_humano_due_at", now.toISOString())
      .limit(limit);

    if (hErr) {
      console.error("[winback-2nd] query dueHandoff error", hErr.message);
    }

    let handoffSent = 0;
    let handoffFailed = 0;
    const handoffResults: any[] = [];

    for (const c of dueHandoff ?? []) {
      const phone = sanitizePhone(c.phone || "");
      if (blacklist.has({ phone })) {
        await admin.from("churn_campaigns")
          .update({ status_winback: "blacklist", handoff_humano_due_at: null })
          .eq("id", c.id);
        continue;
      }
      // Checa se cliente respondeu depois da 2ª chamada — se sim, pula e limpa schedule.
      let respondedAfter = false;
      if (c.conversation_id) {
        const { data: msgs } = await admin
          .from("whatsapp_messages")
          .select("role,created_at")
          .eq("conversation_id", c.conversation_id)
          .gt("created_at", c.segunda_chamada_em as string)
          .eq("role", "user")
          .limit(1);
        respondedAfter = (msgs ?? []).length > 0;
      }
      if (respondedAfter) {
        await admin
          .from("churn_campaigns")
          .update({ handoff_humano_due_at: null })
          .eq("id", c.id);
        handoffResults.push({ id: c.id, skipped: "client_responded" });
        continue;
      }

      const briefing = buildHumanHandoffBriefing(c, phone);
      let okSend = false;
      if (HANDOFF_NUMBER) {
        try {
          const r = await sendHandoffMessage({
            admin,
            creds,
            phone: HANDOFF_NUMBER,
            channel: "comercial",
            customerName: c.client_name,
            briefing,
          });
          okSend = r.ok;
          if (!r.ok) {
            console.error("[winback-2nd] handoff send fail", { id: c.id, error: r.error });
          }
        } catch (e) {
          console.error("[winback-2nd] handoff send exception", e);
        }
      } else {
        console.warn("[winback-2nd] COMMERCIAL_HANDOFF_NUMBER ausente — só registra");
      }

      await admin
        .from("churn_campaigns")
        .update({
          handoff_humano_em: now.toISOString(),
          status_winback: "handoff_humano",
          handoff_briefing: briefing,
          handoff_humano_due_at: null,
        })
        .eq("id", c.id);

      if (okSend) handoffSent++;
      else handoffFailed++;
      handoffResults.push({ id: c.id, sent: okSend });
    }

    return new Response(
      JSON.stringify({
        ok: true,
        ran_at: now.toISOString(),
        second_engagement: {
          candidates: dueSecond?.length ?? 0,
          handoff_ok: handoffOkCount,
          handoff_failed: handoffFailCount,
          results: secondResults,
        },
        human_handoff: {
          candidates: dueHandoff?.length ?? 0,
          sent: handoffSent,
          failed: handoffFailed,
          results: handoffResults,
        },
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("[winback-2nd] fatal", e);
    return new Response(
      JSON.stringify({ ok: false, error: e instanceof Error ? e.message : String(e) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
