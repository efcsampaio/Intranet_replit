import { useEffect, useRef } from "react";
import type { Announcement } from "@/hooks/useAnnouncement";

const DEFAULT_TITLE = "K2 Intranet";

const ALERT_TITLES: Record<Announcement["level"], string> = {
  baixo: "💬 Aviso – K2 Intranet",
  medio: "⚠️ Atenção – K2 Intranet",
  alto: "🔴 URGENTE – K2 Intranet",
};

const NOTIFICATION_LABELS: Record<Announcement["level"], string> = {
  baixo: "Aviso",
  medio: "Atenção",
  alto: "🔴 URGENTE",
};

/** Plays a short beep using the Web Audio API */
function playAlertSound(level: Announcement["level"]) {
  try {
    const ctx = new AudioContext();
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();

    oscillator.connect(gain);
    gain.connect(ctx.destination);

    // Different tones per level
    const freqs: Record<Announcement["level"], number> = {
      baixo: 440,
      medio: 660,
      alto: 880,
    };
    oscillator.frequency.value = freqs[level];
    oscillator.type = "sine";

    gain.gain.setValueAtTime(0.3, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.8);

    oscillator.start(ctx.currentTime);
    oscillator.stop(ctx.currentTime + 0.8);

    // Repeat beep for alto
    if (level === "alto") {
      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.frequency.value = 880;
      osc2.type = "sine";
      gain2.gain.setValueAtTime(0.3, ctx.currentTime + 0.3);
      gain2.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.1);
      osc2.start(ctx.currentTime + 0.3);
      osc2.stop(ctx.currentTime + 1.1);
    }
  } catch {
    // Web Audio API not available – ignore
  }
}

/** Show a browser notification if permission is granted */
function showBrowserNotification(announcement: Announcement) {
  if (!("Notification" in window)) return;

  const title = `K2 Intranet – ${NOTIFICATION_LABELS[announcement.level]}`;
  const options: NotificationOptions = {
    body: announcement.message,
    icon: "/favicon.ico",
    tag: "k2-announcement",
  };

  const show = async () => {
    // PWA/Android exigem ServiceWorkerRegistration.showNotification().
    // `new Notification()` lança "Illegal constructor" em contexto standalone.
    try {
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          await reg.showNotification(title, options);
          return;
        }
      }
      new Notification(title, options);
    } catch (err) {
      console.warn("[announcement] notification failed", err);
    }
  };

  if (Notification.permission === "granted") {
    void show();
  } else if (Notification.permission !== "denied") {
    Notification.requestPermission().then((perm) => {
      if (perm === "granted") void show();
    });
  }
}

export function useAnnouncementTitle(announcement: Announcement | null) {
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastAnnouncementIdRef = useRef<string | null>(null);

  useEffect(() => {
    // Clean previous interval
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }

    if (!announcement || !announcement.active) {
      document.title = DEFAULT_TITLE;
      lastAnnouncementIdRef.current = null;
      return;
    }

    // Only trigger sound + notification for a NEW announcement (not on every re-render)
    if (announcement.id !== lastAnnouncementIdRef.current) {
      lastAnnouncementIdRef.current = announcement.id;
      playAlertSound(announcement.level);
      showBrowserNotification(announcement);
    }

    // Flash the tab title
    const alertTitle = ALERT_TITLES[announcement.level];
    let toggle = false;

    intervalRef.current = setInterval(() => {
      document.title = toggle ? DEFAULT_TITLE : alertTitle;
      toggle = !toggle;
    }, 1200);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      document.title = DEFAULT_TITLE;
    };
  }, [announcement?.id, announcement?.active, announcement?.level]);
}
