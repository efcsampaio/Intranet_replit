import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Loader2, MessageSquare, Phone, User } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export type QueueBucket =
  | "fila"
  | "em_atendimento"
  | "aguardando_pagamento"
  | "encerradas_periodo"
  | "outcome_vencemos"
  | "outcome_perdemos"
  | "outcome_parou"
  | "ia_renovados";

const TITLES: Record<QueueBucket, string> = {
  fila: "Fila — Aguardando atendimento",
  em_atendimento: "Em atendimento",
  aguardando_pagamento: "Aguardando pagamento",
  encerradas_periodo: "Encerradas no período (mês)",
  outcome_vencemos: "Vencemos (mês)",
  outcome_perdemos: "Perdemos (mês)",
  outcome_parou: "Parou de interagir (mês)",
  ia_renovados: "Renovados pela IA (mês)",
};

interface Queue {
  key: string;
  name: string;
  conversations_table: string;
}

interface ConvRow {
  id: string;
  client_name: string | null;
  phone: string;
  status: string | null;
  assigned_to: string | null;
  assigned_name?: string | null;
  last_message_at: string | null;
  outcome?: string | null;
  renewal_date?: string | null;
}

const RENOVADOS_MODAL_DATA_VERSION = "renovados-ixc-source-v3";

function startOfMonthSP() {
  const d = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  d.setDate(1);
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

function todayDateSP() {
  return new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }))
    .toISOString()
    .slice(0, 10);
}

function dateOnly(value: string | null | undefined): string | null {
  return typeof value === "string" && value.length >= 10 ? value.slice(0, 10) : null;
}

function normalizePhone(p: string | null | undefined): string {
  return (p || "").replace(/\D/g, "");
}

