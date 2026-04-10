import { useEffect, useRef } from "react";
import type { Announcement } from "@/hooks/useAnnouncement";

const DEFAULT_TITLE = "K2 Intranet";

const ALERT_TITLES: Record<Announcement["level"], string> = {
  baixo: "💬 Aviso – K2 Intranet",
  medio: "⚠️ Atenção – K2 Intranet",
  alto: "🔴 URGENTE – K2 Intranet",
};

export function useAnnouncementTitle(announcement: Announcement | null) {
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }

    if (!announcement || !announcement.active) {
      document.title = DEFAULT_TITLE;
      return;
    }

    const alertTitle = ALERT_TITLES[announcement.level];
    let toggle = false;

    intervalRef.current = setInterval(() => {
      document.title = toggle ? DEFAULT_TITLE : alertTitle;
      toggle = !toggle;
    }, 1500);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      document.title = DEFAULT_TITLE;
    };
  }, [announcement?.active, announcement?.level]);
}
