import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export type ProjecaoFonte =
  | "mudanca_endereco"
  | "inadimplencia"
  | "insatisfacao"
  | "outros";

export const FONTE_LABELS: Record<ProjecaoFonte, string> = {
  mudanca_endereco: "Mudança de endereço",
  inadimplencia: "Inadimplência",
  insatisfacao: "Insatisfação",
  outros: "Outros",
};

export const FONTES_ORDER: ProjecaoFonte[] = [
  "mudanca_endereco",
  "inadimplencia",
  "insatisfacao",
  "outros",
];

export interface ProjecaoRow {
  fonte: ProjecaoFonte;
  projetado_cancel: number;
  projetado_retido: number;
  real_cancel: number;
  real_retido: number;
  /** Indica se cada campo é editável (false quando é calculado automaticamente). */
  auto: { projetado_cancel: boolean; real_cancel: boolean; projetado_retido: boolean; real_retido: boolean };
}

export interface UseK2CobProjecoesResult {
  rows: ProjecaoRow[];
  loading: boolean;
  ano: number;
  mes: number;
  /** Limiar de dias de atraso usado para inadimplência (90 - dias restantes do mês). */
  inadimplenciaMinDias: number;
  totals: {
    projetado_cancel: number;
    real_cancel: number;
    projetado_retido: number;
    real_retido: number;
  };
  save: (
    fonte: ProjecaoFonte,
    patch: Partial<Pick<ProjecaoRow, "projetado_cancel" | "projetado_retido" | "real_cancel" | "real_retido">>
  ) => Promise<void>;
  reload: () => Promise<void>;
}

export function useK2CobProjecoes(monthOffset = 0): UseK2CobProjecoesResult {
  const base = new Date();
  base.setDate(1);
  base.setMonth(base.getMonth() + monthOffset);
  const ano = base.getFullYear();
  const mes = base.getMonth() + 1;

  const [rows, setRows] = useState<ProjecaoRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [inadimplenciaMinDias, setInadimplenciaMinDias] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);

    // Threshold de dias para inadimplência: clientes que até o fim do mês
    // completarão >= 90 dias de atraso.
    const fimMes = new Date(ano, mes, 0); // último dia do mês alvo
    const hoje = new Date();
    const diasRestantes = Math.max(
      0,
      Math.ceil((fimMes.getTime() - hoje.getTime()) / 86400000)
    );
    const minDias = Math.max(0, 90 - diasRestantes);
    setInadimplenciaMinDias(minDias);

    const isFutureMonth = monthOffset > 0;

    // Para mês futuro, precisamos excluir os contratos que já cruzam 90 dias
    // no mês CORRENTE (esses já estão contabilizados na projeção atual e vão
    // ter só 2 desfechos: retidos ou cancelados). Só contamos aqui os que
    // cruzarão 90 dias DURANTE o próximo mês.
    const hojeMesInicio = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
    const fimMesAtual = new Date(hojeMesInicio.getFullYear(), hojeMesInicio.getMonth() + 1, 0);
    const diasRestantesMesAtual = Math.max(
      0,
      Math.ceil((fimMesAtual.getTime() - hoje.getTime()) / 86400000)
    );
    const maxDiasExclusivo = Math.max(0, 90 - diasRestantesMesAtual);

    const liveInadQuery = isFutureMonth
      ? supabase
          .from("k2cob_contratos_alvo" as any)
          .select("ixc_contract_id", { count: "exact", head: true })
          .in("status_label", ["bloqueio_auto", "em_atraso"])
          .gte("dias_atraso", minDias)
          .lt("dias_atraso", maxDiasExclusivo)
      : Promise.resolve({ count: 0 });

    const [storedRes, autoRes, liveInadCountRes] = await Promise.all([
      supabase
        .from("k2cob_projecoes_mensais" as any)
        .select("fonte, projetado_cancel, projetado_retido, real_cancel, real_retido")
        .eq("ano", ano)
        .eq("mes", mes),
      isFutureMonth
        ? Promise.resolve({ data: [] as any[] })
        : supabase.rpc("k2cob_projecao_inadimplencia" as any, { p_ano: ano, p_mes: mes }),
      liveInadQuery,
    ]);

    const stored = new Map<string, any>();
    for (const r of ((storedRes.data as any[]) ?? [])) {
      stored.set(r.fonte, r);
    }
    const auto = ((autoRes.data as any[]) ?? [])[0] ?? { proj_cancel: 0, real_cancel: 0, real_retido: 0 };
    const autoProjCancel = isFutureMonth
      ? Number((liveInadCountRes as any)?.count ?? 0)
      : Number(auto.proj_cancel ?? 0);
    const autoRealCancel = isFutureMonth ? 0 : Number(auto.real_cancel ?? 0);
    const autoRealRetido = isFutureMonth ? 0 : Number(auto.real_retido ?? 0);


    const newRows: ProjecaoRow[] = FONTES_ORDER.map((fonte) => {
      const s = stored.get(fonte) ?? {};
      if (fonte === "inadimplencia") {
        return {
          fonte,
          projetado_cancel: autoProjCancel,
          projetado_retido: autoProjCancel,
          real_cancel: autoRealCancel,
          real_retido: autoRealRetido,
          auto: {
            projetado_cancel: true,
            real_cancel: true,
            projetado_retido: true,
            real_retido: true,
          },
        };
      }
      return {
        fonte,
        projetado_cancel: Number(s.projetado_cancel ?? 0),
        projetado_retido: Number(s.projetado_retido ?? 0),
        real_cancel: Number(s.real_cancel ?? 0),
        real_retido: Number(s.real_retido ?? 0),
        auto: {
          projetado_cancel: false,
          real_cancel: false,
          projetado_retido: false,
          real_retido: false,
        },
      };
    });

    setRows(newRows);
    setLoading(false);
  }, [ano, mes]);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 5 * 60_000);
    return () => clearInterval(t);
  }, [load]);

  const save: UseK2CobProjecoesResult["save"] = async (fonte, patch) => {
    if (fonte === "inadimplencia") return; // tudo auto
    const current = rows.find((r) => r.fonte === fonte);
    if (!current) return;
    const next = { ...current, ...patch };

    setRows((prev) => prev.map((r) => (r.fonte === fonte ? { ...r, ...patch } : r)));

    const existingRes = await supabase
      .from("k2cob_projecoes_mensais" as any)
      .select("id")
      .eq("ano", ano)
      .eq("mes", mes)
      .eq("fonte", fonte)
      .maybeSingle();
    const existing = existingRes.data as any;

    const payload = {
      ano,
      mes,
      fonte,
      projetado_cancel: next.projetado_cancel,
      projetado_retido: next.projetado_retido,
      real_cancel: next.real_cancel,
      real_retido: next.real_retido,
    };

    if (existing?.id) {
      await supabase
        .from("k2cob_projecoes_mensais" as any)
        .update(payload)
        .eq("id", existing.id);
    } else {
      await supabase.from("k2cob_projecoes_mensais" as any).insert(payload);
    }
  };

  const totals = rows.reduce(
    (acc, r) => ({
      projetado_cancel: acc.projetado_cancel + r.projetado_cancel,
      real_cancel: acc.real_cancel + r.real_cancel,
      projetado_retido: acc.projetado_retido + r.projetado_retido,
      real_retido: acc.real_retido + r.real_retido,
    }),
    { projetado_cancel: 0, real_cancel: 0, projetado_retido: 0, real_retido: 0 }
  );

  return { rows, loading, ano, mes, inadimplenciaMinDias, totals, save, reload: load };
}
