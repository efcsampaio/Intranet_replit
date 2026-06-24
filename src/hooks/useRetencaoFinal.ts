import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export type RetencaoMotivo = "inadimplencia" | "mudanca_endereco" | "insatisfacao" | "outros";
export type RetencaoStatus =
  | "pending_enrichment" | "ready" | "sent" | "responded"
  | "encaminhado" | "recuperado" | "perdido" | "cancelled" | "failed" | "blacklist";

export interface RetencaoFinalRow {
  id: string;
  client_name: string;
  phone: string | null;
  city: string | null;
  motivo_categoria: RetencaoMotivo;
  motivo_raw: string | null;
  status: RetencaoStatus;
  conversation_id: string | null;
  sent_at: string | null;
  responded_at: string | null;
  last_message_at: string | null;
  total_tentativas: number;
  outcome: string | null;
  outcome_note: string | null;
  campaign_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface RetencaoCampaign {
  id: string;
  nome: string;
  observacoes: string | null;
  aberta_em: string;
  encerrada_em: string | null;
  stats: Record<string, number> | null;
}

export interface RetencaoStats {
  total: number;
  pending: number;
  ready: number;
  sent: number;
  responded: number;
  encaminhado: number;
  recuperado: number;
  perdido: number;
  failed: number;
}

export function useRetencaoFinal(options?: {
  motivo?: RetencaoMotivo | "all";
  status?: RetencaoStatus | "all";
  search?: string;
  campaignId?: string | "active" | "all";
}) {
  const [rows, setRows] = useState<RetencaoFinalRow[]>([]);
  const [stats, setStats] = useState<RetencaoStats>({ total: 0, pending: 0, ready: 0, sent: 0, responded: 0, encaminhado: 0, recuperado: 0, perdido: 0, failed: 0 });
  const [activeCampaign, setActiveCampaign] = useState<RetencaoCampaign | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const campaignFilter = options?.campaignId ?? "active";

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Carrega campanha ativa
      const { data: active } = await supabase
        .from("retencao_final_campaigns")
        .select("*")
        .is("encerrada_em", null)
        .order("aberta_em", { ascending: false })
        .limit(1)
        .maybeSingle();
      setActiveCampaign((active as any) ?? null);

      let targetCampaignId: string | null = null;
      if (campaignFilter === "active") targetCampaignId = (active as any)?.id ?? null;
      else if (campaignFilter !== "all") targetCampaignId = campaignFilter;

      let q = supabase
        .from("retencao_final_alvo")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(1000);

      if (targetCampaignId) q = q.eq("campaign_id", targetCampaignId);
      if (options?.motivo && options.motivo !== "all") q = q.eq("motivo_categoria", options.motivo);
      if (options?.status && options.status !== "all") q = q.eq("status", options.status);
      if (options?.search?.trim()) q = q.ilike("client_name", `%${options.search.trim()}%`);

      const { data, error: err } = await q;
      if (err) throw err;
      setRows((data ?? []) as RetencaoFinalRow[]);

      let statsQ = supabase.from("retencao_final_alvo").select("status");
      if (targetCampaignId) statsQ = statsQ.eq("campaign_id", targetCampaignId);
      const { data: all } = await statsQ;
      const acc: RetencaoStats = { total: 0, pending: 0, ready: 0, sent: 0, responded: 0, encaminhado: 0, recuperado: 0, perdido: 0, failed: 0 };
      for (const r of (all ?? []) as { status: string }[]) {
        acc.total += 1;
        if (r.status === "pending_enrichment") acc.pending += 1;
        else if (r.status === "ready") acc.ready += 1;
        else if (r.status === "sent") acc.sent += 1;
        else if (r.status === "responded") acc.responded += 1;
        else if (r.status === "encaminhado") acc.encaminhado += 1;
        else if (r.status === "recuperado") acc.recuperado += 1;
        else if (r.status === "perdido") acc.perdido += 1;
        else if (r.status === "failed" || r.status === "blacklist") acc.failed += 1;
      }
      setStats(acc);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [options?.motivo, options?.status, options?.search, campaignFilter]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const channel = supabase
      .channel("retencao_final_alvo-changes")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "retencao_final_alvo" },
        () => { load(); },
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [load]);

  return { rows, stats, loading, error, activeCampaign, reload: load };
}

export async function listRetencaoCampaigns(): Promise<RetencaoCampaign[]> {
  const { data, error } = await supabase
    .from("retencao_final_campaigns")
    .select("*")
    .order("aberta_em", { ascending: false });
  if (error) throw error;
  return (data ?? []) as RetencaoCampaign[];
}

export async function closeRetencaoCampaign(params: { newName: string; newNotes?: string; closeNotes?: string }) {
  const { data, error } = await supabase.rpc("retencao_final_close_campaign", {
    _new_name: params.newName,
    _notes: params.newNotes ?? null,
    _close_notes: params.closeNotes ?? null,
  });
  if (error) throw error;
  return data;
}

export async function importRetencaoXlsxRows(
  rows: Array<{ nome: string; motivo: string; ixc_id?: string; cpf?: string; contatos?: string[]; telefone?: string }>,
  autoDispatch = true,
) {
  const { data, error } = await supabase.functions.invoke("retencao-final-import", {
    body: { rows, auto_dispatch: autoDispatch },
  });
  if (error) throw error;
  return data;
}

export async function dispatchRetencaoNow(limit = 20, template?: string, ids?: string[]) {
  const { data, error } = await supabase.functions.invoke("retencao-final-dispatch", {
    body: { limit, force: true, template, ids: ids && ids.length ? ids : undefined },
  });
  if (error) throw error;
  return data;
}
