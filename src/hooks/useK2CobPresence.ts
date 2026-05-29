import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

const HEARTBEAT_MS = 30_000;

export function useK2CobPresence(enabled: boolean) {
  const { user } = useAuth();
  const [isOnline, setIsOnline] = useState(false);
  const [loading, setLoading] = useState(false);
  const beatRef = useRef<number | null>(null);

  // verifica estado atual ao montar
  useEffect(() => {
    if (!user || !enabled) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("k2cob_agent_presence" as any)
        .select("status,last_heartbeat")
        .eq("user_id", user.id)
        .maybeSingle();
      if (cancelled) return;
      const fresh =
        data &&
        (data as any).status === "online" &&
        new Date((data as any).last_heartbeat).getTime() > Date.now() - 90_000;
      setIsOnline(!!fresh);
    })();
    return () => {
      cancelled = true;
    };
  }, [user, enabled]);

  // heartbeat
  useEffect(() => {
    if (!isOnline || !user) return;
    const beat = async () => {
      await supabase
        .from("k2cob_agent_presence" as any)
        .update({ last_heartbeat: new Date().toISOString() } as any)
        .eq("user_id", user.id);
    };
    beatRef.current = window.setInterval(beat, HEARTBEAT_MS);
    return () => {
      if (beatRef.current) window.clearInterval(beatRef.current);
    };
  }, [isOnline, user]);

  // sai automático ao fechar a aba
  useEffect(() => {
    if (!isOnline || !user) return;
    const handler = () => {
      navigator.sendBeacon?.(
        `${import.meta.env.VITE_SUPABASE_URL}/rest/v1/k2cob_agent_presence?user_id=eq.${user.id}`,
        new Blob(
          [JSON.stringify({ status: "offline" })],
          { type: "application/json" },
        ),
      );
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isOnline, user]);

  const enter = async () => {
    if (!user) return;
    setLoading(true);
    await supabase
      .from("k2cob_agent_presence" as any)
      .upsert(
        {
          user_id: user.id,
          status: "online",
          entered_at: new Date().toISOString(),
          last_heartbeat: new Date().toISOString(),
        } as any,
        { onConflict: "user_id" },
      );
    setIsOnline(true);
    setLoading(false);
  };

  const leave = async () => {
    if (!user) return;
    setLoading(true);
    await supabase
      .from("k2cob_agent_presence" as any)
      .update({ status: "offline" } as any)
      .eq("user_id", user.id);
    setIsOnline(false);
    setLoading(false);
  };

  return { isOnline, loading, enter, leave };
}
