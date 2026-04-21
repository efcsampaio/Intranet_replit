import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import webpush from "npm:web-push@3.6.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY")!;
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY")!;
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") || "mailto:admin@k2network.com.br";

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

interface SendPushBody {
  title?: string;
  body: string;
  level?: "baixo" | "medio" | "alto";
  url?: string;
  // optional: target specific users; if omitted, sends to ALL subscribers
  user_ids?: string[];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // Auth: must be a logged-in user. Admin-only is enforced via DB role check below.
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const token = authHeader.replace("Bearer ", "");
    const { data: userData, error: userErr } = await supabase.auth.getUser(token);
    if (userErr || !userData.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: isAdminData } = await supabase.rpc("is_admin", {
      _user_id: userData.user.id,
    });
    if (!isAdminData) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const payload = (await req.json()) as SendPushBody;
    if (!payload?.body || typeof payload.body !== "string") {
      return new Response(JSON.stringify({ error: "Missing 'body'" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let query = supabase.from("push_subscriptions").select("*");
    if (payload.user_ids?.length) {
      query = query.in("user_id", payload.user_ids);
    }
    const { data: subs, error: subsErr } = await query;
    if (subsErr) throw subsErr;

    const notification = JSON.stringify({
      title: payload.title || "K2 Intranet",
      body: payload.body,
      level: payload.level || "baixo",
      url: payload.url || "/",
      tag: "k2-push",
    });

    let sent = 0;
    let failed = 0;
    const staleEndpoints: string[] = [];

    await Promise.all(
      (subs || []).map(async (s: any) => {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            notification
          );
          sent++;
        } catch (err: any) {
          failed++;
          const reason = typeof err?.body === "string" ? err.body : JSON.stringify(err?.body ?? {});
          // 404/410 = subscription expired/unregistered; 400 VapidPkHashMismatch = subscription criada com outra chave VAPID
          if (
            err?.statusCode === 404 ||
            err?.statusCode === 410 ||
            (err?.statusCode === 400 && reason.includes("VapidPkHashMismatch"))
          ) {
            staleEndpoints.push(s.endpoint);
          }
          console.warn("[send-push] failed", err?.statusCode, err?.body);
        }
      })
    );

    if (staleEndpoints.length) {
      await supabase
        .from("push_subscriptions")
        .delete()
        .in("endpoint", staleEndpoints);
    }

    return new Response(
      JSON.stringify({ sent, failed, total: subs?.length || 0 }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
    );
  } catch (err) {
    console.error("[send-push] error", err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
