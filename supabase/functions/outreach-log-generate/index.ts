// Generates a structured outreach log entry from a finished win-back conversation.
// Uses Lovable AI Gateway with tool-calling to extract classifications.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY")!;

const ENGAGEMENT = ["frio", "morno", "quente", "muito_quente"] as const;
const SENTIMENT = ["revoltado", "chateado", "neutro", "receptivo", "saudoso"] as const;
const RETURN_WINDOW = ["agora", "30d", "90d", "6m_plus", "nunca"] as const;

const SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string", description: "Resumo objetivo (3-5 frases) do que foi tratado pela Elis na conversa." },
    client_response_summary: { type: "string", description: "Resumo (2-4 frases) de como o cliente respondeu, tom dele, principais reações." },
    engagement_level: { type: "string", enum: ENGAGEMENT as unknown as string[] },
    sentiment_with_k2: { type: "string", enum: SENTIMENT as unknown as string[] },
    return_probability: { type: "integer", minimum: 0, maximum: 100, description: "Probabilidade (0-100) do cliente voltar pra K2 algum dia." },
    return_window: { type: "string", enum: RETURN_WINDOW as unknown as string[] },
    detected_churn_reason: { type: "string", description: "Motivo REAL do cancelamento detectado na conversa (pode diferir do registrado no IXC). Se não houve sinal claro, descreva 'não apurado'." },
    main_objections: {
      type: "array",
      items: { type: "string" },
      description: "Lista curta das principais objeções/dores citadas pelo cliente (preço, suporte, cobertura, tecnologia, etc.)."
    },
    current_provider: { type: ["string", "null"], description: "Nome do provedor atual SE o cliente tiver informado espontaneamente. Caso contrário, null." },
    provider_disclosed: { type: "boolean", description: "true SE o cliente informou o provedor atual; false caso contrário ou se ele se recusou." },
    signals: {
      type: "object",
      description: "Sinais qualitativos livres detectados. Booleans curtos.",
      properties: {
        showed_nostalgia: { type: "boolean" },
        asked_about_pricing: { type: "boolean" },
        complained_about_support: { type: "boolean" },
        complained_about_speed: { type: "boolean" },
        complained_about_outages: { type: "boolean" },
        mentioned_competitor_problem: { type: "boolean" },
        showed_openness_to_return: { type: "boolean" },
        explicitly_refused_return: { type: "boolean" },
      },
      additionalProperties: { type: "boolean" }
    },
    next_contact_suggested_at: { type: ["string", "null"], description: "Data ISO sugerida para próximo contato (ex: 2026-08-01T10:00:00Z). null se return_window = 'nunca' ou 'agora'." },
    next_contact_reason: { type: "string", description: "Motivo curto da sugestão de re-acionamento (ex: 'cliente disse pra voltar a conversar em 3 meses quando vencer fidelidade do concorrente')." }
  },
  required: [
    "summary", "client_response_summary", "engagement_level", "sentiment_with_k2",
    "return_probability", "return_window", "detected_churn_reason", "main_objections",
    "provider_disclosed", "signals", "next_contact_reason"
  ],
  additionalProperties: false
};

