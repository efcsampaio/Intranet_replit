// Função descartável: reenvia o último briefing de handoff comercial
// para o número COMMERCIAL_HANDOFF_NUMBER (teste manual).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function sanitizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("55")) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

async function resolveInstance(evoUrl: string, evoKey: string, fallback: string): Promise<string> {
  try {
    const base = (/^https?:\/\//i.test(evoUrl) ? evoUrl : `https://${evoUrl}`).replace(/\/$/, "");
    const res = await fetch(`${base}/instance/fetchInstances`, { headers: { apikey: evoKey } });
    const list = await res.json();
    if (Array.isArray(list) && list.length) {
      const open = list.find((i: any) => i.connectionStatus === "open") || list[0];
      if (open?.name) return open.name;
    }
  } catch (_) { /* ignore */ }
  return fallback;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const EVO_URL = Deno.env.get("EVOLUTION_API_URL")!;
    const EVO_KEY = Deno.env.get("EVOLUTION_API_KEY")!;
    const FALLBACK_INSTANCE = Deno.env.get("EVOLUTION_INSTANCE") || "Bot_Vendas_k1";
    const COMMERCIAL = Deno.env.get("COMMERCIAL_HANDOFF_NUMBER");

    if (!COMMERCIAL) {
      return new Response(JSON.stringify({ error: "COMMERCIAL_HANDOFF_NUMBER não configurado" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const { data: campaign, error } = await admin
      .from("churn_campaigns")
      .select("id, client_name, phone, handoff_briefing, handoff_sent_at")
      .not("handoff_briefing", "is", null)
      .order("handoff_sent_at", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();

    if (error) throw new Error(`db: ${error.message}`);
    if (!campaign?.handoff_briefing) {
      return new Response(JSON.stringify({ error: "nenhum briefing encontrado" }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const instance = await resolveInstance(EVO_URL, EVO_KEY, FALLBACK_INSTANCE);
    const number = sanitizePhone(COMMERCIAL);
    const base = (/^https?:\/\//i.test(EVO_URL) ? EVO_URL : `https://${EVO_URL}`).replace(/\/$/, "");
    const url = `${base}/message/sendText/${encodeURIComponent(instance)}`;

    const prefix = `🧪 *TESTE — reenvio do último handoff*\n\n`;
    const text = prefix + campaign.handoff_briefing;

    const sendRes = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: EVO_KEY },
      body: JSON.stringify({ number, text }),
    });
    const respText = await sendRes.text();

    return new Response(JSON.stringify({
      ok: sendRes.ok,
      status: sendRes.status,
      instance,
      number,
      campaign_id: campaign.id,
      client_name: campaign.client_name,
      evolution_response: respText.substring(0, 500),
    }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
