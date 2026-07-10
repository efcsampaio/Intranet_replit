// ixc-enriquecer-daily-report
// Roda 18h SP diariamente. Agrega campaign_aborted_dispatches do dia e
// notifica admins (WhatsApp + push in-app) via notifyAdminsPush.
//
// POST { date?: 'YYYY-MM-DD' (default hoje SP), force?: boolean }

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { notifyAdminsPush } from "../_shared/notify-admins-push.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function todaySP(): string {
  return new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }))
    .toISOString().slice(0, 10);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const body = await req.json().catch(() => ({}));
    const date: string = body?.date || todaySP();
    const startIso = `${date}T00:00:00-03:00`;
    const endIso = `${date}T23:59:59-03:00`;

    const { data: aborted, error } = await admin
      .from("campaign_aborted_dispatches")
      .select("phone, ixc_client_id, client_name, queue_key, function_name, aborted_at")
      .gte("aborted_at", startIso)
      .lte("aborted_at", endIso)
      .order("aborted_at", { ascending: false })
      .limit(5000);
    if (error) throw error;

    const list = aborted ?? [];
    const total = list.length;
    const uniquePhones = new Set(list.map((r: any) => r.phone)).size;

    const byQueue = list.reduce((acc: Record<string, number>, r: any) => {
      const k = r.queue_key || r.function_name || "desconhecido";
      acc[k] = (acc[k] ?? 0) + 1;
      return acc;
    }, {});

    // Total de pendentes na base
    const { count: pendentes } = await admin
      .from("ixc_enriquecer")
      .select("id", { count: "exact", head: true })
      .is("enriched_at", null);

    if (total === 0 && body?.force !== true) {
      return new Response(JSON.stringify({
        ok: true, date, total: 0, sent: false, message: "sem abortos no dia",
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const linhasQueue = Object.entries(byQueue)
      .sort((a, b) => (b[1] as number) - (a[1] as number))
      .map(([k, v]) => `• ${k}: ${v}`)
      .join("\n");

    const amostra = list.slice(0, 8).map((r: any) => {
      const nome = r.client_name ? ` — ${String(r.client_name).slice(0, 30)}` : "";
      return `• ${r.phone}${nome} (${r.queue_key ?? "?"})`;
    }).join("\n");

    const title = `📵 IXC Enriquecer — ${total} disparo(s) abortado(s) hoje`;
    const bodyMsg =
      `Data: ${date}\n` +
      `Total abortado: ${total} (${uniquePhones} número(s) únicos)\n` +
      `Base pendente: ${pendentes ?? 0} cliente(s)\n\n` +
      `Por campanha:\n${linhasQueue || "—"}\n\n` +
      `Amostra:\n${amostra}\n\n` +
      `Corrija o cadastro no IXC e marque como enriquecido em K2Talks → IXC Enriquecer.`;

    await notifyAdminsPush({
      title,
      body: bodyMsg,
      level: "medio",
      url: "/k2talks?tab=ixc-enriquecer",
      dedupeKey: `ixc-enriquecer-daily-${date}`,
    });

    return new Response(JSON.stringify({
      ok: true, date, total, unique_phones: uniquePhones,
      by_queue: byQueue, pendentes_base: pendentes ?? 0, sent: true,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e: any) {
    console.error("[ixc-enriquecer-daily-report]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
