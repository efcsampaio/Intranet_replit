// Sweeps inactive win-back conversations (>30min without new client message)
// and triggers outreach-log-generate for each. Cron-driven.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SVC = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(SUPABASE_URL, SVC);

  const cutoff = new Date(Date.now() - 5 * 60 * 1000).toISOString();

  // Conversas vinculadas a campanhas churn, inativas há +5min.
  // IMPORTANTE: ordenar por updated_at DESC pra priorizar conversas recentes —
  // sem ordenação, o limite retornava sempre o mesmo bloco "antigo" e nunca
  // alcançava conversas novas (resumos pro master paravam de sair).
  const { data: stale, error } = await admin
    .from("churn_campaigns")
    .select("conversation_id, updated_at")
    .not("conversation_id", "is", null)
    .lt("updated_at", cutoff)
    .order("updated_at", { ascending: false })
    .limit(200);

  if (error) {
    console.error("[outreach-log-sweep] query error:", error.message);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }

  const ids = (stale ?? []).map((r) => r.conversation_id).filter(Boolean) as string[];
  if (!ids.length) {
    return new Response(JSON.stringify({ ok: true, processed: 0 }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }

  // Logs existentes -> permite reprocessar se houve nova mensagem do cliente
  const { data: existing } = await admin
    .from("client_outreach_log")
    .select("conversation_id, last_client_message_at, ended_at")
    .in("conversation_id", ids);
  const lastSeen = new Map<string, string>();
  for (const r of (existing ?? [])) {
    const ts = r.last_client_message_at ?? r.ended_at ?? "";
    lastSeen.set(r.conversation_id as string, ts);
  }

  // Última mensagem do CLIENTE em cada conversa
  const { data: lastUserMsgs } = await admin
    .from("whatsapp_messages")
    .select("conversation_id, created_at")
    .in("conversation_id", ids)
    .eq("role", "user")
    .order("created_at", { ascending: false });
  const latestUserAt = new Map<string, string>();
  for (const m of (lastUserMsgs ?? [])) {
    const cid = m.conversation_id as string;
    if (!latestUserAt.has(cid)) latestUserAt.set(cid, m.created_at as string);
  }

  const todo = ids.filter((id) => {
    const seen = lastSeen.get(id);
    if (!seen) return true; // sem log, processa
    const newest = latestUserAt.get(id);
    if (!newest) return false; // sem msg do cliente, nada novo
    return new Date(newest).getTime() > new Date(seen).getTime();
  });

  let processed = 0;
  let failed = 0;
  for (const conversation_id of todo) {
    try {
      const r = await fetch(`${SUPABASE_URL}/functions/v1/outreach-log-generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${SVC}` },
        body: JSON.stringify({ conversation_id, force: lastSeen.has(conversation_id) }),
      });
      if (r.ok) processed++;
      else failed++;
    } catch (e) {
      console.warn("dispatch failed for", conversation_id, e);
      failed++;
    }
    // pequeno delay pra não estourar rate-limit do gateway
    await new Promise((res) => setTimeout(res, 500));
  }

  return new Response(JSON.stringify({ ok: true, candidates: todo.length, processed, failed }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" }
  });
});
