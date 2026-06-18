import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface FunnelStats {
  acionados: number;
  interagiram: number;
  solucionados: number;
  evoluiram: number;
}

export interface BucketStats {
  count: number;
  valor: number;
  funnel?: FunnelStats;
}

export interface K2CobAlvoStats {
  total: number;
  bloqueio_auto: number;
  em_atraso: number;
  valor_total: number;
  valor_bloqueio: number;
  valor_atraso: number;
  ticket_medio: number;
  dias_atraso_medio: number;
  snapshot_em: string | null;
  // Buckets bloqueio automático
  bloq_ate_10: BucketStats;
  bloq_11_20: BucketStats;
  bloq_21_30: BucketStats;
  bloq_31_60: BucketStats;
  bloq_31_60_novo: BucketStats;
  bloq_31_60_fiel: BucketStats;
  bloq_mais_60: BucketStats;
  bloq_mais_60_novo: BucketStats;
  bloq_mais_60_fiel: BucketStats;
  // Buckets em atraso
  atr_ate_7: BucketStats;
  atr_7_10: BucketStats;
  // Em atraso > 10 dias sem que o IXC tenha bloqueado (anomalia)
  atr_longo_sem_bloq: BucketStats;
  // Contratos sem título em aberto no fn_areceber (dias_atraso null)
  atr_sem_titulo: BucketStats;
  bloq_sem_titulo: BucketStats;
}


const empty = (): BucketStats => ({ count: 0, valor: 0 });

