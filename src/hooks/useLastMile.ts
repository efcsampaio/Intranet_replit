import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface ModeloAgregado {
  modelo_id: string | null;
  ixc_produto_id: string | null;
  descricao: string;
  categoria: string;
  fabricante: string | null;
  total: number;
  os_abertas_30d: number;
  os_totais_90d: number;
  cancelados: number;
  taxa_os: number;
  taxa_cancel: number;
}

export function useLastMileParque() {
  return useQuery({
    queryKey: ["last-mile", "parque"],
    queryFn: async () => {
      const { data, error, count } = await supabase
        .from("last_mile_equipamento")
        .select("id, modelo_id, ixc_produto_id, descricao, os_abertas_30d, os_totais_90d, cancelamento_flag, status_comodato", { count: "exact" })
        .eq("status_comodato", "E")
        .eq("cancelamento_flag", false)
        .limit(40000);
      if (error) throw error;
      return { rows: data ?? [], total: count ?? 0 };
    },
    staleTime: 60_000,
  });
}

export function useLastMileModelos() {
  return useQuery({
    queryKey: ["last-mile", "modelos"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("last_mile_equipamento_modelo")
        .select("id, ixc_produto_id, descricao, categoria, fabricante")
        .eq("ativo", true);
      if (error) throw error;
      return data ?? [];
    },
    staleTime: 5 * 60_000,
  });
}

export function useLastMileAgregado(): { data: ModeloAgregado[]; isLoading: boolean; totalInstalado: number; ultimaSync?: string } {
  const parque = useLastMileParque();
  const modelos = useLastMileModelos();
  const runs = useQuery({
    queryKey: ["last-mile", "last-run"],
    queryFn: async () => {
      const { data } = await supabase
        .from("last_mile_sync_runs")
        .select("finished_at, tipo, status")
        .eq("status", "success")
        .order("finished_at", { ascending: false }).limit(1).maybeSingle();
      return data;
    },
  });

  const agregado = useMemo<ModeloAgregado[]>(() => {
    const rows = parque.data?.rows ?? [];
    const modelosById = new Map((modelos.data ?? []).map(m => [m.id, m]));
    const map = new Map<string, ModeloAgregado>();
    for (const r of rows as any[]) {
      const key = r.modelo_id ?? r.ixc_produto_id ?? r.descricao ?? "desconhecido";
      const m = r.modelo_id ? modelosById.get(r.modelo_id) : null;
      let acc = map.get(key);
      if (!acc) {
        acc = {
          modelo_id: r.modelo_id ?? null,
          ixc_produto_id: r.ixc_produto_id ?? null,
          descricao: m?.descricao ?? r.descricao ?? "—",
          categoria: m?.categoria ?? "OUTRO",
          fabricante: m?.fabricante ?? null,
          total: 0, os_abertas_30d: 0, os_totais_90d: 0, cancelados: 0,
          taxa_os: 0, taxa_cancel: 0,
        };
        map.set(key, acc);
      }
      acc.total += 1;
      acc.os_abertas_30d += r.os_abertas_30d ?? 0;
      acc.os_totais_90d += r.os_totais_90d ?? 0;
      if (r.cancelamento_flag) acc.cancelados += 1;
    }
    const CATEGORIAS_VISIVEIS = new Set(["ONT", "ONU", "ROTEADOR"]);
    const arr = Array.from(map.values())
      .filter(a => CATEGORIAS_VISIVEIS.has(a.categoria))
      .map(a => ({
        ...a,
        taxa_os: a.total ? (a.os_totais_90d / a.total) : 0,
        taxa_cancel: a.total ? (a.cancelados / a.total) : 0,
      }));
    arr.sort((a, b) => b.total - a.total);
    return arr;
  }, [parque.data, modelos.data]);

  return {
    data: agregado,
    isLoading: parque.isLoading || modelos.isLoading,
    totalInstalado: agregado.reduce((a, b) => a + b.total, 0),
    ultimaSync: runs.data?.finished_at ?? undefined,
  };
}

export async function triggerLastMileSync() {
  const parque = await supabase.functions.invoke("last-mile-sync-parque", { body: {} });
  if (parque.error) throw parque.error;
  const met = await supabase.functions.invoke("last-mile-sync-metricas", { body: { limit: 2000 } });
  if (met.error) throw met.error;
  return { parque: parque.data, metricas: met.data };
}
