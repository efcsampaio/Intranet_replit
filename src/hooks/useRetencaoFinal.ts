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
  created_at: string;
  updated_at: string;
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

export function useRetencaoFinal(options?: { motivo?: RetencaoMotivo | "all"; status?: RetencaoStatus | "all"; search?: string }) {
  const [rows, setRows] = useState<RetencaoFinalRow[]>([]);
  const [stats, setStats] = useState<RetencaoStats>({ total: 0, pending: 0, ready: 0, sent: 0, responded: 0, encaminhado: 0, recuperado: 0, perdido: 0, failed: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let q = supabase
        .from("retencao_final_alvo")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(1000);

      if (options?.motivo && options.motivo !== "all") q = q.eq("motivo_categoria", options.motivo);
      if (options?.status && options.status !== "all") q = q.eq("status", options.status);
      if (options?.search?.trim()) q = q.ilike("client_name", `%${options.search.trim()}%`);

      const { data, error: err } = await q;
      if (err) throw err;
      const list = (data ?? []) as RetencaoFinalRow[];
      setRows(list);

      const { data: all } = await supabase.from("retencao_final_alvo").select("status");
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
  }, [options?.motivo, options?.status, options?.search]);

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

  return { rows, stats, loading, error, reload: load };
}

export async function importRetencaoXlsxRows(rows: Array<{ nome: string; motivo: string; telefone?: string }>, autoDispatch = true) {
  const { data, error } = await supabase.functions.invoke("retencao-final-import", {
    body: { rows, auto_dispatch: autoDispatch },
  });
  if (error) throw error;
  return data;
}

export async function dispatchRetencaoNow(limit = 20) {
  const { data, error } = await supabase.functions.invoke("retencao-final-dispatch", {
    body: { limit, force: true },
  });
  if (error) throw error;
  return data;
}
