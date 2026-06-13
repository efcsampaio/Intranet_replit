// k2cob-test-pix-split: envia 2 mensagens (texto explicativo + código PIX puro)
// para testar o novo formato split do PIX. Apenas admin/cobranca.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return new Response(JSON.stringify({ error: "unauthenticated" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", user.id);
    const allowed = (roles ?? []).some((r: any) => ["admin", "cobranca"].includes(String(r.role)));
    if (!allowed) return new Response(JSON.stringify({ error: "forbidden" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const body = await req.json().catch(() => ({}));
    const phone = String(body?.phone ?? "").replace(/\D/g, "");
    if (!phone) return new Response(JSON.stringify({ error: "missing_phone" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const creds = getCloudCredentials();
    if (!creds) return new Response(JSON.stringify({ error: "no_credentials" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const intro = "Oi! Aqui é a Isabela 💛\n\nSegue o código PIX (copia e cola) referente ao seu boleto em aberto. É só copiar o código abaixo e colar no app do seu banco na opção PIX Copia e Cola.\n\nQualquer dúvida estou por aqui!";
    const pix = "00020126580014br.gov.bcb.pix0136a1b2c3d4-e5f6-7890-abcd-1234567890ab5204000053039865802BR5913K2 TELECOM6009SAO PAULO62070503***6304ABCD";

    const r1 = await sendText({ creds, phone, text: intro });
    const r2 = await sendText({ creds, phone, text: pix });

    return new Response(JSON.stringify({ ok: r1.ok && r2.ok, intro: r1, pix: r2 }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String((e as Error).message ?? e) }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
