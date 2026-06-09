import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

const HEARTBEAT_MS = 30_000;

export type AgentStatus = "online" | "pausa" | "offline";

export function useK2CobPresence(active: boolean) {
  const { user } = useAuth();
  const [status, setStatusState] = useState<AgentStatus>("offline");
  const [loading, setLoading] = useState(false);
  const beatRef = useRef<number | null>(null);

  // Quando a sessão ativa, carrega o status atual do agente do banco
  // para não sobrescrever um "online" preexistente ao reabrir a tela.
  useEffect(() => {
    if (!active || !user) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("k2cob_agent_presence" as any)
        .select("status")
        .eq("user_id", user.id)
        .maybeSingle();
      if (cancelled) return;
      const persisted = (data as any)?.status as AgentStatus | undefined;
      if (persisted && persisted !== "offline") {
        setStatusState(persisted);
      }
    })();
    return () => { cancelled = true; };
  }, [active, user]);


  // heartbeat enquanto sessão ativa (online ou pausa)
  useEffect(() => {
    if (!active || !user || status === "offline") return;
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
  }, [active, user, status]);

  // sai automático ao fechar a aba
  useEffect(() => {
    if (!active || !user || status === "offline") return;
    const handler = () => {
      navigator.sendBeacon?.(
        `${import.meta.env.VITE_SUPABASE_URL}/rest/v1/k2cob_agent_presence?user_id=eq.${user.id}`,
        new Blob([JSON.stringify({ status: "offline" })], { type: "application/json" }),
      );
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [active, user, status]);

  const setStatus = async (next: AgentStatus) => {
    if (!user) return;
    setLoading(true);
    if (next === "offline") {
      await supabase
        .from("k2cob_agent_presence" as any)
        .update({ status: "offline" } as any)
        .eq("user_id", user.id);
    } else {
      await supabase.from("k2cob_agent_presence" as any).upsert(
        {
          user_id: user.id,
          status: next,
          entered_at: new Date().toISOString(),
          last_heartbeat: new Date().toISOString(),
        } as any,
        { onConflict: "user_id" },
      );
    }
    setStatusState(next);
    setLoading(false);
  };

  return { status, loading, setStatus };
}
