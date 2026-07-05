// k2cob-resend-queue: drena até 30 mensagens pendentes de k2cob_resend_queue
// e reenvia via WhatsApp Cloud (Meta). Chamado por pg_cron a cada 5min.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText } from "../_shared/whatsapp-cloud.ts";
import { loadRetencaoFinalProtegidos } from "../_shared/blacklist.ts";
import { botDispatchGuard } from "../_shared/business-hours.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BATCH = 30;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const _reqBody = await req.json().catch(() => ({}));
  const _botGuard = botDispatchGuard(_reqBody, corsHeaders);
  if (_botGuard) return _botGuard;



  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  const creds = getCloudCredentials();
  if (!creds) {
    return new Response(JSON.stringify({ error: "missing_meta_creds" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Pega lote
  const { data: batch, error: selErr } = await admin
    .from("k2cob_resend_queue")
    .select("id, conversation_id, phone, body, original_message_id, attempts")
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(BATCH);
  if (selErr) {
    return new Response(JSON.stringify({ error: selErr.message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  if (!batch || batch.length === 0) {
    return new Response(JSON.stringify({ ok: true, processed: 0, remaining: 0 }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Marca como "processing" para evitar duplo envio se rodar concorrente
  const ids = batch.map((r) => r.id);
  await admin.from("k2cob_resend_queue").update({ status: "processing" }).in("id", ids);

  // Blacklist (proteção retenção final)
  const protegidos = await loadRetencaoFinalProtegidos(admin).catch(() => new Set<string>());

  let sent = 0, failed = 0, skipped = 0;
  for (const row of batch) {
    if (protegidos.has(row.phone)) {
      await admin.from("k2cob_resend_queue").update({
        status: "skipped", error: "phone_in_blacklist", attempts: (row.attempts ?? 0) + 1,
      }).eq("id", row.id);
      skipped++;
      continue;
    }

    const res = await sendText({ creds, phone: row.phone, text: row.body });

    if (res.ok) {
      await admin.from("k2cob_resend_queue").update({
        status: "sent",
        wa_message_id: res.messageId ?? null,
        sent_at: new Date().toISOString(),
        attempts: (row.attempts ?? 0) + 1,
        error: null,
      }).eq("id", row.id);

      // Atualiza mensagem original em k2cob_messages
      if (row.original_message_id) {
        await admin.from("k2cob_messages").update({
          wa_status: "sent",
          wa_message_id: res.messageId ?? null,
          error_detail: null,
        }).eq("id", row.original_message_id);
      }
      sent++;
    } else {
      await admin.from("k2cob_resend_queue").update({
        status: "failed",
        error: res.error ?? "send_failed",
        attempts: (row.attempts ?? 0) + 1,
      }).eq("id", row.id);
      failed++;
    }
  }

  const { count: remaining } = await admin
    .from("k2cob_resend_queue")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending");

  return new Response(JSON.stringify({
    ok: true, processed: batch.length, sent, failed, skipped, remaining,
  }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
});
