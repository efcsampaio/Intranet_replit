import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { ProjecaoFonte } from "./useK2CobProjecoes";

export interface ProjecaoSnapshotRow {
  snapshot_date: string;
  ano: number;
  mes: number;
  fonte: ProjecaoFonte;
  projetado_cancel: number;
  projetado_retido: number;
  real_cancel: number;
  real_retido: number;
}

/**
 * Retorna todos os snapshots para os meses-alvo informados (ano/mes da projeção).
 * A janela de datas é opcional (default: últimos 90 dias).
 */
export function useK2CobProjecaoSnapshots(targets: { ano: number; mes: number }[], sinceDays = 90) {
  const key = targets.map((t) => `${t.ano}-${t.mes}`).sort().join(",");

  return useQuery<ProjecaoSnapshotRow[]>({
    queryKey: ["k2cob-projecao-snapshots", key, sinceDays],
    queryFn: async () => {
      if (targets.length === 0) return [];
      const since = new Date();
      since.setDate(since.getDate() - sinceDays);
      const sinceIso = since.toISOString().slice(0, 10);

      // Filtro composto: (ano=X and mes=Y) OR (ano=X2 and mes=Y2) ...
      const orFilter = targets
        .map((t) => `and(ano.eq.${t.ano},mes.eq.${t.mes})`)
        .join(",");

      const { data, error } = await supabase
        .from("k2cob_projecao_snapshots" as any)
        .select("snapshot_date, ano, mes, fonte, projetado_cancel, projetado_retido, real_cancel, real_retido")
        .gte("snapshot_date", sinceIso)
        .or(orFilter)
        .order("snapshot_date", { ascending: true });

      if (error) throw error;
      return (data as any[]) as ProjecaoSnapshotRow[];
    },
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}
