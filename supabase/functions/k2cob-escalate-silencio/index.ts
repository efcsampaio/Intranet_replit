// k2cob-escalate-silencio
// Detecta conversas K2Cob onde a Isabela (ou o próprio agente) mandou algo,
// o cliente respondeu N vezes e ninguém retomou. Envia push para a equipe
// de cobrança e registra um evento para não notificar de novo em 6h.
//
// Cron sugerido: a cada 5 minutos.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { notifyUsersPush } from "../_shared/notify-user-push.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const MIN_UNANSWERED = 3; // 3+ inbounds sem resposta
const MIN_OUTBOUND_AGE_MIN = 10; // último outbound há pelo menos 10min
const DEDUP_HOURS = 6;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS")
    return new Response("ok", { headers: corsHeaders });

  try {
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Conversas ativas onde o cliente falou depois do último outbound
    const cutoffOutbound = new Date(
      Date.now() - MIN_OUTBOUND_AGE_MIN * 60_000,
    ).toISOString();

    const { data: convs } = await admin
      .from("k2cob_conversations")
      .select(
        "id, phone, client_name, status, assigned_to, last_inbound_at, last_message_at",
      )
      .in("status", ["aguardando", "em_atendimento"])
      .not("last_inbound_at", "is", null)
      .order("last_inbound_at", { ascending: false })
      .limit(400);

    if (!convs?.length) {
      return new Response(JSON.stringify({ ok: true, checked: 0, alerted: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Alvos: cobranca + supervisor + admin online (agentes que veem K2Cob)
    const { data: roles } = await admin
      .from("user_roles")
      .select("user_id, role")
      .in("role", ["cobranca", "supervisor", "admin"]);
    const targetUserIds = Array.from(
      new Set((roles ?? []).map((r: any) => r.user_id)),
    );

    let alerted = 0;
    const dedupCutoff = new Date(
      Date.now() - DEDUP_HOURS * 3600_000,
    ).toISOString();

    for (const c of convs as any[]) {
      // Última mensagem outbound
      const { data: lastOut } = await admin
        .from("k2cob_messages")
        .select("created_at")
        .eq("conversation_id", c.id)
        .eq("direction", "outbound")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!lastOut) continue;
      if (String(lastOut.created_at) > cutoffOutbound) continue; // ainda dentro dos 10min

      // Inbounds após esse outbound
      const { count: inboundCount } = await admin
        .from("k2cob_messages")
        .select("id", { count: "exact", head: true })
        .eq("conversation_id", c.id)
        .eq("direction", "inbound")
        .gt("created_at", lastOut.created_at);

      if (!inboundCount || inboundCount < MIN_UNANSWERED) continue;

      // Dedup: já alertou nas últimas 6h?
      const { data: recent } = await admin
        .from("k2cob_conversation_events")
        .select("id")
        .eq("conversation_id", c.id)
        .eq("event_type", "silence_alert")
        .gt("created_at", dedupCutoff)
        .limit(1);
      if (recent?.length) continue;

      await admin.from("k2cob_conversation_events").insert({
        conversation_id: c.id,
        event_type: "silence_alert",
        note: `${inboundCount} inbounds sem resposta`,
        metadata: {
          inbound_count: inboundCount,
          last_outbound_at: lastOut.created_at,
        },
      });

      const name = c.client_name || c.phone;
      const targets = c.assigned_to
        ? [c.assigned_to] // avisa só o dono
        : targetUserIds;

      await notifyUsersPush({
        userIds: targets,
        title: "K2Cob: cliente sem resposta",
        body: `${name} enviou ${inboundCount} mensagens sem retorno.`,
        level: "alto",
        url: "/k2cob",
        tag: `k2cob-silencio-${c.id}`,
      }).catch(() => {});

      alerted += 1;
    }

    return new Response(
      JSON.stringify({ ok: true, checked: convs.length, alerted }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    return new Response(
      JSON.stringify({ error: "internal", details: String(e) }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});
