import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface K2CobAlvoStats {
  total: number;
  bloqueio_auto: number;
  em_atraso: number;
  valor_total: number;
  ticket_medio: number;
  dias_atraso_medio: number;
  snapshot_em: string | null;
}

export function useK2CobAlvoStats() {
  const [stats, setStats] = useState<K2CobAlvoStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      // pega tudo agregando em memória — universo pequeno (~2.8k contratos)
      const { data, error } = await supabase
        .from("k2cob_contratos_alvo" as any)
        .select("status_label,valor_em_aberto,dias_atraso,snapshot_em")
        .limit(10000);
      if (!mounted) return;
      if (error || !data) {
        setStats({
          total: 0,
          bloqueio_auto: 0,
          em_atraso: 0,
          valor_total: 0,
          ticket_medio: 0,
          dias_atraso_medio: 0,
          snapshot_em: null,
        });
        setLoading(false);
        return;
      }
      const rows = data as any[];
      const total = rows.length;
      const bloq = rows.filter((r) => r.status_label === "bloqueio_auto").length;
      const atr = rows.filter((r) => r.status_label === "em_atraso").length;
      const valor = rows.reduce((s, r) => s + Number(r.valor_em_aberto ?? 0), 0);
      const dias = rows
        .map((r) => Number(r.dias_atraso ?? 0))
        .filter((n) => Number.isFinite(n) && n > 0);
      const diasMedio = dias.length ? dias.reduce((a, b) => a + b, 0) / dias.length : 0;
      const snapshot = rows
        .map((r) => r.snapshot_em as string | null)
        .filter(Boolean)
        .sort()
        .pop() ?? null;
      setStats({
        total,
        bloqueio_auto: bloq,
        em_atraso: atr,
        valor_total: valor,
        ticket_medio: total ? valor / total : 0,
        dias_atraso_medio: diasMedio,
        snapshot_em: snapshot,
      });
      setLoading(false);
    };
    load();
    const t = setInterval(load, 5 * 60_000);
    return () => {
      mounted = false;
      clearInterval(t);
    };
  }, []);

  const triggerSync = async () => {
    const { error } = await supabase.functions.invoke("k2cob-sync-contratos-alvo");
    return !error;
  };

  return { stats, loading, triggerSync };
}