function normalizeSearchText(value: string | null | undefined): string {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

// Chave canônica = últimos 11 dígitos (DDD + número), evitando divergência por prefixo 55.
function phoneKey(p: string | null | undefined): string {
  const d = normalizePhone(p);
  return d.length >= 11 ? d.slice(-11) : d.length >= 10 ? d.slice(-10) : d;
}

// Para um telefone, gera variantes possíveis para buscar com `.in()` (sem 55, com 55, e o original).
function phoneVariants(p: string): string[] {
  const d = normalizePhone(p);
  const set = new Set<string>([d]);
  if (d.startsWith("55") && d.length >= 12) set.add(d.slice(2));
  else if (d.length >= 10 && d.length <= 11) set.add("55" + d);
  return Array.from(set);
}

function startOfTodaySPISO() {
  const d = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

function chunkArray<T>(values: T[], size = 250) {
  const chunks: T[][] = [];
  for (let i = 0; i < values.length; i += size) chunks.push(values.slice(i, i + size));
  return chunks;
}

async function loadLembreteD1ActiveRows(): Promise<ConvRow[]> {
  const { data: alvos } = await (supabase as any)
    .from("lembrete_vencimento_alvo")
    .select("id,client_name,phone,conversation_id,dispatched_at,encerrado_bot")
    .eq("data_disparo", todayDateSP())
    .eq("dispatch_status", "sent")
    .not("conversation_id", "is", null)
    .order("dispatched_at", { ascending: false, nullsFirst: false })
    .limit(5000);

  const targetByConv = new Map<string, any>();
  ((alvos as any[]) ?? []).forEach((alvo) => {
    if (alvo.conversation_id && !targetByConv.has(alvo.conversation_id)) targetByConv.set(alvo.conversation_id, alvo);
  });

  const ids = Array.from(targetByConv.keys());
  if (!ids.length) return [];

  const inboundConvIds = new Set<string>();
  const todayStart = startOfTodaySPISO();
  for (const chunk of chunkArray(ids)) {
    const { data: inbound } = await (supabase as any)
      .from("whatsapp_messages")
      .select("conversation_id,created_at")
      .in("conversation_id", chunk)
      .eq("role", "user")
      .gte("created_at", todayStart)
      .order("created_at", { ascending: true })
      .limit(10000);
    ((inbound as any[]) ?? []).forEach((msg) => {
      const alvo = targetByConv.get(msg.conversation_id);
      if (!alvo) return;
      const dispatchedAt = alvo.dispatched_at ? new Date(alvo.dispatched_at).getTime() - 5 * 60 * 1000 : 0;
      if (new Date(msg.created_at).getTime() >= dispatchedAt) inboundConvIds.add(msg.conversation_id);
    });
  }

  const inboundIds = Array.from(inboundConvIds);
  if (!inboundIds.length) return [];

  const convById = new Map<string, any>();
  for (const chunk of chunkArray(inboundIds)) {
    const { data: convs } = await (supabase as any)
      .from("whatsapp_conversations")
      .select("id,phone,status,assigned_to,last_message_at,human_handoff")
      .in("id", chunk);
    ((convs as any[]) ?? []).forEach((conv) => convById.set(conv.id, conv));
  }

  return inboundIds
    .map((id) => {
      const alvo = targetByConv.get(id);
      const conv = convById.get(id) ?? {};
      return {
        id,
        client_name: alvo?.client_name ?? null,
        phone: conv.phone ?? alvo?.phone ?? "—",
        status: conv.human_handoff ? "handoff" : conv.status ?? "open",
        assigned_to: conv.assigned_to ?? null,
        last_message_at: conv.last_message_at ?? alvo?.dispatched_at ?? null,
      };
    })
    .filter((row) => {
      const alvo = targetByConv.get(row.id);
      const status = (row.status || "").toLowerCase();
      return !alvo?.encerrado_bot && !["closed", "encerrada", "encerrado", "finalizado", "finalizada"].includes(status);
    })
    .sort((a, b) => new Date(b.last_message_at || 0).getTime() - new Date(a.last_message_at || 0).getTime());
}

export default function QueueBucketModal({
  open,
  onOpenChange,
  bucket,
  queue,
  onOpenConv,
  periodStartISO,
  periodLabel,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  bucket: QueueBucket;
  queue: Queue;
  onOpenConv?: (c: ConvRow) => void;
  periodStartISO?: string;
  periodLabel?: string;
}) {
  const [rows, setRows] = useState<ConvRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [operators, setOperators] = useState<{ user_id: string; name: string }[]>([]);
  const [operatorFilter, setOperatorFilter] = useState<string>("all");
  const [reasonFilter, setReasonFilter] = useState<"all" | "sem_interacao" | "outros">("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 10;
  const showOperatorFilter = bucket === "em_atendimento" || bucket === "encerradas_periodo";
  const showReasonFilter = bucket === "encerradas_periodo" && queue.key === "renov_ia";
  const showSearch = true;

  // Reset operator filter on bucket/queue change
  useEffect(() => {
    setOperatorFilter("all");
    setReasonFilter("all");
    setSearch("");
    setPage(1);
  }, [bucket, queue.key]);

  // Reset page when filter changes
  useEffect(() => {
    setPage(1);
  }, [operatorFilter, reasonFilter, search]);

  // Load queue operators (for filter dropdown)
  useEffect(() => {
    if (!open || !showOperatorFilter) return;
    (async () => {
      const { data: agRows } = await (supabase as any)
        .from("k2talks_queue_agents")
        .select("user_id")
        .eq("queue_key", queue.key)
        .eq("active", true);
      const ids = Array.from(new Set(((agRows as any[]) ?? []).map((a) => a.user_id))).filter(Boolean);
      if (!ids.length) {
        setOperators([]);
        return;
      }
      const { data: profs } = await (supabase as any)
        .from("profiles_public")
        .select("user_id,name")
        .in("user_id", ids);
      const list = ((profs as any[]) ?? []).map((p) => ({
        user_id: p.user_id,
        name: p.name || p.user_id.slice(0, 8),
      }));
      list.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
      setOperators(list);
    })();
  }, [open, showOperatorFilter, queue.key]);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    (async () => {
      const monthISO = periodStartISO ?? startOfMonthSP();
      let result: ConvRow[] = [];

      if (queue.conversations_table === "whatsapp_conversations") {
        if (queue.key === "lembrete_d1" && bucket === "em_atendimento") {
          result = await loadLembreteD1ActiveRows();
        } else
        // Bucket especial: Renovados pela IA — usa a mesma fonte do card:
        // IXC sincronizado com data_renovacao no período e status_acesso=A.
        if (bucket === "ia_renovados") {
          // Fonte de verdade: IXC (mesma lista consultada pelo card).
          // Buscamos a lista de contratos renovados no período direto do IXC
          // via renovacao-count-ixc(list_periodo=true), depois enriquecemos com
          // dados locais (nome/telefone) por ixc_contrato_id.
          const monthDate = monthISO.slice(0, 10);
          const todayDate = todayDateSP();

          const { data: ixcResp } = await (supabase as any).functions.invoke(
            "renovacao-count-ixc",
            { body: { data_ini: monthDate, data_fim: todayDate, list_periodo: true } },
          );
          const ixcList: any[] = Array.isArray(ixcResp?.periodo_list) ? ixcResp.periodo_list : [];
          if (ixcList.length === 0) {
            setRows([]);
            setLoading(false);
            return;
          }

          const contractIds = ixcList.map((r) => String(r.id));
          const { data: cacheRows } = await (supabase as any)
            .from("contratos_renovacao")
            .select("ixc_contrato_id,cliente_nome,cliente_telefone,data_renovacao_ixc,updated_at")
            .in("ixc_contrato_id", contractIds);
          const cacheById = new Map<string, any>();
          ((cacheRows as any[]) ?? []).forEach((r) => cacheById.set(String(r.ixc_contrato_id), r));

          const contractRows = ixcList.map((r) => {
            const local = cacheById.get(String(r.id)) ?? {};
            return {
              ixc_contrato_id: String(r.id),
              cliente_nome: local.cliente_nome ?? null,
              cliente_telefone: local.cliente_telefone ?? null,
              data_renovacao_ixc: r.data_renovacao || local.data_renovacao_ixc,
              updated_at: local.updated_at ?? null,
            };
          });

          const phoneSearch = Array.from(new Set(
            contractRows.flatMap((r) => phoneVariants(String(r.cliente_telefone || ""))).filter(Boolean),
          ));
          const convByPhone = new Map<string, any>();
          if (phoneSearch.length > 0) {
            const { data: convData } = await (supabase as any)
              .from("whatsapp_conversations")
              .select("id,phone,status,assigned_to,last_message_at,leads(name)")
              .in("phone", phoneSearch)
              .in("queue_key", ["renov_ia", "renovacao"])
              .order("last_message_at", { ascending: false, nullsFirst: false })
              .limit(20000);
            ((convData as any[]) ?? []).forEach((c) => {
              const key = phoneKey(c.phone);
              if (key && !convByPhone.has(key)) convByPhone.set(key, c);
            });
          }

          result = contractRows.map((r) => {
            const conv = convByPhone.get(phoneKey(r.cliente_telefone));
            return {
              id: conv?.id ?? `contrato:${r.ixc_contrato_id}`,
              client_name: r.cliente_nome ?? conv?.leads?.name ?? null,
              phone: r.cliente_telefone || `Contrato ${r.ixc_contrato_id}`,
              status: conv?.status ?? "renovado",
              assigned_to: conv?.assigned_to ?? null,
              last_message_at: conv?.last_message_at ?? r.updated_at ?? r.data_renovacao_ixc,
              renewal_date: dateOnly(r.data_renovacao_ixc),
            };
          });
        } else if (queue.key === "lembrete_d1" && bucket === "encerradas_periodo") {
          // Fonte de verdade: alvos marcados como encerrados pelo bot Isabela.
          const monthDate = monthISO.slice(0, 10);
          const { data: alvos } = await (supabase as any)
            .from("lembrete_vencimento_alvo")
            .select("id, client_name, phone, motivo_encerramento, dispatched_at, data_disparo")
            .eq("encerrado_bot", true)
            .gte("data_disparo", monthDate)
            .order("dispatched_at", { ascending: false, nullsFirst: false })
            .limit(1000);
          result = ((alvos as any[]) ?? []).map((r) => ({
            id: r.id,
            client_name: r.client_name ?? null,
            phone: r.phone,
            status: r.motivo_encerramento ?? "encerrada",
            assigned_to: null,
            last_message_at: r.dispatched_at ?? null,
          }));
        } else {
        let q = (supabase as any)
          .from("whatsapp_conversations")
          .select("id,phone,status,assigned_to,last_message_at,outcome,leads(name)")
          .eq("queue_key", queue.key)
          .order("last_message_at", { ascending: false, nullsFirst: false })
          .limit(1000);
        const closedStatuses = ["closed", "encerrada", "encerrado", "finalizado", "finalizada"];
        const isRenovIA = queue.key === "renov_ia";
        const isLembreteD1Bot = queue.key === "lembrete_d1";
        const isBotQueue = isRenovIA || isLembreteD1Bot;
        // Filas com bot (renov_ia / lembrete_d1): bot IA atende — não há assigned_to humano. Tratamos:
        //   - fila = ainda SEM interação inbound do cliente
        //   - em_atendimento = JÁ interagiu (bot/operador conduzindo)
        if (isBotQueue && (bucket === "fila" || bucket === "em_atendimento")) {
          q = q.not("status", "in", `(${closedStatuses.join(",")})`);
        } else if (bucket === "fila") q = q.is("assigned_to", null).not("status", "in", `(${closedStatuses.join(",")})`);
        else if (bucket === "em_atendimento") q = q.not("assigned_to", "is", null).not("status", "in", `(${closedStatuses.join(",")})`);
        else if (bucket === "encerradas_periodo")
          q = q.in("status", closedStatuses).gte("last_message_at", monthISO);
        else if (bucket === "aguardando_pagamento") q = q.eq("id", "00000000-0000-0000-0000-000000000000");
        else if (bucket === "outcome_vencemos")
          q = q.eq("outcome", "vencemos").gte("closed_at", monthISO).order("closed_at", { ascending: false });
        else if (bucket === "outcome_perdemos")
          q = q.eq("outcome", "perdemos").gte("closed_at", monthISO).order("closed_at", { ascending: false });
        else if (bucket === "outcome_parou")
          q = q.eq("outcome", "parou_interagir").gte("closed_at", monthISO).order("closed_at", { ascending: false });
        const { data } = await q;
        let wcRows: any[] = (data as any[]) ?? [];

        // Renovação humana: fila só com inbound.
        // Filas com bot (renov_ia / lembrete_d1): separa por inbound
        //   fila = sem inbound, em_atendimento = com inbound.
        if ((queue.key === "renovacao" || isBotQueue) && (bucket === "fila" || (isBotQueue && bucket === "em_atendimento")) && wcRows.length > 0) {
          const ids = wcRows.map((r) => r.id);
          const { data: inbound } = await (supabase as any)
            .from("whatsapp_messages")
            .select("conversation_id")
            .in("conversation_id", ids)
            .eq("role", "user");
          const withInbound = new Set(((inbound as any[]) ?? []).map((m) => m.conversation_id));
          if (isBotQueue && bucket === "em_atendimento") {
            wcRows = wcRows.filter((r) => withInbound.has(r.id));
          } else {
            // fila (renovacao ou bot-queue): sem inbound para bot-queue, com inbound para renovacao humana
            if (isBotQueue) wcRows = wcRows.filter((r) => !withInbound.has(r.id));
            else wcRows = wcRows.filter((r) => withInbound.has(r.id));
          }
        }

        result = wcRows.map((r) => ({
          id: r.id,
          client_name: r.leads?.name ?? null,
          phone: r.phone,
          status: r.status,
          assigned_to: r.assigned_to,
          last_message_at: r.last_message_at,
          outcome: r.outcome ?? null,
        }));
        }
      } else if (queue.conversations_table === "contratos_renovacao") {
        let q = (supabase as any)
          .from("contratos_renovacao")
          .select("id,cliente_nome,cliente_telefone,status_negociacao,responsavel_user_id,ultimo_contato_at")
          .order("ultimo_contato_at", { ascending: false, nullsFirst: false })
          .limit(1000);
        const closed = ["finalizado", "renovado", "perdido", "encerrado", "cancelado"];
        if (bucket === "fila") q = q.is("responsavel_user_id", null).not("status_negociacao", "in", `(${closed.join(",")})`);
        else if (bucket === "em_atendimento") q = q.not("responsavel_user_id", "is", null).not("status_negociacao", "in", `(${closed.join(",")})`);
        else if (bucket === "encerradas_periodo") q = q.in("status_negociacao", closed).gte("ultimo_contato_at", monthISO);
        else if (bucket === "aguardando_pagamento") q = q.eq("id", "00000000-0000-0000-0000-000000000000");
        const { data } = await q;
        result = ((data as any[]) ?? []).map((r) => ({
          id: r.id,
          client_name: r.cliente_nome,
          phone: r.cliente_telefone,
          status: r.status_negociacao,
          assigned_to: r.responsavel_user_id,
          last_message_at: r.ultimo_contato_at,
        }));
      } else if (queue.conversations_table === "retencao_final_alvo") {
        let q = (supabase as any)
          .from("retencao_final_alvo")
          .select("id,client_name,phone,status,assigned_to,last_message_at")
          .order("last_message_at", { ascending: false, nullsFirst: false })
          .limit(1000);
        const closed = ["retido", "perdido", "encerrado", "cancelado", "finalizado"];
        if (bucket === "fila") q = q.is("assigned_to", null).not("status", "in", `(${closed.join(",")})`);
        else if (bucket === "em_atendimento") q = q.not("assigned_to", "is", null).not("status", "in", `(${closed.join(",")})`);
        else if (bucket === "encerradas_periodo") q = q.in("status", closed).gte("last_message_at", monthISO);
        else if (bucket === "aguardando_pagamento") q = q.eq("id", "00000000-0000-0000-0000-000000000000");
        const { data } = await q;
        result = ((data as any[]) ?? []).map((r) => ({
          id: r.id,
          client_name: r.client_name,
          phone: r.phone ?? "—",
          status: r.status,
          assigned_to: r.assigned_to,
          last_message_at: r.last_message_at,
        }));
      }

      // Fallback de nome via installation_contacts + leads por telefone
      // (necessário p/ filas agenda e comercial cujos clientes não têm client_name/lead populado)
      const missingPhonesRaw = Array.from(
        new Set(
          result
            .filter((r) => !r.client_name && r.phone)
            .map((r) => normalizePhone(r.phone))
            .filter((p) => p.length >= 10),
        ),
      );
      if (missingPhonesRaw.length) {
        // Expande para ambas as variantes (com e sem 55) — base de instalação grava sem 55,
        // conversas chegam com 55.
        const phoneSearch = Array.from(
          new Set(missingPhonesRaw.flatMap((p) => phoneVariants(p))),
        );
        const nameMap = new Map<string, string>(); // chave canônica (últimos 11)

        const [{ data: contacts }, { data: leadRows }, { data: churnRows }, { data: alvoRows }, { data: lembreteRows }] =
          await Promise.all([
            (supabase as any)
              .from("installation_contacts")
              .select("phone,client_name")
              .in("phone", phoneSearch),
            (supabase as any)
              .from("leads")
              .select("whatsapp,name")
              .in("whatsapp", phoneSearch),
            (supabase as any)
              .from("churn_campaigns")
              .select("phone,client_name")
              .in("phone", phoneSearch),
            (supabase as any)
              .from("k2cob_contratos_alvo")
              .select("phone,client_name")
              .in("phone", phoneSearch),
            (supabase as any)
              .from("lembrete_vencimento_alvo")
              .select("phone,client_name")
              .in("phone", phoneSearch),
          ]);
        // Renovação: busca extra em contratos_renovacao (cliente_telefone sem 55)
        // e em renovacao_outreach -> contratos_renovacao (caso o telefone da conversa
        // não esteja igual ao cadastrado, mas tenha sido o destino do disparo).
        let renovacaoRows: any[] | null = null;
        let outreachJoinRows: any[] | null = null;
        if (queue.key === "renovacao" || queue.key === "renov_ia") {
          const [{ data: rr }, { data: oo }] = await Promise.all([
            (supabase as any)
              .from("contratos_renovacao")
              .select("cliente_telefone,cliente_nome")
              .in("cliente_telefone", phoneSearch),
            (supabase as any)
              .from("renovacao_outreach")
              .select("phone,contratos_renovacao(cliente_nome)")
              .in("phone", phoneSearch)
              .not("renovacao_id", "is", null),
          ]);
          renovacaoRows = rr as any[];
          outreachJoinRows = oo as any[];
        }
        const addToMap = (phone: string | null | undefined, name: string | null | undefined) => {
          const k = phoneKey(phone);
          if (k && name && !nameMap.has(k)) nameMap.set(k, name);
        };
        ((contacts as any[]) ?? []).forEach((c) => addToMap(c.phone, c.client_name));
        ((leadRows as any[]) ?? []).forEach((l) => addToMap(l.whatsapp, l.name));
        ((churnRows as any[]) ?? []).forEach((c) => addToMap(c.phone, c.client_name));
        ((alvoRows as any[]) ?? []).forEach((a) => addToMap(a.phone, a.client_name));
        ((lembreteRows as any[]) ?? []).forEach((a) => addToMap(a.phone, a.client_name));
        (renovacaoRows ?? []).forEach((r: any) => addToMap(r.cliente_telefone, r.cliente_nome));
        (outreachJoinRows ?? []).forEach((o: any) =>
          addToMap(o.phone, o.contratos_renovacao?.cliente_nome),
        );
        if (nameMap.size) {
          result = result.map((r) =>
            r.client_name ? r : { ...r, client_name: nameMap.get(phoneKey(r.phone)) ?? null },
          );
        }
      }



      // Resolver nomes dos responsáveis
      const ids = Array.from(new Set(result.map((r) => r.assigned_to).filter(Boolean) as string[]));
      if (ids.length) {
        const { data: profs } = await (supabase as any)
          .from("profiles_public")
          .select("user_id,name")
          .in("user_id", ids);
        const map = new Map<string, string>();
        ((profs as any[]) ?? []).forEach((p) => map.set(p.user_id, p.name || p.user_id.slice(0, 8)));
        result = result.map((r) => ({ ...r, assigned_name: r.assigned_to ? map.get(r.assigned_to) ?? null : null }));
      }

      setRows(result);
      setLoading(false);
    })();
  }, [open, bucket, queue.key, queue.conversations_table, periodStartISO, RENOVADOS_MODAL_DATA_VERSION]);

  // Merge operators from queue agents with anyone already responsible (covers users that
  // attended and were later removed from queue but still appear in encerradas)
  const operatorOptions = (() => {
    const map = new Map<string, string>();
    operators.forEach((o) => map.set(o.user_id, o.name));
    rows.forEach((r) => {
      if (r.assigned_to && !map.has(r.assigned_to)) {
        map.set(r.assigned_to, r.assigned_name || r.assigned_to.slice(0, 8));
      }
    });
    return Array.from(map.entries())
      .map(([user_id, name]) => ({ user_id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  })();

  const filteredRows = (() => {
    let arr = rows;
    if (showOperatorFilter && operatorFilter !== "all") {
      arr = arr.filter((r) =>
        operatorFilter === "__unassigned__" ? !r.assigned_to : r.assigned_to === operatorFilter,
      );
    }
    if (showReasonFilter && reasonFilter !== "all") {
      arr = arr.filter((r) => {
        const isSemInt = r.outcome === "sem_interacao_renov_ia";
        return reasonFilter === "sem_interacao" ? isSemInt : !isSemInt;
      });
    }
    if (showSearch && search.trim()) {
      const q = normalizeSearchText(search.trim());
      const phoneQuery = normalizePhone(search);
      arr = arr.filter((r) =>
        normalizeSearchText(r.client_name).includes(q) ||
        (phoneQuery.length > 0 && normalizePhone(r.phone).includes(phoneQuery)),
      );
    }
    return arr;
  })();

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedRows = filteredRows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-slate-950 border-white/10 text-slate-100 max-w-3xl w-[95vw] max-h-[92vh] overflow-hidden flex flex-col p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {TITLES[bucket]}
            <Badge variant="secondary" className="ml-1 text-[10px]">
              {filteredRows.length}
              {filteredRows.length !== rows.length ? ` / ${rows.length}` : ""}
            </Badge>
          </DialogTitle>
          <DialogDescription className="text-slate-400">
            {queue.name} — {filteredRows.length} {filteredRows.length === 1 ? "conversa" : "conversas"}
            {periodLabel ? ` · período: ${periodLabel}` : ""}
          </DialogDescription>
        </DialogHeader>
        {showOperatorFilter && (
          <div className="flex items-center gap-2 -mt-1">
            <span className="text-[11px] text-slate-400 uppercase tracking-wide">Operador</span>
            <Select value={operatorFilter} onValueChange={setOperatorFilter}>
              <SelectTrigger className="h-8 w-[220px] bg-white/5 border-white/10 text-xs">
                <SelectValue placeholder="Todos" />
              </SelectTrigger>
              <SelectContent className="bg-slate-950 border-white/10 text-slate-100">
                <SelectItem value="all">Todos os operadores</SelectItem>
                {bucket === "encerradas_periodo" && (
                  <SelectItem value="__unassigned__">Sem responsável</SelectItem>
                )}
                {operatorOptions.map((o) => (
                  <SelectItem key={o.user_id} value={o.user_id}>
                    {o.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        {showReasonFilter && (
          <div className="flex items-center gap-2 -mt-1">
            <span className="text-[11px] text-slate-400 uppercase tracking-wide">Motivo</span>
            <Select value={reasonFilter} onValueChange={(v) => setReasonFilter(v as any)}>
              <SelectTrigger className="h-8 w-[220px] bg-white/5 border-white/10 text-xs">
                <SelectValue placeholder="Todos" />
              </SelectTrigger>
              <SelectContent className="bg-slate-950 border-white/10 text-slate-100">
                <SelectItem value="all">Todos os motivos</SelectItem>
                <SelectItem value="sem_interacao">Sem interação (48h)</SelectItem>
                <SelectItem value="outros">Outros</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}
        {showSearch && (
          <div className="flex items-center gap-2 -mt-1">
            <span className="text-[11px] text-slate-400 uppercase tracking-wide">Buscar</span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Nome ou telefone..."
              className="h-8 w-[260px] rounded-md bg-white/5 border border-white/10 text-xs px-2 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/40"
            />
          </div>
        )}
        <div className="overflow-y-auto rounded border border-white/10">
          {loading ? (
            <div className="p-3 space-y-2">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-12 rounded-md bg-white/5 animate-pulse" />
              ))}
            </div>
          ) : filteredRows.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">
              Nenhuma conversa nesta categoria.
            </div>
          ) : (
            <ul className="divide-y divide-white/5">
              {pagedRows.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => !r.id.startsWith("contrato:") && onOpenConv?.(r)}
                    className="w-full text-left px-3 py-2 transition-colors hover:bg-white/5"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold uppercase truncate flex items-center gap-1.5 text-slate-100">
                          <User className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          {r.client_name || `Cliente ${r.phone}`}
                          {showReasonFilter && (
                            r.outcome === "sem_interacao_renov_ia" ? (
                              <Badge variant="outline" className="text-[9px] border-amber-500/40 text-amber-300 normal-case">
                                Sem interação
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="text-[9px] border-slate-500/40 text-slate-300 normal-case">
                                {r.outcome || "Outro"}
                              </Badge>
                            )
                          )}
                        </div>
                        <div className="text-[10px] text-muted-foreground truncate mt-0.5 flex items-center gap-2">
                          <span className="inline-flex items-center gap-1">
                            <Phone className="h-3 w-3" /> {r.phone}
                          </span>
                          {r.assigned_name && (
                            <span className="text-cyan-300 truncate">→ {r.assigned_name}</span>
                          )}
                        </div>
                      </div>
                      <div className="text-[10px] text-right text-muted-foreground shrink-0">
                        {r.last_message_at
                          ? formatDistanceToNow(new Date(r.last_message_at), {
                              addSuffix: true,
                              locale: ptBR,
                            })
                          : "—"}
                        <div className="mt-0.5">
                          <MessageSquare className="h-3 w-3 inline" />
                        </div>
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {!loading && filteredRows.length > PAGE_SIZE && (
          <div className="flex items-center justify-between text-[11px] text-slate-400 pt-2">
            <span>
              {(currentPage - 1) * PAGE_SIZE + 1}–
              {Math.min(currentPage * PAGE_SIZE, filteredRows.length)} de {filteredRows.length}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="px-2 py-1 rounded border border-white/10 hover:bg-white/5 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                ← Anterior
              </button>
              <span className="tabular-nums">
                {currentPage} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="px-2 py-1 rounded border border-white/10 hover:bg-white/5 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Próxima →
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
