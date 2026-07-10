import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface IxcEnriquecerRow {
  id: string;
  phone: string;
  ixc_client_id: string | null;
  ixc_contract_id: string | null;
  client_name: string | null;
  status_cliente: string | null;
  source_queue: string | null;
  first_error_at: string;
  last_error_at: string;
  error_count: number;
  last_error_reason: string | null;
  enriched_at: string | null;
  enriched_by: string | null;
  enriched_note: string | null;
}

export interface AbortedRow {
  id: string;
  phone: string;
  client_name: string | null;
  queue_key: string | null;
  function_name: string | null;
  aborted_at: string;
}

export function useIxcEnriquecerList(filter: "pending" | "resolved" | "all" = "pending") {
  return useQuery<IxcEnriquecerRow[]>({
    queryKey: ["ixc-enriquecer", filter],
    queryFn: async () => {
      const PAGE = 1000;
      const CAP = 20000;
      const all: IxcEnriquecerRow[] = [];
      for (let offset = 0; offset < CAP; offset += PAGE) {
        let q = (supabase as any)
          .from("ixc_enriquecer")
          .select("*")
          .order("last_error_at", { ascending: false })
          .range(offset, offset + PAGE - 1);
        if (filter === "pending") q = q.is("enriched_at", null);
        else if (filter === "resolved") q = q.not("enriched_at", "is", null);
        const { data, error } = await q;
        if (error) throw error;
        const batch = (data ?? []) as IxcEnriquecerRow[];
        all.push(...batch);
        if (batch.length < PAGE) break;
      }
      return all;
    },
    staleTime: 30_000,
  });
}

export function useAbortedToday() {
  return useQuery<AbortedRow[]>({
    queryKey: ["ixc-enriquecer-aborted-today"],
    queryFn: async () => {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const { data, error } = await (supabase as any)
        .from("campaign_aborted_dispatches")
        .select("id, phone, client_name, queue_key, function_name, aborted_at")
        .gte("aborted_at", start.toISOString())
        .order("aborted_at", { ascending: false })
        .limit(2000);
      if (error) throw error;
      return (data ?? []) as AbortedRow[];
    },
    staleTime: 30_000,
  });
}

export function useAutoAbortedToday() {
  return useQuery<number>({
    queryKey: ["ixc-enriquecer-auto-aborted-today"],
    queryFn: async () => {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const { count, error } = await (supabase as any)
        .from("ixc_enriquecer")
        .select("id", { count: "exact", head: true })
        .gte("auto_aborted_at", start.toISOString());
      if (error) throw error;
      return count ?? 0;
    },
    staleTime: 30_000,
  });
}

export function useMarkEnriquecido() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (params: { ids: string[]; note?: string }) => {
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await (supabase as any)
        .from("ixc_enriquecer")
        .update({
          enriched_at: new Date().toISOString(),
          enriched_by: user?.id ?? null,
          enriched_note: params.note ?? null,
        })
        .in("id", params.ids);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ixc-enriquecer"] });
    },
  });
}

export function useReopenEnriquecer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await (supabase as any)
        .from("ixc_enriquecer")
        .update({ enriched_at: null, enriched_by: null, enriched_note: null })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ixc-enriquecer"] }),
  });
}

export function useRunIngestNow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("ixc-enriquecer-ingest", { body: { days: 7 } });
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ixc-enriquecer"] }),
  });
}
