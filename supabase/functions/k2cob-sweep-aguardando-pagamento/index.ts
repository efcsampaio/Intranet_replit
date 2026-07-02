// k2cob-sweep-aguardando-pagamento: cron que percorre todas as conversas do
// K2Cob em status 'aguardando_pagamento' (Isabela enviou o PIX e está
// esperando a baixa no IXC) e delega para k2cob-check-contract-paid, que
// verifica o rel_areceber, marca payment_confirmed_at e encerra
// automaticamente (assinado como Isabela) quando não há operador vinculado.
//
// Isso garante que a fila humana não infle: enquanto o watcher da UI só
// checa o que o supervisor está vendo, este cron cobre TODAS as conversas
// aguardando pagamento, com ou sem operador conectado.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const BATCH = 50;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const { data: convs, error } = await admin
      .from("k2cob_conversations")
      .select("id")
      .eq("status", "aguardando_pagamento")
      .is("payment_confirmed_at", null)
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .limit(1000);
    if (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const ids = ((convs as any[]) ?? []).map((c) => String(c.id));
    if (!ids.length) {
      return new Response(JSON.stringify({ ok: true, total: 0, batches: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let paidTotal = 0;
    let batches = 0;
    for (let i = 0; i < ids.length; i += BATCH) {
      const slice = ids.slice(i, i + BATCH);
      try {
        const res = await fetch(`${SUPABASE_URL}/functions/v1/k2cob-check-contract-paid`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${SERVICE_ROLE}`,
          },
          body: JSON.stringify({ conversation_ids: slice }),
        });
        const j = await res.json().catch(() => ({}));
        paidTotal += Array.isArray(j?.paid) ? j.paid.length : 0;
        batches++;
      } catch (e) {
        console.warn("[sweep-aguardando-pagamento] batch failed", String(e).slice(0, 160));
      }
    }

    return new Response(
      JSON.stringify({ ok: true, total: ids.length, batches, paid: paidTotal }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    return new Response(JSON.stringify({ error: "internal", details: String(e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
