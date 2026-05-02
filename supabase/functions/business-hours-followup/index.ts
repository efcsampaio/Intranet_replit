// Cron: a cada 5 minutos, verifica se entramos no horário comercial.
// Se sim e existem follow-ups pendentes (mensagens recebidas fora do horário),
// reaciona o bot enviando um POST para `whatsapp-ai-respond`, que vai responder
// considerando o histórico — começando com a mensagem de retomada definida na persona.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const TZ = "America/Sao_Paulo";

function partsInTZ(date: Date): { hour: number; weekday: number } {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ, hour: "2-digit", weekday: "short", hour12: false,
  });
  const parts = fmt.formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const wmap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    hour: parseInt(get("hour"), 10) % 24,
    weekday: wmap[get("weekday")] ?? 0,
  };
}

function isBusinessHours(now = new Date()): boolean {
  const p = partsInTZ(now);
  if (p.weekday === 0) return false;
  return p.hour >= 9 && p.hour < 20;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;

    if (!isBusinessHours()) {
      return new Response(JSON.stringify({ skipped: "outside_business_hours" }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const { data: pending, error } = await admin
      .from("whatsapp_pending_followups")
      .select("id, conversation_id, phone")
      .eq("status", "pending")
      .lte("scheduled_for", new Date().toISOString())
      .order("scheduled_for", { ascending: true })
      .limit(50);

    if (error) throw new Error(`db: ${error.message}`);
    if (!pending?.length) {
      return new Response(JSON.stringify({ processed: 0 }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let ok = 0;
    let failed = 0;
    const aiUrl = `${SUPABASE_URL}/functions/v1/whatsapp-ai-respond`;

    for (const p of pending) {
      try {
        // Marca como processando antes da chamada para evitar duplicação
        await admin
          .from("whatsapp_pending_followups")
          .update({ status: "processing", processed_at: new Date().toISOString() })
          .eq("id", p.id);

        const res = await fetch(aiUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: ANON,
            Authorization: `Bearer ${ANON}`,
          },
          body: JSON.stringify({
            conversation_id: p.conversation_id,
            phone: p.phone,
          }),
        });
        const respText = await res.text();

        if (res.ok) {
          await admin
            .from("whatsapp_pending_followups")
            .update({ status: "sent" })
            .eq("id", p.id);
          ok++;
        } else {
          await admin
            .from("whatsapp_pending_followups")
            .update({ status: "failed", error: respText.substring(0, 500) })
            .eq("id", p.id);
          failed++;
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        await admin
          .from("whatsapp_pending_followups")
          .update({ status: "failed", error: msg })
          .eq("id", p.id);
        failed++;
      }
    }

    return new Response(JSON.stringify({ processed: pending.length, ok, failed }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[business-hours-followup] error:", msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
