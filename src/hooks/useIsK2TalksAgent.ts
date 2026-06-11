import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

/**
 * Retorna true se o usuário logado for agente ativo em pelo menos uma fila
 * do K2Talks. Usado para conceder permissões equivalentes às de
 * supervisor/admin nas telas do K2Cob e Retenção Final.
 */
export function useIsK2TalksAgent(): boolean {
  const { user } = useAuth();
  const [isAgent, setIsAgent] = useState(false);

  useEffect(() => {
    let mounted = true;
    if (!user?.id) {
      setIsAgent(false);
      return;
    }
    (async () => {
      const { data } = await supabase
        .from("k2talks_queue_agents" as any)
        .select("id")
        .eq("user_id", user.id)
        .eq("active", true)
        .limit(1)
        .maybeSingle();
      if (mounted) setIsAgent(Boolean(data));
    })();
    return () => {
      mounted = false;
    };
  }, [user?.id]);

  return isAgent;
}
