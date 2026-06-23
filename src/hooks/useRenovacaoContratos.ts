import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type RenovacaoBucket =
  | "vencido"
  | "vence_30d"
  | "vence_60d"
  | "vence_90d"
  | "acima_90d"
  | "sem_vencimento";

export type RenovacaoStatusNegociacao =
  | "pendente"
  | "em_negociacao"
  | "renovado"
  | "recusou_renovar"
  | "perdido";

export interface RenovacaoRow {
  id: string;
  ixc_contrato_id: string;
  ixc_cliente_id: string | null;
  cliente_nome: string | null;
  cliente_telefone: string | null;
  cliente_cidade: string | null;
  cliente_bairro: string | null;
  cliente_endereco: string | null;
  cliente_cpf_cnpj: string | null;
  plano_nome: string | null;
  valor_mensal: number | null;
  data_assinatura: string | null;
  data_ativacao: string | null;
  data_expiracao: string | null;
  data_renovacao_ixc: string | null;
  data_renovacao_efetiva: string | null;
  dias_para_vencer: number | null;
  bucket_vencimento: RenovacaoBucket | null;
  fidelidade_meses: number | null;
  renovacao_automatica: boolean | null;
  status_contrato: string | null;
  status_internet: string | null;
  status_negociacao: RenovacaoStatusNegociacao;
  ultimo_contato_at: string | null;
  responsavel_user_id: string | null;
  observacoes: string | null;
  ixc_ultima_atualizacao: string | null;
  synced_at: string | null;
}

export interface RenovacaoFilters {
  bucket?: RenovacaoBucket | "todos";
  status?: RenovacaoStatusNegociacao | "todos";
  search?: string;
  cidade?: string;
  plano?: string;
  page: number;
  pageSize: number;
  sort?: "vence_asc" | "vence_desc" | "recente";
}

export interface RenovacaoKpis {
  vencido: number;
  vence_30d: number;
  vence_60d: number;
  vence_90d: number;
  acima_90d: number;
  sem_vencimento: number;
  total: number;
}

export function useRenovacaoKpis() {
  return useQuery({
    queryKey: ["renovacao_kpis"],
    queryFn: async (): Promise<RenovacaoKpis> => {
      const buckets: RenovacaoBucket[] = [
        "vencido", "vence_30d", "vence_60d", "vence_90d", "acima_90d", "sem_vencimento",
      ];
      const results = await Promise.all(
        buckets.map(async (b) => {
          const { count } = await supabase
            .from("contratos_renovacao")
            .select("id", { count: "exact", head: true })
            .eq("bucket_vencimento", b);
          return [b, count ?? 0] as const;
        }),
      );
      const map = Object.fromEntries(results) as Record<RenovacaoBucket, number>;
      const total = Object.values(map).reduce((a, b) => a + b, 0);
      return { ...map, total };
    },
    staleTime: 60_000,
  });
}

export interface RenovacaoOutreachKpis {
  total: number;
  sucesso: number;
  falha: number;
  reagendados_60d: number;
  renovados: number;
  cliques_presente: number;
  cliques_atendente: number;
  cliques_agora_nao: number;
}

export function useRenovacaoOutreachKpis() {
  return useQuery({
    queryKey: ["renovacao_outreach_kpis"],
    queryFn: async (): Promise<RenovacaoOutreachKpis> => {
      const [{ count: total }, { count: sucesso }, { count: falha },
        { count: cliquesPresente }, { count: cliquesAtendente }, { count: cliquesAgoraNao },
        { count: reagendados }, outreachListRes, renewedListRes] = await Promise.all([
        supabase.from("renovacao_outreach").select("id", { count: "exact", head: true }),
        supabase.from("renovacao_outreach").select("id", { count: "exact", head: true }).in("status", ["sent", "delivered", "read", "replied"]),
        supabase.from("renovacao_outreach").select("id", { count: "exact", head: true }).eq("status", "failed"),
        supabase.from("renovacao_outreach").select("id", { count: "exact", head: true }).eq("button_clicked", "presente"),
        supabase.from("renovacao_outreach").select("id", { count: "exact", head: true }).eq("button_clicked", "atendente"),
        supabase.from("renovacao_outreach").select("id", { count: "exact", head: true }).eq("button_clicked", "agora_nao"),
        supabase.from("contratos_renovacao").select("id", { count: "exact", head: true }).not("proxima_tentativa_at", "is", null),
        // Disparos com renovacao vinculada (id + sent_at) para cruzar com data_renovacao_efetiva
        supabase.from("renovacao_outreach")
          .select("renovacao_id, sent_at")
          .not("renovacao_id", "is", null)
          .order("sent_at", { ascending: true })
          .limit(20000),
        // Contratos com renovação efetiva registrada
        supabase.from("contratos_renovacao")
          .select("id, data_renovacao_efetiva, status_negociacao")
          .not("data_renovacao_efetiva", "is", null)
          .limit(20000),
      ]);

      // Cruza outreach × contratos renovados: cliente é "renovado" se o contrato
      // dele recebeu pelo menos 1 disparo cujo sent_at é anterior (ou igual) à
      // data_renovacao_efetiva — ou seja, a renovação aconteceu depois que
      // falamos com ele.
      const firstSentByContract = new Map<string, string>();
      for (const row of (outreachListRes.data ?? []) as Array<{ renovacao_id: string; sent_at: string }>) {
        if (!row.renovacao_id) continue;
        const prev = firstSentByContract.get(row.renovacao_id);
        if (!prev || row.sent_at < prev) firstSentByContract.set(row.renovacao_id, row.sent_at);
      }
      let renovados = 0;
      for (const c of (renewedListRes.data ?? []) as Array<{ id: string; data_renovacao_efetiva: string | null; status_negociacao: string | null }>) {
        const first = firstSentByContract.get(c.id);
        if (!first || !c.data_renovacao_efetiva) continue;
        // data_renovacao_efetiva (YYYY-MM-DD) >= sent_at::date
        const sentDate = first.slice(0, 10);
        if (c.data_renovacao_efetiva >= sentDate) renovados += 1;
      }

      return {
        total: total ?? 0,
        sucesso: sucesso ?? 0,
        falha: falha ?? 0,
        reagendados_60d: reagendados ?? 0,
        renovados,
        cliques_presente: cliquesPresente ?? 0,
        cliques_atendente: cliquesAtendente ?? 0,
        cliques_agora_nao: cliquesAgoraNao ?? 0,
      };
    },
    staleTime: 30_000,
  });
}


