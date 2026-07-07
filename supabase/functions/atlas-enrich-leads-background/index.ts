// atlas-enrich-leads-background
// Cron que dispara a cada 1h. Reprocessa NAPs cuja elegibilidade está
// desatualizada (> max_age_hours), o que aciona o pipeline completo do
// atlas-nap-eligibility — incluindo enrichLeads, que popula/refresca o
// cache local `datastone_person_cache`.
//
// Config via body: { limit: 5, max_age_hours: 6 }. Defaults conservadores
// para não estourar a cota da Data Stone quando executado em cron.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-request-id",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const requestId = req.headers.get("x-request-id") ?? crypto.randomUUID();
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const body = await req.json().catch(() => ({}));
    const limit = Math.max(1, Math.min(Number(body?.limit ?? 5), 20));
    const maxAgeHours = Math.max(1, Math.min(Number(body?.max_age_hours ?? 6), 24 * 7));

    // Chama a função existente em modo batch — ela já usa enrichLeads e
    // atualiza atlas_nap_eligibility + datastone_person_cache.
    const { data, error } = await admin.functions.invoke("atlas-nap-eligibility", {
      body: { batch: true, limit, max_age_hours: maxAgeHours },
      headers: { "X-Request-ID": requestId },
    });

    if (error) throw error;

    // Limpeza best-effort: remove entradas expiradas do cache (TTL 30d).
    const { error: delError, count: delCount } = await admin
      .from("datastone_person_cache")
      .delete({ count: "exact" })
      .lt("expires_at", new Date().toISOString());
    if (delError) console.error(`[enrich-bg] req=${requestId} cache cleanup falhou:`, delError);

    return new Response(JSON.stringify({
      request_id: requestId,
      naps_processed: (data as any)?.count ?? 0,
      cache_entries_expired: delCount ?? 0,
    }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json", "X-Request-ID": requestId },
    });
  } catch (e) {
    console.error(`[enrich-bg] req=${requestId} fatal:`, e);
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e), request_id: requestId }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json", "X-Request-ID": requestId },
    });
  }
});
