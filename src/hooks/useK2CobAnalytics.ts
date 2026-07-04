import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";

export type K2CobAnalyticsRow = {
  mes: string;
  churn_qtd: number;
  churn_pct: number;
  churn_vigente_qtd: number;
  churn_vigente_pct: number;
  pagaram_em_dia_qtd: number;
  inadimplentes_qtd: number;
  bloqueados_qtd: number;
  base_ativa_inicio_mes: number;
};

export function useK2CobAnalytics(months: number) {
  const [rows, setRows] = useState<K2CobAnalyticsRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error } = await (supabase.rpc as any)("k2cob_analytics_mensal", {
      p_months: months,
    });
    if (error) {
      setError(error.message);
      setRows([]);
    } else {
      setRows((data ?? []) as K2CobAnalyticsRow[]);
    }
    setLoading(false);
  }, [months]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  return { rows, loading, error, refresh: fetchData };
}
