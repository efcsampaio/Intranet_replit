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
  "5511963611460", // Janiel
];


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

/**
 * Envia texto bruto (sem prefixo/título) via Meta Cloud aos números fixos
 * de fallback (Edson/Danilo/Cleyton). Usado quando o destino original é um
 * grupo do WhatsApp (Meta não envia para grupos) e a Evolution falhou —
 * assim a equipe recebe o conteúdo COMPLETO do alerta, não só o resumo do push.
 */
export async function sendInfraFallbackWhatsapp(text: string): Promise<void> {
  try {
    const creds = getCloudCredentials();
    if (!creds || !text) return;
    await Promise.all(
      META_FALLBACK_PHONES.map((phone) =>
        sendText({ creds, phone, text }).catch((e) =>
          console.error("[sendInfraFallbackWhatsapp] fail", phone, e instanceof Error ? e.message : String(e)),
        ),
      ),
    );
  } catch (e) {
    console.error("[sendInfraFallbackWhatsapp] error", e instanceof Error ? e.message : String(e));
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