export function useK2CobAlvoStats() {
  const [stats, setStats] = useState<K2CobAlvoStats | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
      const [totalRes, latestRes] = await Promise.all([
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

      let bloqueio_auto = 0;
      let em_atraso = 0;
      let valor_total = 0;
      let valor_bloqueio = 0;
      let valor_atraso = 0;
      let dias_sum = 0;
      let dias_n = 0;

      const bloq_ate_10 = empty();
      const bloq_11_20 = empty();
      const bloq_21_30 = empty();
      const bloq_31_60 = empty();
      const bloq_31_60_novo = empty();
      const bloq_31_60_fiel = empty();
      const bloq_mais_60 = empty();
      const bloq_mais_60_novo = empty();
      const bloq_mais_60_fiel = empty();
      const atr_ate_7 = empty();
      const atr_7_10 = empty();
      const atr_longo_sem_bloq = empty();
      const atr_sem_titulo = empty();
      const bloq_sem_titulo = empty();


      const PAGE = 1000;
      const total = totalRes.count ?? 0;
      const cutoff12m = new Date();
      cutoff12m.setMonth(cutoff12m.getMonth() - 12);
      for (let from = 0; from < total; from += PAGE) {
        const to = Math.min(from + PAGE - 1, total - 1);
        const { data, error } = await supabase
          .from("k2cob_contratos_alvo" as any)
          .select("status_label,valor_em_aberto,dias_atraso,data_ativacao")
          .range(from, to);
        if (error || !data) break;
        for (const r of data as any[]) {
          const v = Number(r.valor_em_aberto ?? 0);
          const dRaw = r.dias_atraso;
          // Ignora linhas sem dias_atraso definido — a query do modal usa
          // .lte/.gte em dias_atraso, que no Postgres exclui NULLs.
          // Manter NULLs no bucket "Até 10 dias" criava divergência entre o
          // total do card e a lista exibida ao clicar.
          const hasD = dRaw !== null && dRaw !== undefined && Number.isFinite(Number(dRaw));
          const d = hasD ? Number(dRaw) : NaN;
          valor_total += v;
          if (hasD && d > 0) {
            dias_sum += d;
            dias_n += 1;
          }
          if (r.status_label === "bloqueio_auto") {
            bloqueio_auto += 1;
            valor_bloqueio += v;
            if (!hasD) { bloq_sem_titulo.count += 1; bloq_sem_titulo.valor += v; continue; }
            let b: BucketStats;
            // Thresholds incluem o ciclo de 30d "usa e paga" (dias_atraso já soma +30 no sync).
            if (d > 90) b = bloq_mais_60;
            else if (d >= 61) b = bloq_31_60;
            else if (d >= 51) b = bloq_21_30;
            else if (d >= 41) b = bloq_11_20;
            else b = bloq_ate_10;
            b.count += 1;
            b.valor += v;
            if (d >= 61) {
              const ativ = r.data_ativacao ? new Date(r.data_ativacao) : null;
              const isFiel = ativ && !Number.isNaN(ativ.getTime()) && ativ < cutoff12m;
              if (d <= 90) {
                const sub = isFiel ? bloq_31_60_fiel : bloq_31_60_novo;
                sub.count += 1;
                sub.valor += v;
              } else {
                const sub = isFiel ? bloq_mais_60_fiel : bloq_mais_60_novo;
                sub.count += 1;
                sub.valor += v;
              }
            }
          } else if (r.status_label === "em_atraso") {
            em_atraso += 1;
            valor_atraso += v;
            if (!hasD) { atr_sem_titulo.count += 1; atr_sem_titulo.valor += v; continue; }
            let b: BucketStats | null;
            if (d > 10) b = atr_longo_sem_bloq;
            else if (d >= 7) b = atr_7_10;
            else if (d >= 0) b = atr_ate_7;
            else b = null;
            if (b) {
              b.count += 1;
              b.valor += v;
            }
          }
        }
      }

      // Funil 30d por bucket
      const { data: funnelRows } = await supabase.rpc("k2cob_funnel_30d" as any);
      const funnelMap: Record<string, FunnelStats> = {};
      for (const row of (funnelRows as any[]) ?? []) {
        funnelMap[row.bucket_key] = {
          acionados: Number(row.acionados ?? 0),
          interagiram: Number(row.interagiram ?? 0),
          solucionados: Number(row.solucionados ?? 0),
          evoluiram: Number(row.evoluiram ?? 0),
        };
      }
      const attach = (key: string, b: BucketStats) => {
        b.funnel = funnelMap[key] ?? { acionados: 0, interagiram: 0, solucionados: 0, evoluiram: 0 };
        return b;
      };

      setStats({
        total,
        bloqueio_auto,
        em_atraso,
        valor_total,
        valor_bloqueio,
        valor_atraso,
        ticket_medio: total ? valor_total / total : 0,
        dias_atraso_medio: dias_n ? dias_sum / dias_n : 0,
        snapshot_em: (latestRes.data as any)?.snapshot_em ?? null,
        bloq_ate_10: attach("bloq_ate_10", bloq_ate_10),
        bloq_11_20: attach("bloq_11_20", bloq_11_20),
        bloq_21_30: attach("bloq_21_30", bloq_21_30),
        bloq_31_60: attach("bloq_31_60", bloq_31_60),
        bloq_31_60_novo: attach("bloq_31_60_novo", bloq_31_60_novo),
        bloq_31_60_fiel: attach("bloq_31_60_fiel", bloq_31_60_fiel),
        bloq_mais_60: attach("bloq_mais_60", bloq_mais_60),
        bloq_mais_60_novo: attach("bloq_mais_60_novo", bloq_mais_60_novo),
        bloq_mais_60_fiel: attach("bloq_mais_60_fiel", bloq_mais_60_fiel),
        atr_ate_7: attach("atr_ate_7", atr_ate_7),
        atr_7_10: attach("atr_7_10", atr_7_10),
        atr_longo_sem_bloq: attach("atr_longo_sem_bloq", atr_longo_sem_bloq),
        atr_sem_titulo: atr_sem_titulo,
        bloq_sem_titulo: bloq_sem_titulo,

      });
      setLoading(false);
  }, []);

  useEffect(() => {
    let mounted = true;
    let lastLoadAt = 0;
    let pending: ReturnType<typeof setTimeout> | null = null;
    const safeLoad = async () => {
      if (!mounted) return;
      lastLoadAt = Date.now();
      await load();
    };
    // Realtime amplifica MUITO: k2cob_contratos_alvo recebe milhares de updates
    // por minuto durante o sync. Sem throttle, cada agente online repagina a
    // tabela inteira e satura o Postgres — derrubando o envio de mensagens.
    const throttledLoad = () => {
      const since = Date.now() - lastLoadAt;
      const wait = Math.max(0, 120_000 - since);
      if (pending) return;
      pending = setTimeout(() => {
        pending = null;
        void safeLoad();
      }, wait);
    };
    void safeLoad();
    const t = setInterval(safeLoad, 5 * 60_000);
    const channel = supabase
      .channel("k2cob_alvo_stats")
      .on("postgres_changes", { event: "*", schema: "public", table: "k2cob_contratos_alvo" }, throttledLoad)
      .on("postgres_changes", { event: "*", schema: "public", table: "k2cob_outreach" }, throttledLoad)
      .subscribe();
    return () => {
      mounted = false;
      clearInterval(t);
      if (pending) clearTimeout(pending);
      supabase.removeChannel(channel);
    };
  }, [load]);

  const triggerSync = async () => {
    setLoading(true);
    const sync = supabase.functions.invoke("k2cob-sync-contratos-alvo");
    void sync.then(({ error }) => {
      if (!error) void load();
    }).catch(() => void load());
    setTimeout(() => void load(), 8_000);
    setTimeout(() => void load(), 35_000);
    return true;
  };

  return { stats, loading, triggerSync };
}
