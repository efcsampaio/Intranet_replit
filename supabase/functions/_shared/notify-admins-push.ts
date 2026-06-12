// Envia notificação push para todos os admins. Fire-and-forget.
// Usado para alertar quando a Evolution API (ou outro serviço crítico)
// começa a falhar.
//
// TEMPORÁRIO (Evolution API instável): também envia o alerta como mensagem
// WhatsApp via Meta Cloud para Edson, Danilo e Cleyton. Janela de 24h
// precisa estar aberta (cada um manda um "bom dia" para o número da Meta).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import webpush from "npm:web-push@3.6.7";
import { getCloudCredentials, sendText } from "./whatsapp-cloud.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") || "mailto:admin@k2network.com.br";

// Destinos do fallback Meta Cloud enquanto a Evolution está instável.
const META_FALLBACK_PHONES = [
  "5511981969605", // Edson
  "5511953571064", // Danilo
  "5511992497924", // Cleyton
];

// MUTE temporário — Meta Cloud reportada como instável às 13:50 UTC de 12/06/2026.
// Após este horário, os fallbacks voltam a operar normalmente sem precisar de novo deploy.
const META_MUTED_UNTIL = Date.parse("2026-06-12T17:00:00Z");
function metaMuted(): boolean {
  return Date.now() < META_MUTED_UNTIL;
}

let vapidReady = false;
function ensureVapid() {
  if (vapidReady) return true;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return false;
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  vapidReady = true;
  return true;
}

// Throttle: no máx 1 push por chave a cada 5 min (em memória do worker)
const lastSent = new Map<string, number>();
const THROTTLE_MS = 5 * 60 * 1000;

async function sendMetaFallback(title: string, body: string) {
  if (metaMuted()) {
    console.warn("[notifyAdminsPush] meta fallback MUTED until", new Date(META_MUTED_UNTIL).toISOString());
    return;
  }
  try {
    const creds = getCloudCredentials();
    if (!creds) return;
    const text = `🔔 ${title}\n\n${body}`;
    await Promise.all(
      META_FALLBACK_PHONES.map((phone) =>
        sendText({ creds, phone, text }).catch((e) =>
          console.error("[notifyAdminsPush] meta fallback fail", phone, e instanceof Error ? e.message : String(e)),
        ),
      ),
    );
  } catch (e) {
    console.error("[notifyAdminsPush] meta fallback error", e instanceof Error ? e.message : String(e));
  }
}


export async function notifyAdminsPush(opts: {
  title: string;
  body: string;
  level?: "baixo" | "medio" | "alto";
  url?: string;
  dedupeKey?: string;
}): Promise<void> {
  try {
    // MUTE temporário (Meta instável) — também silencia o push web para admins,
    // evitando flood de alarmes de "Evolution API com falha" / "Meta Cloud".
    if (metaMuted()) {
      console.warn("[notifyAdminsPush] MUTED until", new Date(META_MUTED_UNTIL).toISOString(), "title=", opts.title);
      return;
    }
    const key = opts.dedupeKey || opts.title;
    const now = Date.now();
    const last = lastSent.get(key) ?? 0;
    if (now - last < THROTTLE_MS) return;
    lastSent.set(key, now);

    // Fallback Meta Cloud (Evolution instável) — sempre tenta, mesmo sem VAPID.
    await sendMetaFallback(opts.title, opts.body);

    if (!ensureVapid() || !SUPABASE_URL || !SERVICE_ROLE) return;


    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const { data: admins } = await admin
      .from("profiles")
      .select("user_id")
      .eq("role", "admin");
    const ids = (admins ?? []).map((a: any) => a.user_id).filter(Boolean);
    if (ids.length === 0) return;

    const { data: subs } = await admin
      .from("push_subscriptions")
      .select("endpoint, p256dh, auth")
      .in("user_id", ids);
    if (!subs?.length) return;

    const payload = JSON.stringify({
      title: opts.title,
      body: opts.body,
      level: opts.level ?? "alto",
      url: opts.url ?? "/ti",
      tag: opts.dedupeKey ?? "k2-admin-alert",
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
    console.error("[notifyAdminsPush] error", e instanceof Error ? e.message : String(e));
  }
}