export interface RenovacaoFailedOutreach {
  id: string;
  renovacao_id: string | null;
  ixc_contrato_id: string | null;
  phone: string | null;
  failure_category: string | null;
  failure_reason: string | null;
  sent_at: string;
  cliente_nome: string | null;
}

export function useRenovacaoFailedOutreach(enabled: boolean) {
  return useQuery({
    queryKey: ["renovacao_failed_outreach"],
    enabled,
    queryFn: async (): Promise<RenovacaoFailedOutreach[]> => {
      const { data, error } = await supabase
        .from("renovacao_outreach")
        .select("id, renovacao_id, ixc_contrato_id, phone, failure_category, failure_reason, sent_at, contratos_renovacao(cliente_nome)")
        .eq("status", "failed")
        .order("sent_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []).map((r: any) => ({
        id: r.id,
        renovacao_id: r.renovacao_id,
        ixc_contrato_id: r.ixc_contrato_id,
        phone: r.phone,
        failure_category: r.failure_category,
        failure_reason: r.failure_reason,
        sent_at: r.sent_at,
        cliente_nome: r.contratos_renovacao?.cliente_nome ?? null,
      }));
    },
    staleTime: 30_000,
  });
}

export interface RenovacaoListResult {
  rows: RenovacaoRow[];
  total: number;
}

export function useRenovacaoList(filters: RenovacaoFilters) {
  return useQuery({
    queryKey: ["renovacao_list", filters],
    queryFn: async (): Promise<RenovacaoListResult> => {
      let q = supabase
        .from("contratos_renovacao")
        .select("*", { count: "exact" });

      if (filters.bucket && filters.bucket !== "todos") {
        q = q.eq("bucket_vencimento", filters.bucket);
      }
      if (filters.status && filters.status !== "todos") {
        q = q.eq("status_negociacao", filters.status);
      }
      if (filters.cidade) q = q.ilike("cliente_cidade", `%${filters.cidade}%`);
      if (filters.plano) q = q.ilike("plano_nome", `%${filters.plano}%`);
      if (filters.search) {
        const s = filters.search.trim();
        // busca por nome OU telefone OU id contrato
        q = q.or(
          `cliente_nome.ilike.%${s}%,cliente_telefone.ilike.%${s}%,ixc_contrato_id.ilike.%${s}%`,
        );
      }

      switch (filters.sort ?? "vence_asc") {
        case "vence_desc":
          q = q.order("data_renovacao_efetiva", { ascending: false, nullsFirst: false });
          break;
        case "recente":
          q = q.order("ultimo_contato_at", { ascending: false, nullsFirst: false });
          break;
        default:
          q = q.order("data_renovacao_efetiva", { ascending: true, nullsFirst: false });
      }

      const from = filters.page * filters.pageSize;
      const to = from + filters.pageSize - 1;
      q = q.range(from, to);

      const { data, count, error } = await q;
      if (error) throw error;
      return { rows: (data ?? []) as RenovacaoRow[], total: count ?? 0 };
    },
    staleTime: 30_000,
  });
}

export function useUpdateRenovacao() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      id: string;
      status_negociacao?: RenovacaoStatusNegociacao;
      observacoes?: string | null;
    }) => {
      const { id, ...fields } = input;
      const { error } = await supabase
        .from("contratos_renovacao")
        .update(fields)
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["renovacao_list"] });
      qc.invalidateQueries({ queryKey: ["renovacao_kpis"] });
    },
  });
}

export async function triggerRenovacaoSync(mode: "full" | "delta" | "manual" = "manual") {
  const { data, error } = await supabase.functions.invoke("renovacao-sync-contratos", {
    body: { mode, rp: 50, max_paginas: 1, auto_chain: true },
  });
  if (error) throw error;
  return data;
}

export async function sendRenovacaoWhatsApp(input: { renovacao_id: string; text: string }) {
  const { data, error } = await supabase.functions.invoke("renovacao-send-whatsapp", {
    body: input,
  });
  if (error) throw error;
  return data;
}

export async function enrichRenovacaoPhone(renovacao_id: string) {
  const { data, error } = await supabase.functions.invoke("renovacao-enrich-phone", {
    body: { renovacao_id },
  });
  if (error) throw error;
  return data as { ok: boolean; phone: string | null; cpf_cnpj: string | null; found_in_ixc: boolean };
}

export async function triggerRenovacaoBulkPilot(input: {
  plano_nome?: string;
  limit?: number;
  dry_run?: boolean;
  throttle_ms?: number;
}) {
  const { data, error } = await supabase.functions.invoke("renovacao-bulk-pilot", {
    body: input,
  });
  if (error) throw error;
  return data as {
    ok: boolean; run_id?: string; attempted: number; pool_size: number;
    ja_enviados_hoje: number; eta_seconds?: number; message?: string;
    dry_run?: boolean; escolhidos?: number; preview?: any[];
  };
}