function isoOffset(window: string): string | null {
  const now = new Date();
  switch (window) {
    case "30d": now.setDate(now.getDate() + 30); return now.toISOString();
    case "90d": now.setDate(now.getDate() + 90); return now.toISOString();
    case "6m_plus": now.setMonth(now.getMonth() + 6); return now.toISOString();
    default: return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { conversation_id, force = false } = await req.json();
    if (!conversation_id) {
      return new Response(JSON.stringify({ error: "conversation_id obrigatório" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    // Já existe log para esta conversa?
    const { data: existingLog } = await admin
      .from("client_outreach_log")
      .select("id")
      .eq("conversation_id", conversation_id)
      .limit(1)
      .maybeSingle();
    if (existingLog && !force) {
      return new Response(JSON.stringify({ skipped: true, reason: "already_logged", id: existingLog.id }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    // Carrega conversa
    const { data: conversation, error: convErr } = await admin
      .from("whatsapp_conversations")
      .select("id, phone, last_message_at")
      .eq("id", conversation_id)
      .maybeSingle();
    if (convErr || !conversation) throw new Error(`conversa não encontrada: ${convErr?.message}`);

    // Carrega campanha vinculada (se houver)
    const { data: campaign } = await admin
      .from("churn_campaigns")
      .select("id, ixc_client_id, ixc_contract_id, client_name, phone, cancellation_date, cancellation_reason, old_plan_name, suggested_plan, offer_used, handoff_sent_at")
      .eq("conversation_id", conversation_id)
      .maybeSingle();

    // Mensagens
    const { data: messages, error: msgErr } = await admin
      .from("whatsapp_messages")
      .select("role, content, created_at")
      .eq("conversation_id", conversation_id)
      .order("created_at", { ascending: true });
    if (msgErr) throw new Error(`erro ao carregar mensagens: ${msgErr.message}`);

    if (!messages || messages.length < 2) {
      return new Response(JSON.stringify({ skipped: true, reason: "too_few_messages" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    const lastClient = [...messages].reverse().find((m) => m.role === "user");
    const transcript = messages.map((m) => `[${m.role === "user" ? "CLIENTE" : "ELIS"}] ${m.content}`).join("\n");

    const systemPrompt = `Você é uma analista de CRM da K2 Network. Sua tarefa: ler a transcrição de UMA conversa de win-back entre a Elis (atendente IA da K2) e um ex-cliente, e EXTRAIR um relatório estruturado para alimentar o banco de remarketing.

Contexto do cliente${campaign ? `:
- Nome: ${campaign.client_name}
- Cancelou em: ${campaign.cancellation_date}
- Motivo registrado no IXC: ${campaign.cancellation_reason ?? "não informado"}
- Plano antigo: ${campaign.old_plan_name ?? "—"}
- Oferta apresentada na conversa: ${campaign.offer_used ?? "nenhuma"}
- Plano sugerido: ${campaign.suggested_plan ?? "—"}
- Houve handoff comercial? ${campaign.handoff_sent_at ? "sim" : "não"}` : ": (sem campanha vinculada)"}

REGRAS DE EXTRAÇÃO:
- Seja objetivo, sem floreios. Português brasileiro.
- "current_provider" SÓ deve ser preenchido se o cliente informou ESPONTANEAMENTE. Não invente.
- "provider_disclosed" = true APENAS se ele realmente disse o nome do provedor atual.
- "return_probability": calibre 0-100 baseado em sinais reais (interesse, abertura, tom, se aceitou contato comercial).
- "return_window": "agora" se houve handoff/aceite; "nunca" se ele recusou frontalmente; senão estime pela contexto.
- "main_objections": só inclua objeções REAIS expressas pelo cliente, não suposições.
- "signals": marque true só o que ficou evidente na conversa.
- "next_contact_reason": curto, factual, baseado no que o cliente disse.

Use a tool fornecida para retornar o resultado.`;

    const aiResp = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: `Transcrição completa da conversa:\n\n${transcript}\n\nGere o relatório estruturado.` }
        ],
        tools: [{ type: "function", function: { name: "outreach_report", description: "Relatório estruturado do acionamento.", parameters: SCHEMA } }],
        tool_choice: { type: "function", function: { name: "outreach_report" } },
        temperature: 0.2,
      }),
    });

    if (!aiResp.ok) {
      const t = await aiResp.text();
      console.error("[outreach-log-generate] AI gateway error:", aiResp.status, t);
      if (aiResp.status === 429) return new Response(JSON.stringify({ error: "rate_limited" }), { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      if (aiResp.status === 402) return new Response(JSON.stringify({ error: "no_credits" }), { status: 402, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      throw new Error(`AI gateway: ${aiResp.status}`);
    }

    const aiJson = await aiResp.json();
    const toolCall = aiJson?.choices?.[0]?.message?.tool_calls?.[0];
    if (!toolCall) throw new Error("IA não retornou tool_call");
    const report = JSON.parse(toolCall.function.arguments);

    // Resolve next_contact_suggested_at
    let suggestedAt: string | null = report.next_contact_suggested_at ?? null;
    if (!suggestedAt && report.return_window && report.return_window !== "nunca" && report.return_window !== "agora") {
      suggestedAt = isoOffset(report.return_window);
    }

    const nextStatus = report.return_window === "nunca"
      ? "none"
      : report.return_window === "agora"
        ? "executed"  // já está em handoff
        : "pending_review";

    const insertRow = {
      ixc_client_id: campaign?.ixc_client_id ?? "unknown",
      ixc_contract_id: campaign?.ixc_contract_id ?? null,
      phone: conversation.phone,
      client_name: campaign?.client_name ?? null,
      conversation_id: conversation.id,
      campaign_id: campaign?.id ?? null,
      outreach_type: "winback" as const,
      triggered_at: messages[0].created_at,
      ended_at: messages[messages.length - 1].created_at,
      last_client_message_at: lastClient?.created_at ?? null,
      summary: report.summary,
      client_response_summary: report.client_response_summary,
      message_count: messages.length,
      engagement_level: report.engagement_level,
      sentiment_with_k2: report.sentiment_with_k2,
      return_probability: report.return_probability,
      return_window: report.return_window,
      detected_churn_reason: report.detected_churn_reason,
      main_objections: report.main_objections ?? [],
      current_provider: report.current_provider ?? null,
      provider_disclosed: !!report.provider_disclosed,
      signals: report.signals ?? {},
      next_contact_suggested_at: suggestedAt,
      next_contact_reason: report.next_contact_reason,
      next_contact_status: nextStatus,
      ai_model: "google/gemini-2.5-flash",
      generated_by: "ai_auto",
      raw_ai_payload: report,
    };

    let inserted: { id: string } | null = null;
    if (existingLog) {
      const { data: upd, error: updErr } = await admin
        .from("client_outreach_log")
        .update(insertRow)
        .eq("id", existingLog.id)
        .select("id")
        .single();
      if (updErr) throw new Error(`update log falhou: ${updErr.message}`);
      inserted = upd;
    } else {
      const { data: ins, error: insErr } = await admin
        .from("client_outreach_log")
        .insert(insertRow)
        .select("id")
        .single();
      if (insErr) throw new Error(`insert log falhou: ${insErr.message}`);
      inserted = ins;
    }

    // Atualiza status_winback da campanha com base na análise da IA
    if (campaign?.id) {
      try {
        let newStatus: string | null = null;
        const refused = !!report.signals?.explicitly_refused_return;
        const openness = !!report.signals?.showed_openness_to_return;
        const hot = report.engagement_level === "quente" || report.engagement_level === "muito_quente";
        const clientReplied = !!lastClient;

        if (campaign.handoff_sent_at) {
          newStatus = "em_negociacao";
        } else if (!clientReplied) {
          // Cliente ainda não respondeu — não classificar como sem_interesse.
          // Mantém "acionado" (não interagiu) até haver resposta real.
          newStatus = "acionado";
        } else if (report.return_window === "nunca" || refused) {
          newStatus = "sem_interesse";
        } else if (hot || openness || report.return_window === "agora" || (report.return_probability ?? 0) >= 60) {
          newStatus = "interesse";
        } else {
          newStatus = "respondeu";
        }


        const { data: curr } = await admin
          .from("churn_campaigns")
          .select("status, status_winback, handoff_sent_at, handoff_briefing")
          .eq("id", campaign.id)
          .maybeSingle();
        if (curr && curr.status_winback !== "recuperado" && newStatus) {
          const updatePayload: Record<string, unknown> = {
            status_winback: newStatus,
            ultimo_contato_em: new Date().toISOString(),
          };
          if (report.provider_disclosed && report.current_provider) {
            updatePayload.current_provider = report.current_provider;
          }

          // Se a IA classificou como "interesse"/"em_negociacao" e ainda não há
          // handoff comercial, promove automaticamente para "Prontos para o
          // comercial" — caso contrário leads quentes ficam invisíveis até o
          // bot decidir chamar a tool handoff_comercial.
          const isHotLead = newStatus === "interesse" || newStatus === "em_negociacao";
          if (isHotLead && !curr.handoff_sent_at && curr.status !== "ready_for_sales") {
            const briefing =
              `🎯 *LEAD WIN-BACK — pronto para o comercial*\n\n` +
              `👤 *${campaign.client_name ?? "—"}*\n` +
              `📱 wa.me/${(campaign.phone ?? "").replace(/\D/g, "")}\n` +
              `*Plano antigo:* ${campaign.old_plan_name ?? "—"}\n` +
              `*Cancelou em:* ${campaign.cancellation_date ?? "—"}\n` +
              `*Engajamento:* ${report.engagement_level ?? "—"}\n` +
              `*Sentimento:* ${report.sentiment_with_k2 ?? "—"}\n` +
              `*Prob. retorno:* ${report.return_probability ?? "—"}% (${report.return_window ?? "—"})\n` +
              `*Provedor atual:* ${report.current_provider ?? "não informado"}\n\n` +
              `📝 *Resumo:*\n${report.summary ?? "—"}\n\n` +
              `_Gerado automaticamente pela análise da conversa._`;
            updatePayload.status = "ready_for_sales";
            updatePayload.handoff_sent_at = new Date().toISOString();
            updatePayload.handoff_briefing = briefing;
            if (!campaign.handoff_sent_at) {
              updatePayload.responded_at =
                lastClient?.created_at ?? new Date().toISOString();
            }
            console.log("[outreach-log-generate] promoting to ready_for_sales", {
              campaignId: campaign.id,
              newStatus,
              engagement: report.engagement_level,
              prob: report.return_probability,
            });
          }

          await admin
            .from("churn_campaigns")
            .update(updatePayload)
            .eq("id", campaign.id);
        } else if (report.provider_disclosed && report.current_provider) {
          await admin
            .from("churn_campaigns")
            .update({ current_provider: report.current_provider })
            .eq("id", campaign.id);
        }

      } catch (e) {
        console.warn("[outreach-log-generate] update status_winback failed:", e);
      }
    }

    // Notifica master com resumo final
    try {
      const sentimentEmoji: Record<string, string> = {
        revoltado: "🤬", chateado: "😠", neutro: "😐", receptivo: "🙂", saudoso: "🥺",
      };
      const engagementEmoji: Record<string, string> = {
        frio: "🧊", morno: "💧", quente: "🔥", muito_quente: "🚀",
      };
      const masterMsg =
        `📊 *Resumo final · Win-back*\n\n` +
        `👤 ${insertRow.client_name ?? "Cliente"} (${insertRow.phone})\n` +
        `${engagementEmoji[insertRow.engagement_level] ?? ""} Engajamento: *${insertRow.engagement_level}*\n` +
        `${sentimentEmoji[insertRow.sentiment_with_k2] ?? ""} Sentimento: *${insertRow.sentiment_with_k2}*\n` +
        `🎯 Prob. retorno: *${insertRow.return_probability}%* (${insertRow.return_window})\n` +
        `${insertRow.current_provider ? `🌐 Provedor atual: ${insertRow.current_provider}\n` : ""}` +
        `${insertRow.detected_churn_reason ? `💢 Motivo: ${insertRow.detected_churn_reason}\n` : ""}` +
        `\n📝 ${(insertRow.summary ?? "").slice(0, 350)}\n\n` +
        `${suggestedAt ? `⏭️ Próximo contato sugerido: ${new Date(suggestedAt).toLocaleDateString("pt-BR")} (aguardando aprovação)` : ""}`;
      const sbUrl = Deno.env.get("SUPABASE_URL")!;
      const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
      fetch(`${sbUrl}/functions/v1/notify-master`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${svc}` },
        body: JSON.stringify({
          kind: "outreach_summary",
          message: masterMsg,
          conversation_id: conversation.id,
          phone: insertRow.phone,
          client_name: insertRow.client_name,
          meta: { log_id: inserted.id },
        }),
      }).catch((e) => console.warn("notify-master summary failed:", e));
    } catch (e) {
      console.warn("[outreach-log-generate] notify-master block error:", e);
    }

    return new Response(JSON.stringify({ ok: true, id: inserted.id, next_contact_status: nextStatus }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[outreach-log-generate] error:", msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }
});
