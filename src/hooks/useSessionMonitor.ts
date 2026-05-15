import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import type { RealtimeChannel } from "@supabase/supabase-js";

type DeviceType = "mobile" | "tablet" | "desktop";

function detectDevice(): DeviceType {
  const ua = navigator.userAgent || "";
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua)) return "tablet";
  if (/Mobi|Android|iPhone|iPod/i.test(ua)) return "mobile";
  return "desktop";
}

const PRESENCE_CHANNEL = "online-users";

export interface PresenceState {
  user_id: string;
  name: string;
  email: string;
  device_type: DeviceType;
  online_at: string;
}

// ---------- Singleton de canal de presença ----------
let presenceChannel: RealtimeChannel | null = null;
let presenceSubscribed = false;
let presenceState = new Map<string, PresenceState>();
const presenceListeners = new Set<(m: Map<string, PresenceState>) => void>();
let refCount = 0;

function notifyPresence() {
  presenceListeners.forEach((fn) => fn(new Map(presenceState)));
}

function ensurePresenceChannel(userId: string) {
  if (presenceChannel) return presenceChannel;
  const channel = supabase.channel(PRESENCE_CHANNEL, {
    config: { presence: { key: userId } },
  });

  const sync = () => {
    const state = channel.presenceState() as Record<string, PresenceState[]>;
    const map = new Map<string, PresenceState>();
    Object.values(state).forEach((arr) => {
      arr.forEach((p) => {
        if (p?.user_id) map.set(p.user_id, p);
      });
    });
    presenceState = map;
    notifyPresence();
  };

  channel
    .on("presence", { event: "sync" }, sync)
    .on("presence", { event: "join" }, sync)
    .on("presence", { event: "leave" }, sync);

  presenceChannel = channel;
  return channel;
}

/**
 * Mantém o usuário atual visível em um canal Realtime de presença
 * e registra silenciosamente eventos suspeitos (copiar, PrintScreen,
 * DevTools, etc.) na tabela security_events.
 */
export function useSessionMonitor() {
  const { user } = useAuth();
  const lastEventAt = useRef<Record<string, number>>({});

  useEffect(() => {
    if (!user) return;
    const device = detectDevice();

    // ---------- Presença ----------
    const channel = ensurePresenceChannel(user.id);
    refCount += 1;

    const trackSelf = async () => {
      try {
        await channel.track({
          user_id: user.id,
          name: user.name,
          email: user.email,
          device_type: device,
          online_at: new Date().toISOString(),
        } satisfies PresenceState);
      } catch {
        /* silencioso */
      }
    };

    if (!presenceSubscribed) {
      presenceSubscribed = true;
      channel.subscribe((status) => {
        if (status === "SUBSCRIBED") void trackSelf();
      });
    } else {
      void trackSelf();
    }


    // ---------- Monitoria silenciosa ----------
    async function logEvent(event_type: string, severity: "info" | "warn" | "alert", details: Record<string, unknown> = {}) {
      const now = Date.now();
      const last = lastEventAt.current[event_type] ?? 0;
      if (now - last < 3000) return;
      lastEventAt.current[event_type] = now;

      try {
        await supabase.from("security_events" as any).insert({
          user_id: user.id,
          user_email: user.email,
          user_name: user.name,
          event_type,
          severity,
          page_url: window.location.pathname + window.location.search,
          user_agent: navigator.userAgent,
          device_type: device,
          details,
        } as any);
      } catch {
        /* silencioso */
      }
    }

    const onCopy = () => logEvent("copy", "warn", { selection: window.getSelection()?.toString().slice(0, 200) ?? "" });
    const onCut = () => logEvent("cut", "warn", { selection: window.getSelection()?.toString().slice(0, 200) ?? "" });
    const onPaste = () => logEvent("paste", "info");
    const onContextMenu = () => logEvent("contextmenu", "info");

    const onKey = (e: KeyboardEvent) => {
      const k = e.key;
      if (k === "PrintScreen") {
        logEvent("printscreen_key", "alert");
      } else if (e.ctrlKey || e.metaKey) {
        if (k === "p" || k === "P") logEvent("print_shortcut", "warn");
        else if (k === "s" || k === "S") logEvent("save_shortcut", "warn");
        else if (e.shiftKey && (k === "I" || k === "i" || k === "J" || k === "j" || k === "C" || k === "c")) {
          logEvent("devtools_shortcut", "alert", { key: k });
        }
      } else if (k === "F12") {
        logEvent("devtools_shortcut", "alert", { key: "F12" });
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") logEvent("tab_hidden", "info");
    };

    let devtoolsOpen = false;
    const devtoolsCheck = () => {
      const threshold = 160;
      const widthDiff = window.outerWidth - window.innerWidth;
      const heightDiff = window.outerHeight - window.innerHeight;
      const open = widthDiff > threshold || heightDiff > threshold;
      if (open && !devtoolsOpen) {
        devtoolsOpen = true;
        logEvent("devtools_opened", "alert", { widthDiff, heightDiff });
      } else if (!open && devtoolsOpen) {
        devtoolsOpen = false;
      }
    };
    const devtoolsTimer = window.setInterval(devtoolsCheck, 4000);

    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCut);
    document.addEventListener("paste", onPaste);
    document.addEventListener("contextmenu", onContextMenu);
    document.addEventListener("keydown", onKey);
    document.addEventListener("visibilitychange", onVisibility);

    logEvent("session_started", "info", { device });

    return () => {
      window.clearInterval(devtoolsTimer);
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCut);
      document.removeEventListener("paste", onPaste);
      document.removeEventListener("contextmenu", onContextMenu);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", onVisibility);
      refCount -= 1;
      if (refCount <= 0 && presenceChannel) {
        supabase.removeChannel(presenceChannel);
        presenceChannel = null;
        presenceSubscribed = false;
        presenceState = new Map();
        notifyPresence();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);
}

/**
 * Hook para consumir os usuários online via canal de presença.
 * Reaproveita o mesmo canal do useSessionMonitor para evitar
 * conflitos de "presence callbacks after subscribe".
 */
export function useOnlineUsers(): Map<string, PresenceState> {
  const [presences, setPresences] = useState<Map<string, PresenceState>>(() => new Map(presenceState));

  useEffect(() => {
    const listener = (m: Map<string, PresenceState>) => setPresences(m);
    presenceListeners.add(listener);
    setPresences(new Map(presenceState));
    return () => {
      presenceListeners.delete(listener);
    };
  }, []);

  return presences;
}
