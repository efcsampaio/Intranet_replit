// Envia push festivo de "META BATIDA" para TODOS os inscritos.
// Tema festivo (emojis 🎉🏆🚀) — mesmo espírito do CelebrationMarquee.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import webpush from "npm:web-push@3.6.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY")!;
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY")!;
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") || "mailto:admin@k2network.com.br";

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE);

    // Autenticação: admin obrigatório
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const token = authHeader.replace("Bearer ", "");
    const { data: userData, error: userErr } = await supabase.auth.getUser(token);
    if (userErr || !userData.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const { data: isAdminData } = await supabase.rpc("is_admin", { _user_id: userData.user.id });
    if (!isAdminData) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let body: any = {};
    try { body = await req.json(); } catch { /* noop */ }

    const instalacoes = Number(body?.instalacoes ?? 700);
    const periodo = body?.periodo ? String(body.periodo) : "";

    const title = "🏆 META BATIDA! 🎉";
    const msg =
      `🎉 ${instalacoes} instalações${periodo ? ` em ${periodo}` : ""}! ` +
      `Parabéns, equipe K2! 🚀 Bora pro próximo recorde!`;

    const { data: subs, error: subsErr } = await supabase.from("push_subscriptions").select("*");
    if (subsErr) throw subsErr;

    const payload = JSON.stringify({
      title,
      body: msg,
      level: "alto",
      url: "/comercial",
      tag: "k2-meta-batida",
    });

    let sent = 0, failed = 0;
    const stale: string[] = [];
    await Promise.all((subs || []).map(async (s: any) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload,
        );
        sent++;
      } catch (err: any) {
        failed++;
        const reason = typeof err?.body === "string" ? err.body : JSON.stringify(err?.body ?? {});
        if (err?.statusCode === 404 || err?.statusCode === 410 ||
            (err?.statusCode === 400 && reason.includes("VapidPkHashMismatch"))) {
          stale.push(s.endpoint);
        }
        console.warn("[celebration-push] falha", err?.statusCode, err?.body);
      }
    }));
    if (stale.length) await supabase.from("push_subscriptions").delete().in("endpoint", stale);

    return new Response(JSON.stringify({ sent, failed, total: subs?.length || 0 }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("[celebration-push] error", err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
