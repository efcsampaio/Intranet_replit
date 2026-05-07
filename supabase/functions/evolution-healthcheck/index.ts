// Healthcheck do WhatsApp Cloud API (Meta).
// Valida secrets, consulta GET /{phone_number_id} para confirmar token+número,
// e mostra último envio registrado.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const GRAPH_VERSION = "v21.0";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const TOKEN = Deno.env.get("WHATSAPP_ACCESS_TOKEN") ?? "";
    const PHONE_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") ?? "";
    const WABA_ID = Deno.env.get("WHATSAPP_BUSINESS_ACCOUNT_ID") ?? "";

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const result: any = {
      provider: "whatsapp_cloud",
      configured: { token: !!TOKEN, phone_number_id: !!PHONE_ID, waba_id: !!WABA_ID },
      token_length: TOKEN.length,
      phone_number_id: PHONE_ID || null,
      phone_info: null as any,
      templates: [] as any[],
      recommendation: null as string | null,
      last_outreach: null as any,
      fetch_error: null as string | null,
    };

    if (TOKEN && PHONE_ID) {
      try {
        const r = await fetch(
          `https://graph.facebook.com/${GRAPH_VERSION}/${PHONE_ID}?fields=display_phone_number,verified_name,quality_rating,code_verification_status`,
          { headers: { Authorization: `Bearer ${TOKEN}` } },
        );
        const json = await r.json();
        if (r.ok) {
          result.phone_info = json;
        } else {
          result.fetch_error = `phone HTTP ${r.status}: ${JSON.stringify(json).slice(0, 250)}`;
        }
      } catch (e) {
        result.fetch_error = `Network: ${e instanceof Error ? e.message : String(e)}`;
      }

      // Lista templates da WABA (se tivermos o ID)
      if (WABA_ID) {
        try {
          const tr = await fetch(
            `https://graph.facebook.com/${GRAPH_VERSION}/${WABA_ID}/message_templates?fields=name,status,language&limit=50`,
            { headers: { Authorization: `Bearer ${TOKEN}` } },
          );
          const tj = await tr.json();
          if (tr.ok && Array.isArray(tj?.data)) {
            result.templates = tj.data.map((t: any) => ({
              name: t.name, status: t.status, language: t.language,
            }));
          }
        } catch { /* ignore */ }
      }
    }

    if (!TOKEN || !PHONE_ID) {
      result.recommendation = "⚠ Configure WHATSAPP_ACCESS_TOKEN e WHATSAPP_PHONE_NUMBER_ID nos secrets.";
    } else if (result.fetch_error) {
      result.recommendation = "⚠ Token inválido ou sem permissão no número. Veja o erro abaixo.";
    } else if (result.phone_info?.display_phone_number) {
      result.recommendation = `OK: conectado ao número ${result.phone_info.display_phone_number} (${result.phone_info.verified_name || "sem nome"}).`;
    } else {
      result.recommendation = "⚠ Resposta inesperada do Graph API.";
    }

    const { data: lastOutreach } = await admin
      .from("whatsapp_outreach")
      .select("phone, status, error, created_at")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    result.last_outreach = lastOutreach ?? null;

    return new Response(JSON.stringify(result), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
