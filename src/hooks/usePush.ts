import { useEffect, useRef, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

const PUSH_VAPID_KEY_STORAGE = "k2.push.vapid-public-key";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return "";
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function getStoredVapidKey() {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(PUSH_VAPID_KEY_STORAGE);
  } catch {
    return null;
  }
}

function setStoredVapidKey(value: string | null) {
  if (typeof window === "undefined") return;
  try {
    if (value) window.localStorage.setItem(PUSH_VAPID_KEY_STORAGE, value);
    else window.localStorage.removeItem(PUSH_VAPID_KEY_STORAGE);
  } catch {
    // ignore storage failures
  }
}

async function fetchVapidPublicKey() {
  const { data, error } = await supabase.functions.invoke("push-public-key");
  if (error) throw error;

  const vapidPublicKey = data?.vapidPublicKey;
  if (!vapidPublicKey || typeof vapidPublicKey !== "string") {
    throw new Error("Chave pública VAPID indisponível");
  }

  return vapidPublicKey;
}

export type PushStatus =
  | "unsupported"
  | "default"
  | "granted-unsubscribed"
  | "granted-subscribed"
  | "denied";

interface UsePushOptions {
  autoSubscribe?: boolean;
}

export function usePush(opts: UsePushOptions = {}) {
  const { autoSubscribe = true } = opts;
  const { user, isAuthenticated } = useAuth();
  const [status, setStatus] = useState<PushStatus>("default");
  const [busy, setBusy] = useState(false);
  const initRef = useRef(false);

  const supported =
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;

  const refreshStatus = useCallback(async () => {
    if (!supported) {
      setStatus("unsupported");
      return;
    }
    if (Notification.permission === "denied") {
      setStatus("denied");
      return;
    }
    if (Notification.permission === "default") {
      setStatus("default");
      return;
    }
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      setStatus(sub ? "granted-subscribed" : "granted-unsubscribed");
    } catch {
      setStatus("granted-unsubscribed");
    }
  }, [supported]);

  const saveSubscription = useCallback(
    async (subscription: PushSubscription, vapidPublicKey: string) => {
      if (!user) return;
      const json = subscription.toJSON();
      const endpoint = json.endpoint!;
      const p256dh = json.keys?.p256dh ?? arrayBufferToBase64Url(subscription.getKey("p256dh"));
      const auth = json.keys?.auth ?? arrayBufferToBase64Url(subscription.getKey("auth"));

      await supabase.from("push_subscriptions").upsert(
        {
          user_id: user.id,
          endpoint,
          p256dh,
          auth,
          user_agent: navigator.userAgent,
          updated_at: new Date().toISOString(),
        } as any,
        { onConflict: "endpoint" }
      );

      setStoredVapidKey(vapidPublicKey);
    },
    [user]
  );

  const ensureCurrentVapidSubscription = useCallback(
    async (registration: ServiceWorkerRegistration, vapidPublicKey: string) => {
      const existingSubscription = await registration.pushManager.getSubscription();
      if (!existingSubscription) return null;

      const storedVapidKey = getStoredVapidKey();
      if (storedVapidKey === vapidPublicKey) {
        return existingSubscription;
      }

      const endpoint = existingSubscription.endpoint;
      try {
        await existingSubscription.unsubscribe();
      } catch (error) {
        console.warn("[push] failed to remove outdated subscription", error);
      }

      if (endpoint) {
        await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
      }

      return null;
    },
    []
  );

  const subscribe = useCallback(async () => {
    if (!supported || !user) return false;
    setBusy(true);
    try {
      const vapidPublicKey = await fetchVapidPublicKey();
      const registration =
        (await navigator.serviceWorker.getRegistration()) ||
        (await navigator.serviceWorker.register("/sw.js"));
      await navigator.serviceWorker.ready;

      let permission = Notification.permission;
      if (permission === "default") {
        permission = await Notification.requestPermission();
      }
      if (permission !== "granted") {
        await refreshStatus();
        return false;
      }

      let subscription = await ensureCurrentVapidSubscription(registration, vapidPublicKey);
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey).buffer as ArrayBuffer,
        });
      }

      await saveSubscription(subscription, vapidPublicKey);
      setStatus("granted-subscribed");
      return true;
    } catch (err) {
      console.warn("[push] subscribe failed", err);
      return false;
    } finally {
      setBusy(false);
    }
  }, [supported, user, refreshStatus, saveSubscription, ensureCurrentVapidSubscription]);

  const unsubscribe = useCallback(async () => {
    if (!supported) return;
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
      }
      setStoredVapidKey(null);
      setStatus("granted-unsubscribed");
    } finally {
      setBusy(false);
    }
  }, [supported]);

  useEffect(() => {
    if (!isAuthenticated || !user || initRef.current) return;
    initRef.current = true;
    (async () => {
      await refreshStatus();
      if (autoSubscribe && supported && Notification.permission === "granted") {
        await subscribe();
      }
    })();
  }, [isAuthenticated, user, autoSubscribe, supported, refreshStatus, subscribe]);

  return { status, busy, supported, subscribe, unsubscribe, refreshStatus };
}
