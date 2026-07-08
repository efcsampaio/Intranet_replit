import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type CampaignRun = {
  started_at: string;
  finished_at: string | null;
  sent: number;
  failed: number;
  blocked: number;
  no_phone: number;
  pool_size: number | null;
  limit_configurado: number | null;
  status: "running" | "ok" | "partial" | "failed" | "empty" | null;
  error_message: string | null;
};

export type CampaignRow = {
  key: string;
  label: string;
  grupo: "renovacao" | "lembrete" | "k2cob" | "winback" | "agenda" | "atlas" | "outros";
  persona: string | null;
  edge_function: string;
  cron_job_name: string | null;
  cron_schedule: string | null;
  cron_active: boolean | null;
  cadencia_humana: string | null;
  teto_teorico_dia: number | null;
  outreach_table: string | null;
  sent_today: number;
  last_runs: CampaignRun[];
  ativo: boolean;
};

export type Overview = {
  generated_at: string;
  campaigns: CampaignRow[];
};

export function useDispatchOps() {
  return useQuery<Overview>({
    queryKey: ["dispatch-ops-overview"],
    queryFn: async () => {
      // rpc não tipado ainda — cast pra any
      const { data, error } = await (supabase as any).rpc("admin_dispatch_ops_overview");
      if (error) throw error;
      return data as Overview;
    },
    refetchInterval: 30_000,
    staleTime: 20_000,
  });
}

export type SpamOverlap = { phone: string; campanhas: string[]; total: number };

export function useSpamOverlap() {
  return useQuery<SpamOverlap[]>({
    queryKey: ["dispatch-ops-spam"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("admin_spam_overlap_today");
      if (error) throw error;
      return (data ?? []) as SpamOverlap[];
    },
    refetchInterval: 60_000,
    staleTime: 45_000,
  });
}
