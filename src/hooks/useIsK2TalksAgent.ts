import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

/**
 * Retorna true se o usuário logado for **supervisor ou admin** de uma fila
 * específica do K2Talks (role_in_queue in ('supervisor','admin') e ativo).
 * Esses usuários recebem permissão equivalente à de supervisor/admin global
 * para atender e transferir clientes daquela fila.
 *
 * Operadores comuns (role_in_queue = 'operador') NÃO retornam true aqui —
 * eles continuam apenas atendendo seus próprios chats.
 */
export function useIsK2TalksQueueSupervisor(queueKey: string): boolean {
  const { user } = useAuth();
  const [isSup, setIsSup] = useState(false);

  useEffect(() => {
    let mounted = true;
    if (!user?.id || !queueKey) {
      setIsSup(false);
      return;
    }
    (async () => {
      const { data } = await supabase
        .from("k2talks_queue_agents" as any)
        .select("id")
        .eq("user_id", user.id)
        .eq("queue_key", queueKey)
        .eq("active", true)
        .in("role_in_queue", ["supervisor", "admin"])
        .limit(1)
        .maybeSingle();
      if (mounted) setIsSup(Boolean(data));
    })();
    return () => {
      mounted = false;
    };
  }, [user?.id, queueKey]);

  return isSup;
}

/** @deprecated use useIsK2TalksQueueSupervisor(queueKey) */
export function useIsK2TalksAgent(): boolean {
  return useIsK2TalksQueueSupervisor("k2cob");
}

/**
 * Retorna o papel do usuário logado dentro da fila K2Talks informada
 * (operador, supervisor, admin, backup, …) ou null se ele não estiver
 * cadastrado como agente ativo da fila.
 */
export function useK2TalksQueueRole(queueKey: string): {
  loading: boolean;
  role: string | null;
} {
  const { user } = useAuth();
  const [state, setState] = useState<{ loading: boolean; role: string | null }>({
    loading: true,
    role: null,
  });

  useEffect(() => {
    let mounted = true;
    if (!user?.id || !queueKey) {
      setState({ loading: false, role: null });
      return;
    }
    setState((s) => ({ ...s, loading: true }));
    (async () => {
      const { data } = await supabase
        .from("k2talks_queue_agents" as any)
        .select("role_in_queue")
        .eq("user_id", user.id)
        .eq("queue_key", queueKey)
        .eq("active", true)
        .limit(1)
        .maybeSingle();
      if (!mounted) return;
      setState({ loading: false, role: ((data as any)?.role_in_queue as string) ?? null });
    })();
    return () => {
      mounted = false;
    };
  }, [user?.id, queueKey]);

  return state;
}
