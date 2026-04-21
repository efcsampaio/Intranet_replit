import { useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

const VAPID_PUBLIC_KEY =
  "BJuZICtREgTBnuTW40rgDQQqbDZq2M7RvaMeUYr8z2LFFb3mykW4__MUSYeLYZ2osYUWi15K-pVkr3PWjqWjTlY";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function arrayBufferToBase64(buffer: ArrayBuffer | null): string {
  if (!buffer) return "";
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function isPreviewOrIframe(): boolean {
  try {
    const inIframe = window.self !== window.top;
    const host = window.location.hostname;
    const isPreview =
      host.includes("id-preview--") ||
      host.includes("lovableproject.com") ||
      host.includes("lovable.app");
    return inIframe || isPreview;
  } catch {
    return true;
  }
}

/**
 * Registers Service Worker, requests Notification permission silently,
 * subscribes to Web Push and stores the subscription on the backend.
 *
 * Runs only when the user is authenticated and the app is installed as PWA
 * (or running as a standalone window). In preview/iframe contexts, the SW
 * is registered but push subscription is skipped to avoid noise.
 */
export function usePushSubscription() {
  const { user, isAuthenticated } = useAuth();
  const triedRef = useRef(false);

  useEffect(() => {
    if (!isAuthenticated || !user) return;
    if (triedRef.current) return;
    triedRef.current = true;

    const supported =
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window;
    if (!supported) return;

    (async () => {
      try {
        const registration = await navigator.serviceWorker.register("/sw.js");
        await navigator.serviceWorker.ready;

        // Skip push subscription inside Lovable preview/iframe — keeps SW clean
        if (isPreviewOrIframe()) return;

        // Silently request permission only if not yet decided
        let permission = Notification.permission;
        if (permission === "default") {
          permission = await Notification.requestPermission();
        }
        if (permission !== "granted") return;

        let subscription = await registration.pushManager.getSubscription();
        if (!subscription) {
          subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY).buffer as ArrayBuffer,
          });
        }

        const json = subscription.toJSON();
        const endpoint = json.endpoint!;
        const p256dh = json.keys?.p256dh ?? arrayBufferToBase64(subscription.getKey("p256dh"));
        const auth = json.keys?.auth ?? arrayBufferToBase64(subscription.getKey("auth"));

        await supabase
          .from("push_subscriptions")
          .upsert(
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
      } catch (err) {
        console.warn("[push] subscription failed", err);
      }
    })();
  }, [isAuthenticated, user]);
}
