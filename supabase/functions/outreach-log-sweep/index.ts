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

  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  // Conversas vinculadas a campanhas churn, inativas há +24h, sem log ainda
  const { data: stale, error } = await admin
    .from("churn_campaigns")
    .select("conversation_id")
    .not("conversation_id", "is", null)
    .lt("updated_at", cutoff)
    .limit(50);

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

  // Filtra os que já têm log
  const { data: existing } = await admin
    .from("client_outreach_log")
    .select("conversation_id")
    .in("conversation_id", ids);
  const already = new Set((existing ?? []).map((r) => r.conversation_id));
  const todo = ids.filter((id) => !already.has(id));

  let processed = 0;
  let failed = 0;
  for (const conversation_id of todo) {
    try {
      const r = await fetch(`${SUPABASE_URL}/functions/v1/outreach-log-generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${SVC}` },
        body: JSON.stringify({ conversation_id }),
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
