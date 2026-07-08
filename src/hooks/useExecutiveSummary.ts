import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface BulkPilotPlano {
  plano_nome: string;
  virgens_disparaveis: number;
  reciclagem_em_negociacao: number;
  is_virgem_ativo: boolean;
}

export interface ExecutiveSummary {
  ok: boolean;
  generated_at: string;
  bulk_pilot: {
    window_label: string;
    ceiling: number;
    planos: BulkPilotPlano[];
    total_virgens: number;
  };
  segunda_chamada: {
    window_label: string;
    ceiling: number;
    elegiveis_hoje: number;
  };
  reengajamento_jobs: Array<{ jobname: string; schedule: string }>;
  enrich_noturno: Array<{ jobname: string; schedule: string }>;
  projecao: { bulk: number; segunda: number; total: number };
}

export function useExecutiveSummary() {
  return useQuery<ExecutiveSummary>({
    queryKey: ["dispatch-ops-executive-summary"],
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("dispatch-ops-executive-summary");
      if (error) throw error;
      return data as ExecutiveSummary;
    },
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
}
