import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface InadimplenciaTitulosResult {
  loading: boolean;
  projecao_titulos: number;
  projecao_valor: number;
  target: { titulos: number; clientes: number; valor: number } | null;
  prev: { titulos: number; clientes: number; valor: number } | null;
  range_target: { from: string; to: string } | null;
  range_prev: { from: string; to: string } | null;
}

/**
 * Calcula a projeção de inadimplência (em títulos) para (ano, mes)
 * como base_do_mes(ano,mes) - base_do_mes_anterior, consultando o IXC.
 * A janela do mês respeita o rollover de fim de semana no dia 30/31.
 */
export function useK2CobInadimplenciaTitulos(ano: number, mes: number): InadimplenciaTitulosResult {
  const [state, setState] = useState<InadimplenciaTitulosResult>({
    loading: true,
    projecao_titulos: 0,
    projecao_valor: 0,
    target: null,
    prev: null,
    range_target: null,
    range_prev: null,
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setState((s) => ({ ...s, loading: true }));
      try {
        const { data, error } = await supabase.functions.invoke("k2cob-inadimplencia-titulos", {
          body: null,
          method: "GET" as any,
          headers: {},
          // supabase-js doesn't pass query params via invoke; fallback to fetch
        } as any).catch(() => ({ data: null, error: new Error("invoke failed") } as any));

        let payload: any = data;
        if (!payload) {
          const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/k2cob-inadimplencia-titulos?ano=${ano}&mes=${mes}`;
          const r = await fetch(url, {
            headers: { Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}` },
          });
          payload = await r.json();
        }
        if (cancelled || !payload || payload.error) return;
        setState({
          loading: false,
          projecao_titulos: Number(payload.projecao_titulos ?? 0),
          projecao_valor: Number(payload.projecao_valor ?? 0),
          target: payload.target ?? null,
          prev: payload.prev ?? null,
          range_target: payload.range_target ?? null,
          range_prev: payload.range_prev ?? null,
        });
      } catch {
        if (!cancelled) setState((s) => ({ ...s, loading: false }));
      }
    })();
    return () => { cancelled = true; };
  }, [ano, mes]);

  return state;
}
