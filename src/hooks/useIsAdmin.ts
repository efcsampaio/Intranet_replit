import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

/**
 * Verifica admin via RPC `is_admin` no servidor (fonte de verdade = user_roles).
 * Não confia em localStorage nem em profiles.role no cliente.
 *
 * Retorna:
 *  - loading: enquanto a checagem no servidor está em andamento
 *  - isAdmin: true/false conforme retorno do RPC
 */
export function useIsAdmin(): { loading: boolean; isAdmin: boolean } {
  const { user, isAuthenticated, loading: authLoading } = useAuth();
  const [state, setState] = useState<{ loading: boolean; isAdmin: boolean }>({
    loading: true,
    isAdmin: false,
  });

  useEffect(() => {
    let cancelled = false;

    async function check() {
      if (authLoading) return;
      if (!isAuthenticated || !user?.id) {
        if (!cancelled) setState({ loading: false, isAdmin: false });
        return;
      }
      const { data, error } = await supabase.rpc("is_admin", { _user_id: user.id });
      if (cancelled) return;
      if (error) {
        setState({ loading: false, isAdmin: false });
        return;
      }
      setState({ loading: false, isAdmin: Boolean(data) });
    }

    check();
    return () => {
      cancelled = true;
    };
  }, [authLoading, isAuthenticated, user?.id]);

  return state;
}
