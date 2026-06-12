// Envia notificação push para usuários específicos (lista de user_ids).
// Fire-and-forget. Sem throttle interno — quem chama é responsável.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import webpush from "npm:web-push@3.6.7";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") || "mailto:admin@k2network.com.br";

let vapidReady = false;
function ensureVapid() {
  if (vapidReady) return true;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return false;
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  vapidReady = true;
  return true;
}

// KILL SWITCH GLOBAL — instabilidade Meta/Evolution (12/06/2026). Silencia TODOS os
// pushes para usuários até 17:00 UTC (14:00 BRT). Volta automático após esse horário.
const PUSH_GLOBAL_MUTED_UNTIL = Date.parse("2026-06-12T17:00:00Z");

export async function notifyUsersPush(opts: {
  userIds: string[];
  title: string;
  body: string;
  level?: "baixo" | "medio" | "alto";
  url?: string;
  tag?: string;
}): Promise<void> {
  try {
    if (Date.now() < PUSH_GLOBAL_MUTED_UNTIL) {
      console.warn("[notifyUsersPush] GLOBAL MUTE até", new Date(PUSH_GLOBAL_MUTED_UNTIL).toISOString(), "title=", opts.title);
      return;
    }
    const userIds = (opts.userIds ?? []).filter(Boolean);
    if (userIds.length === 0) return;
    if (!ensureVapid() || !SUPABASE_URL || !SERVICE_ROLE) return;

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const { data: subs } = await admin
      .from("push_subscriptions")
      .select("endpoint, p256dh, auth")
      .in("user_id", userIds);
    if (!subs?.length) return;

    const payload = JSON.stringify({
      title: opts.title,
      body: opts.body,
      level: opts.level ?? "medio",
      url: opts.url ?? "/crm",
      tag: opts.tag ?? "k2-user-alert",
    });

    const stale: string[] = [];
    await Promise.all(subs.map(async (s: any) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload,
        );
      } catch (err: any) {
        if (err?.statusCode === 404 || err?.statusCode === 410) stale.push(s.endpoint);
      }
    }));
    if (stale.length) {
      await admin.from("push_subscriptions").delete().in("endpoint", stale);
    }
  } catch (e) {
    console.error("[notifyUsersPush] error", e instanceof Error ? e.message : String(e));
  }
}
