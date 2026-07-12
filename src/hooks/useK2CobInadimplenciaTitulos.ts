import { useEffect, useState } from "react";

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
 * Projeção de inadimplência (títulos) do mês (ano,mes) segundo regra K2Cob:
 *   base(mes) - base(mes-1), consultando IXC (fn_areceber status=A + contrato=A),
 *   com janela do "mês IXC" respeitando rollover de fim de semana.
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
        const base = import.meta.env.VITE_SUPABASE_URL as string;
        const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;
        const url = `${base}/functions/v1/k2cob-inadimplencia-titulos?ano=${ano}&mes=${mes}`;
        const r = await fetch(url, { headers: { Authorization: `Bearer ${key}`, apikey: key } });
        const payload = await r.json();
        if (cancelled || !payload || payload.error) {
          if (!cancelled) setState((s) => ({ ...s, loading: false }));
          return;
        }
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
