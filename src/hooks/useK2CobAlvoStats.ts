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
      // Counts por status_label — head:true evita trazer linhas
      const [bloqRes, atrRes, totalRes, latestRes] = await Promise.all([
        supabase
          .from("k2cob_contratos_alvo" as any)
          .select("ixc_contract_id", { count: "exact", head: true })
          .eq("status_label", "bloqueio_auto"),
        supabase
          .from("k2cob_contratos_alvo" as any)
          .select("ixc_contract_id", { count: "exact", head: true })
          .eq("status_label", "em_atraso"),
        supabase
          .from("k2cob_contratos_alvo" as any)
          .select("ixc_contract_id", { count: "exact", head: true }),
        supabase
          .from("k2cob_contratos_alvo" as any)
          .select("snapshot_em")
          .order("snapshot_em", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      // Agregado (soma + média) precisa varrer linhas — pagina em blocos de 1000
      let valor_total = 0;
      let dias_sum = 0;
      let dias_n = 0;
      const PAGE = 1000;
      const total = totalRes.count ?? 0;
      for (let from = 0; from < total; from += PAGE) {
        const to = Math.min(from + PAGE - 1, total - 1);
        const { data, error } = await supabase
          .from("k2cob_contratos_alvo" as any)
          .select("valor_em_aberto,dias_atraso")
          .range(from, to);
        if (error || !data) break;
        for (const r of data as any[]) {
          valor_total += Number(r.valor_em_aberto ?? 0);
          const d = Number(r.dias_atraso ?? 0);
          if (Number.isFinite(d) && d > 0) {
            dias_sum += d;
            dias_n += 1;
          }
        }
      }

      if (!mounted) return;
      const bloq = bloqRes.count ?? 0;
      const atr = atrRes.count ?? 0;
      setStats({
        total,
        bloqueio_auto: bloq,
        em_atraso: atr,
        valor_total,
        ticket_medio: total ? valor_total / total : 0,
        dias_atraso_medio: dias_n ? dias_sum / dias_n : 0,
        snapshot_em: (latestRes.data as any)?.snapshot_em ?? null,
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
