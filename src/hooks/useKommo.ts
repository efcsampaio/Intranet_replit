// Hook para o painel Kommo — leads espelho + oportunidades da Elis.
import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface KommoOpportunityRow {
  id: string;
  lead_id: number;
  status_elis: string;
  intent_score: number;
  channel: string | null;
  pipeline_id: number | null;
  status_id: number | null;
  first_seen_at: string;
  last_action_at: string | null;
  next_action_at: string | null;
  last_customer_msg_at: string | null;
  attempts: number;
  notes: string | null;
  handoff_at: string | null;
  reason_lost: string | null;
  lead?: {
    id: number;
    name: string | null;
    price: number | null;
    tags: string[] | null;
    source: string | null;
    pipeline_id: number | null;
    status_id: number | null;
    updated_at_kommo: string | null;
  } | null;
  contact?: {
    id: number;
    name: string | null;
    phone: string | null;
    phone_e164: string | null;
    email: string | null;
  } | null;
}

export interface KommoKpis {
  total: number;
  novos_hoje: number;
  aquecendo: number;
  qualificado: number;
  pronto_para_venda: number;
  handoff: number;
  vendido: number;
  perdido: number;
}

export interface KommoSyncRun {
  id: string;
  job: string;
  status: string;
  fetched: number;
  inserted: number;
  updated: number;
  errors: number;
  started_at: string;
  finished_at: string | null;
  error_msg: string | null;
}

export interface KommoOppFilters {
  channel?: string | null;
  dateFrom?: string | null; // ISO
  dateTo?: string | null;   // ISO (inclusive end-of-day handled by caller)
}

export function useKommoOpportunities(filters?: KommoOppFilters | string | null) {
  // Backwards compat: aceita string (channel) ou objeto.
  const norm: KommoOppFilters =
    typeof filters === "string" || filters === null || filters === undefined
      ? { channel: (filters as string | null) ?? null }
      : filters;

  const [rows, setRows] = useState<KommoOpportunityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    let q = (supabase as any)
      .from("kommo_opportunities")
      .select(`
        id, lead_id, status_elis, intent_score, channel, pipeline_id, status_id,
        first_seen_at, last_action_at, next_action_at, last_customer_msg_at,
        attempts, notes, handoff_at, reason_lost,
        lead:kommo_leads!inner(id, name, price, tags, source, pipeline_id, status_id, updated_at_kommo)
      `)
      .order("first_seen_at", { ascending: false })
      .limit(2000);
    if (norm.channel) q = q.eq("channel", norm.channel);
    if (norm.dateFrom) q = q.gte("first_seen_at", norm.dateFrom);
    if (norm.dateTo) q = q.lte("first_seen_at", norm.dateTo);
    const { data, error } = await q;
    if (error) setError(error.message);
    else {
      const leadIds = (data ?? []).map((r: any) => r.lead_id);
      let contactsMap: Record<number, any> = {};
      if (leadIds.length > 0) {
        const { data: cts } = await (supabase as any)
          .from("kommo_contacts")
          .select("id, lead_id, name, phone, phone_e164, email")
          .in("lead_id", leadIds);
        (cts ?? []).forEach((c: any) => {
          if (!contactsMap[c.lead_id]) contactsMap[c.lead_id] = c;
        });
      }
      setRows(
        (data ?? []).map((r: any) => ({ ...r, contact: contactsMap[r.lead_id] ?? null })),
      );
    }
    setLoading(false);
  }, [norm.channel, norm.dateFrom, norm.dateTo]);

  useEffect(() => { load(); }, [load]);

  return { rows, loading, error, reload: load };
}

export function useKommoKpis() {
  const [kpis, setKpis] = useState<KommoKpis>({
    total: 0, novos_hoje: 0, aquecendo: 0, qualificado: 0,
    pronto_para_venda: 0, handoff: 0, vendido: 0, perdido: 0,
  });
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();

    // Contagens via head+count (não limitadas ao teto de 1000 linhas).
    const countBy = async (filter?: (q: any) => any) => {
      let q = (supabase as any)
        .from("kommo_opportunities")
        .select("id", { count: "exact", head: true });
      if (filter) q = filter(q);
      const { count } = await q;
      return count ?? 0;
    };

    const [total, novos_hoje, aquecendo, qualificado, pronto_para_venda, handoff, vendido, perdido] = await Promise.all([
      countBy(),
      countBy((q) => q.gte("first_seen_at", startOfDay)),
      countBy((q) => q.eq("status_elis", "aquecendo")),
      countBy((q) => q.eq("status_elis", "qualificado")),
      countBy((q) => q.eq("status_elis", "pronto_para_venda")),
      countBy((q) => q.eq("status_elis", "handoff")),
      countBy((q) => q.eq("status_elis", "vendido")),
      countBy((q) => q.eq("status_elis", "perdido")),
    ]);

    setKpis({ total, novos_hoje, aquecendo, qualificado, pronto_para_venda, handoff, vendido, perdido });
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  return { kpis, loading, reload: load };
}

export function useKommoLastSync() {
  const [run, setRun] = useState<KommoSyncRun | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const { data } = await (supabase as any)
      .from("kommo_sync_runs")
      .select("*")
      .eq("job", "poll-leads")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    setRun(data);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  return { run, loading, reload: load };
}

export async function runKommoPollNow(full = false) {
  const { data, error } = await supabase.functions.invoke("kommo-poll-leads", {
    body: { full },
  });
  if (error) throw error;
  return data;
}

export async function updateOpportunityStatus(id: string, status_elis: string, extras?: Record<string, unknown>) {
  const patch = { status_elis, last_action_at: new Date().toISOString(), ...extras };
  const { error } = await (supabase as any).from("kommo_opportunities").update(patch).eq("id", id);
  if (error) throw error;
}
