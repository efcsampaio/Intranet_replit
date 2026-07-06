// Hook que agrega KPIs dos providers para o dashboard superior.
import { useEffect, useState } from "react";
import { useRadarProviders } from "@/modules/atlas";
import type { RadarKpis } from "@/modules/atlas/providers/types";

export function useRadarKpis() {
  const { lead, campaign } = useRadarProviders();
  const [kpis, setKpis] = useState<RadarKpis | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      try {
        const [leadCount, camps] = await Promise.all([lead.count(), campaign.countByStatus()]);
        if (!alive) return;
        // v1: conversão e adquiridos derivados dos mocks de campanha.
        const total_alvo = 2780; // baseline mock
        const convertidos = 469;
        setKpis({
          leads_encontrados: leadCount.total,
          leads_qualificados: leadCount.qualificados,
          campanhas_ativas: camps.ativa,
          conversao_pct: total_alvo > 0 ? (convertidos / total_alvo) * 100 : 0,
          clientes_adquiridos: convertidos,
        });
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [lead, campaign]);

  return { kpis, loading };
}
