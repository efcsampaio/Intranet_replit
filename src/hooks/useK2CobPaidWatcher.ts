import { useEffect, useRef, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";

/**
 * Polling periódico para detectar quando um cliente em atendimento quita a
 * dívida no IXC (parcela some). Mantém em memória o conjunto de conversas
 * recentemente detectadas como "pagas", para piscar UI até a ação do supervisor.
 */
export function useK2CobPaidWatcher(conversationIds: string[]) {
  const [paidIds, setPaidIds] = useState<Set<string>>(new Set());
  const lastRunRef = useRef(0);
  const inflightRef = useRef(false);
  const idsKey = conversationIds.slice().sort().join(",");

  const clearPaid = useCallback((id: string) => {
    setPaidIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  const checkNow = useCallback(async () => {
    if (inflightRef.current) return;
    if (!conversationIds.length) return;
    inflightRef.current = true;
    try {
      const { data, error } = await supabase.functions.invoke(
        "k2cob-check-contract-paid",
        { body: { conversation_ids: conversationIds } },
      );
      if (error) return;
      const paid = (data as any)?.paid as Array<{ conversation_id: string }> | undefined;
      if (paid && paid.length) {
        setPaidIds((prev) => {
          const next = new Set(prev);
          paid.forEach((p) => next.add(p.conversation_id));
          return next;
        });
      }
      lastRunRef.current = Date.now();
    } catch {
      /* ignore */
    } finally {
      inflightRef.current = false;
    }
  }, [conversationIds]);

  useEffect(() => {
    if (!conversationIds.length) return;
    // primeiro tick após 5s para não sobrecarregar mount inicial
    const t0 = setTimeout(() => checkNow(), 5_000);
    const t = setInterval(() => checkNow(), 60_000);
    return () => {
      clearTimeout(t0);
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey]);

  // Remove do set conversas que sumiram da lista (foram encerradas / mudaram status)
  useEffect(() => {
    setPaidIds((prev) => {
      if (!prev.size) return prev;
      const active = new Set(conversationIds);
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (active.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [idsKey]);

  return { paidIds, clearPaid, checkNow };
}
