import { useEffect, useState } from "react";

export interface BaselineStats {
  loading: boolean;
  baseline_titulos: number;
  baseline_valor: number;
  retidos_titulos: number;
  retidos_valor: number;
  restante_titulos: number;
  restante_valor: number;
  curva_diaria: Array<{ data: string; pagos: number; valor: number }>;
}

/**
 * Stats do baseline persistido (k2cob_inadimplencia_baseline) para o mês fechado
 * (ano,mes). retidos_titulos = títulos da safra que já foram pagos desde o
 * fechamento (curva histórica preservada).
 */
export function useK2CobInadimplenciaBaselineStats(ano: number, mes: number): BaselineStats {
  const [state, setState] = useState<BaselineStats>({
    loading: true,
    baseline_titulos: 0,
    baseline_valor: 0,
    retidos_titulos: 0,
    retidos_valor: 0,
    restante_titulos: 0,
    restante_valor: 0,
    curva_diaria: [],
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setState((s) => ({ ...s, loading: true }));
      try {
        const base = import.meta.env.VITE_SUPABASE_URL as string;
        const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;
        const url = `${base}/functions/v1/k2cob-inadimplencia-baseline?ano=${ano}&mes=${mes}`;
        const r = await fetch(url, { headers: { Authorization: `Bearer ${key}`, apikey: key } });
        const p = await r.json();
        if (cancelled || !p || p.error) {
          if (!cancelled) setState((s) => ({ ...s, loading: false }));
          return;
        }
        setState({
          loading: false,
          baseline_titulos: Number(p.baseline_titulos ?? 0),
          baseline_valor: Number(p.baseline_valor ?? 0),
          retidos_titulos: Number(p.retidos_titulos ?? 0),
          retidos_valor: Number(p.retidos_valor ?? 0),
          restante_titulos: Number(p.restante_titulos ?? 0),
          restante_valor: Number(p.restante_valor ?? 0),
          curva_diaria: Array.isArray(p.curva_diaria) ? p.curva_diaria : [],
        });
      } catch {
        if (!cancelled) setState((s) => ({ ...s, loading: false }));
      }
    })();
    return () => { cancelled = true; };
  }, [ano, mes]);

  return state;
}
