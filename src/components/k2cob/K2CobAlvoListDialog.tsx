import { useCallback, useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { Loader2, ChevronLeft, ChevronRight, FileSpreadsheet, FileDown, Send } from "lucide-react";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import K2CobConversaModal from "./K2CobConversaModal";

export type DispatchBucketKey =
  | "atr_ate_7" | "atr_7_10"
  | "bloq_ate_10" | "bloq_11_20" | "bloq_21_30"
  | "bloq_31_60" | "bloq_mais_60";

const fmtMoney = (n: number) =>
  Number(n ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });
const fmtNum = (n: number) => n.toLocaleString("pt-BR");

export interface AlvoListFilter {
  statusLabel?: "bloqueio_auto" | "em_atraso";
  orFilter?: string; // expressão .or() crua quando o card combina status diferentes
  /** Quando true, restringe a contratos sem título em aberto (dias_atraso IS NULL). */
  semTitulo?: boolean;

  minDias?: number;
  maxDias?: number;
  tenure?: "novo" | "fiel";
  title: string;
  hint?: string;
  bucketKey?: DispatchBucketKey;
  /** Quando preenchido, exibe os subcards Projetados/Cancelados/Retidos da projeção de inadimplência. */
  projecao?: { ano: number; mes: number };
  /** Restringe os subcards exibidos quando em modo projeção. Default: mostra todos. */
  projViews?: ProjView[];
  /** Subcard selecionado ao abrir o diálogo. */
  defaultProjView?: ProjView;
}

export type ProjView = "projetados" | "cancelados" | "retidos";


type RowStatus = "sem_dados" | "aguardando" | "enviado" | "respondeu" | "encaminhado";

interface Row {
  ixc_contract_id: string;
  client_name: string | null;
  phone: string | null;
  valor_em_aberto: number | null;
  dias_atraso: number | null;
  data_ativacao: string | null;
  _status: RowStatus;
  _last_sent_at: string | null;
}

function fmtUltimoEnvio(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const diffMs = Date.now() - d.getTime();
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min}min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h}h`;
  const days = Math.floor(h / 24);
  if (days < 7) return `há ${days}d`;
  return d.toLocaleDateString("pt-BR");
}

const PAGE_SIZE = 10;

const STATUS_LABEL: Record<RowStatus, string> = {
  sem_dados: "Sem dados",
  aguardando: "Aguardando",
  enviado: "Enviado",
  respondeu: "Respondeu",
  encaminhado: "Encaminhado",
};
const STATUS_COLOR: Record<RowStatus, string> = {
  sem_dados: "bg-slate-500/15 text-slate-300 border-slate-500/30",
  aguardando: "bg-blue-500/15 text-blue-300 border-blue-500/30",
  enviado: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
  respondeu: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  encaminhado: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
};

function normalizePhone(p?: string | null) {
  if (!p) return "";
  const d = p.replace(/\D+/g, "");
  return d.startsWith("55") ? d : "55" + d;
}

function normalizeName(name?: string | null) {
  return (name ?? "").trim().replace(/\s+/g, " ").toUpperCase();
}

async function chunked<T, R>(arr: T[], size: number, fn: (chunk: T[]) => Promise<R[]>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < arr.length; i += size) {
    const r = await fn(arr.slice(i, i + size));
    out.push(...r);
  }
  return out;
}

function exportRows(rows: Row[], title: string, fmt: "csv" | "xlsx") {
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - 12);
  const data = rows.map((r) => {
    const ativ = r.data_ativacao ? new Date(r.data_ativacao) : null;
    const isFiel = ativ && !Number.isNaN(ativ.getTime()) && ativ < cutoff;
    const last = r._last_sent_at ? new Date(r._last_sent_at) : null;
    return {
      Cliente: r.client_name ?? "",
      Contrato: r.ixc_contract_id,
      Base: ativ ? (isFiel ? "Fiel (>=12m)" : "Novo (<12m)") : "",
      Ativacao: ativ ? ativ.toLocaleDateString("pt-BR") : "",
      "Em aberto (R$)": Number(r.valor_em_aberto ?? 0),
      "Dias atraso": r.dias_atraso ?? 0,
      Status: STATUS_LABEL[r._status],
      "Ultimo envio": last && !Number.isNaN(last.getTime())
        ? last.toLocaleString("pt-BR")
        : "",
    };
  });
  const safe = title.replace(/[^\w\-]+/g, "_").slice(0, 80);
  const stamp = new Date().toISOString().slice(0, 10);
  const ws = XLSX.utils.json_to_sheet(data);
  if (fmt === "csv") {
    const csv = XLSX.utils.sheet_to_csv(ws, { FS: ";" });
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    triggerDownload(blob, `${safe}_${stamp}.csv`);
  } else {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Contratos");
    const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" });
    triggerDownload(new Blob([buf], { type: "application/octet-stream" }), `${safe}_${stamp}.xlsx`);
  }
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function K2CobAlvoListDialog({
  open,
  onOpenChange,
  filter,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  filter: AlvoListFilter | null;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<RowStatus | "all">("all");
  const [convo, setConvo] = useState<{ phone: string; name: string | null } | null>(null);
  const [dispatching, setDispatching] = useState(false);
  const [projView, setProjView] = useState<ProjView>(filter?.defaultProjView ?? "projetados");
  const [projCounts, setProjCounts] = useState<{ projetados: number; cancelados: number; retidos: number }>({ projetados: 0, cancelados: 0, retidos: 0 });

  const handleDispatch = async () => {
    if (!filter?.bucketKey || dispatching) return;
    if (!window.confirm(`Disparar até 10 mensagens para "${filter.title}"?\nO sistema escolhe o template correto por cliente e ignora quem já recebeu nesse bucket.`)) return;
    setDispatching(true);
    try {
      const { data: resp, error } = await supabase.functions.invoke("k2cob-batch-dispatch", {
        body: { bucket_key: filter.bucketKey, limit: 10 },
      });
      if (error) throw error;
      const sent = (resp as any)?.sent ?? 0;
      const skipped = (resp as any)?.skipped ?? 0;
      if (sent > 0) toast.success(`Enviadas ${sent} mensagem(ns). Ignoradas: ${skipped}.`);
      else toast.warning(`Nenhuma mensagem enviada (ignoradas: ${skipped}).`);
    } catch (err: any) {
      toast.error(`Falha no disparo: ${err?.message ?? "erro desconhecido"}`);
    } finally {
      setDispatching(false);
    }
  };

  const loadRows = useCallback(
    async (cancelled: () => boolean, resetUi = false) => {
      if (!filter) return;
      if (resetUi) {
        setLoading(true);
        setRows([]);
        setPage(1);
        setSearch("");
        setStatusFilter("all");
      }

      const buildQuery = (from: number, to: number) => {
        let q = supabase
          .from("k2cob_contratos_alvo" as any)
          .select("ixc_contract_id,client_name,phone,valor_em_aberto,dias_atraso,data_ativacao")
          .order("dias_atraso", { ascending: false })
          .order("ixc_contract_id", { ascending: true })
          .range(from, to);
        if (filter.orFilter) {
          q = q.or(filter.orFilter);
        } else if (filter.statusLabel) {
          q = q.eq("status_label", filter.statusLabel);
        }
        if (filter.minDias != null) q = q.gte("dias_atraso", filter.minDias);
        if (filter.maxDias != null) q = q.lte("dias_atraso", filter.maxDias);
        if (filter.semTitulo) q = q.is("dias_atraso", null);

        if (filter.tenure) {
          const cutoff = new Date();
          cutoff.setMonth(cutoff.getMonth() - 12);
          const iso = cutoff.toISOString().slice(0, 10);
          if (filter.tenure === "novo") q = q.gte("data_ativacao", iso);
          else q = q.lt("data_ativacao", iso);
        }
        return q;
      };


      const PAGE = 1000;
      const HARD_CAP = 10000;
      const seen = new Set<string>();
      const baseRows: any[] = [];

      // Quando a projeção está ativa, sempre carrega via RPC dedicada
      // para bater exatamente com a base congelada exibida nos cards
      // (projetados/cancelados/retidos). Consultar k2cob_contratos_alvo
      // aqui divergia do card porque os filtros (status_label + minDias)
      // não refletem o universo IXC que gerou a projeção.
      if (filter.projecao) {
        const { data, error } = await supabase
          .rpc("k2cob_projecao_inadimplencia_lista" as any, {
            p_ano: filter.projecao.ano,
            p_mes: filter.projecao.mes,
            p_kind: projView,
          })
          .range(0, 49999);
        if (cancelled()) return;
        if (!error) {
          for (const r of ((data as any[]) ?? [])) {
            const key = String(r.ixc_contract_id);
            if (seen.has(key)) continue;
            seen.add(key);
            baseRows.push(r);
          }
        }
      } else {
        for (let from = 0; from < HARD_CAP; from += PAGE) {
          const { data, error } = await buildQuery(from, from + PAGE - 1);
          if (cancelled()) return;
          if (error) break;
          const batch = (data as any[]) ?? [];
          for (const r of batch) {
            const key = String(r.ixc_contract_id);
            if (seen.has(key)) continue;
            seen.add(key);
            baseRows.push(r);
          }
          if (batch.length < PAGE) break;
        }
      }
      if (baseRows.length === 0) {
        setRows([]);
        setLoading(false);
        return;
      }

      const contractIds = baseRows.map((r) => r.ixc_contract_id);
      const phones = Array.from(
        new Set(baseRows.map((r) => normalizePhone(r.phone)).filter(Boolean)),
      );
      const clientNames = Array.from(
        new Set(baseRows.map((r) => String(r.client_name ?? "").trim()).filter(Boolean)),
      );

      // Latest outreach per contract
      const outreach = await chunked(contractIds, 200, async (chunk) => {
        const { data: o } = await supabase
          .from("k2cob_outreach" as any)
          .select("ixc_contract_id,sent_at,replied_at")
          .in("ixc_contract_id", chunk)
          .order("sent_at", { ascending: false });
        return (o as any[]) ?? [];
      });
      const outMap = new Map<string, { sent_at: string | null; replied_at: string | null }>();
      for (const o of outreach) {
        if (!outMap.has(o.ixc_contract_id)) {
          outMap.set(o.ixc_contract_id, { sent_at: o.sent_at, replied_at: o.replied_at });
        }
      }

      // Conversations by contract/phone/name — encaminhamento se houver conversa atribuída ou encerrada
      const convsByContract = await chunked(contractIds, 200, async (chunk) => {
        const { data: c } = await supabase
          .from("k2cob_conversations" as any)
          .select("id,ixc_contract_id,phone,client_name,status,assigned_to")
          .in("ixc_contract_id", chunk);
        return (c as any[]) ?? [];
      });
      const convs = await chunked(phones, 200, async (chunk) => {
        const { data: c } = await supabase
          .from("k2cob_conversations" as any)
          .select("id,ixc_contract_id,phone,client_name,status,assigned_to")
          .in("phone", chunk);
        return (c as any[]) ?? [];
      });
      const convsByName = await chunked(clientNames, 200, async (chunk) => {
        const { data: c } = await supabase
          .from("k2cob_conversations" as any)
          .select("id,ixc_contract_id,phone,client_name,status,assigned_to")
          .in("client_name", chunk);
        return (c as any[]) ?? [];
      });
      const allConvs = [...convsByContract, ...convs, ...convsByName];
      const convPhones = new Set<string>();
      const convNames = new Set<string>();
      const convKeys = new Map<string, { contract?: string; phone: string; name: string }>();
      for (const c of allConvs) {
        const id = String(c.id ?? "");
        if (id && !convKeys.has(id)) {
          convKeys.set(id, {
            contract: c.ixc_contract_id ? String(c.ixc_contract_id) : undefined,
            phone: normalizePhone(c.phone),
            name: normalizeName(c.client_name),
          });
        }
        // "Encaminhado" só quando existe agente humano atribuído OU em atendimento ativo.
        // Status "encerrada"/"aguardando_pagamento" sozinhos não caracterizam encaminhamento
        // (o auto-dispatch encerra a conversa automaticamente após o envio).
        if (c.assigned_to || c.status === "em_atendimento") {
          const cp = normalizePhone(c.phone);
          const cn = normalizeName(c.client_name);
          if (cp) convPhones.add(cp);
          if (cn) convNames.add(cn);
        }
      }

      // Fallback: algumas interações K2Cob foram registradas em k2cob_messages
      // sem linha correspondente em k2cob_outreach. O modal deve refletir essas mensagens.
      const convIds = Array.from(convKeys.keys());
      const messages = await chunked(convIds, 200, async (chunk) => {
        const { data: m } = await supabase
          .from("k2cob_messages" as any)
          .select("conversation_id,direction,created_at")
          .in("conversation_id", chunk)
          .order("created_at", { ascending: true });
        return (m as any[]) ?? [];
      });
      const msgMap = new Map<string, { sent_at: string | null; replied_at: string | null }>();
      const mergeMsg = (key: string, direction: string, createdAt: string) => {
        if (!key) return;
        const prev = msgMap.get(key) ?? { sent_at: null, replied_at: null };
        if (direction === "outbound" && (!prev.sent_at || createdAt < prev.sent_at)) prev.sent_at = createdAt;
        if (direction === "inbound" && (!prev.replied_at || createdAt < prev.replied_at)) prev.replied_at = createdAt;
        msgMap.set(key, prev);
      };
      for (const m of messages) {
        const keys = convKeys.get(String(m.conversation_id ?? ""));
        if (!keys) continue;
        const direction = String(m.direction ?? "");
        const createdAt = String(m.created_at ?? "");
        mergeMsg(keys.contract ?? "", direction, createdAt);
        mergeMsg(keys.phone, direction, createdAt);
        mergeMsg(keys.name, direction, createdAt);
      }

      const computed: Row[] = baseRows.map((r) => {
        let status: RowStatus;
        const np = normalizePhone(r.phone);
        const nn = normalizeName(r.client_name);
        const o = outMap.get(r.ixc_contract_id);
        const m = msgMap.get(String(r.ixc_contract_id)) ?? msgMap.get(np) ?? msgMap.get(nn);
        const sentAt = o?.sent_at ?? m?.sent_at;
        const repliedAt = o?.replied_at ?? m?.replied_at;
        if (!np) status = "sem_dados";
        else if (repliedAt) status = "respondeu";
        else if (convPhones.has(np) || convNames.has(nn)) status = "encaminhado";
        else if (sentAt) status = "enviado";
        else status = "aguardando";
        return { ...r, _status: status, _last_sent_at: sentAt ?? null } as Row;
      });

      setRows(computed);
      setLoading(false);
    },
    [filter, projView],
  );

  // Reset view mode when filter changes
  useEffect(() => {
    setProjView(filter?.defaultProjView ?? "projetados");
  }, [filter]);

  // Fetch counts for the projection subcards
  useEffect(() => {
    if (!open || !filter?.projecao) {
      setProjCounts({ projetados: 0, cancelados: 0, retidos: 0 });
      return;
    }
    let cancelled = false;
    (async () => {
      // Usa a RPC agregada (retorna inteiros) para evitar o cap de 1000
      // linhas do PostgREST que subestimava "projetados".
      const [agg, r] = await Promise.all([
        supabase.rpc("k2cob_projecao_inadimplencia" as any, {
          p_ano: filter.projecao!.ano,
          p_mes: filter.projecao!.mes,
        }),
        supabase.rpc("k2cob_projecao_inadimplencia_lista" as any, {
          p_ano: filter.projecao!.ano,
          p_mes: filter.projecao!.mes,
          p_kind: "retidos",
        }),
      ]);
      if (cancelled) return;
      const row = ((agg.data as any[]) ?? [])[0] ?? {};
      const projetados = Number(row.proj_cancel ?? 0);
      const cancelados = Number(row.real_cancel ?? 0);
      // Retidos vem da lista (não há coluna agregada distinta na RPC).
      const retidos = ((r.data as any[]) ?? []).length;
      setProjCounts({ projetados, cancelados, retidos });
    })();
    return () => {
      cancelled = true;
    };
  }, [open, filter]);

  useEffect(() => {
    if (!open || !filter) return;
    let cancelled = false;
    loadRows(() => cancelled, true);
    return () => {
      cancelled = true;
    };
  }, [open, filter, projView, loadRows]);

  useEffect(() => {
    if (!open || !filter) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const reload = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (cancelled) return;
        void loadRows(() => cancelled, false);
      }, 2000);
    };
    const channel = supabase
      .channel("k2cob_alvo_list")
      .on("postgres_changes", { event: "*", schema: "public", table: "k2cob_outreach" }, reload)
      .on("postgres_changes", { event: "*", schema: "public", table: "k2cob_conversations" }, reload)
      .subscribe();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [open, filter, loadRows]);

  const stats = useMemo(() => {
    const acc = { total: rows.length, sem_dados: 0, aguardando: 0, enviado: 0, respondeu: 0, encaminhado: 0 };
    for (const r of rows) acc[r._status] += 1;
    return acc;
  }, [rows]);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter !== "all" && r._status !== statusFilter) return false;
      if (s && !(r.client_name ?? "").toLowerCase().includes(s)) return false;
      return true;
    });
  }, [rows, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paginated = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl bg-slate-950 border-white/10 text-slate-100">
        <DialogHeader>
          <DialogTitle className="text-slate-100">{filter?.title ?? ""}</DialogTitle>
          {filter?.hint && <DialogDescription className="text-slate-400">{filter.hint}</DialogDescription>}
        </DialogHeader>

        {filter?.projecao && (() => {
          const views = filter.projViews ?? (["projetados", "cancelados", "retidos"] as ProjView[]);
          const cols = views.length === 1 ? "grid-cols-1" : views.length === 2 ? "grid-cols-2" : "grid-cols-3";
          return (
            <div className={`grid ${cols} gap-2 mb-3`}>
              {views.includes("projetados") && (
                <ProjToggle
                  label="Projetados"
                  value={projCounts.projetados || stats.total}
                  hint="Base congelada do mês"
                  tone="cyan"
                  active={projView === "projetados"}
                  onClick={() => setProjView("projetados")}
                />
              )}
              {views.includes("cancelados") && (
                <ProjToggle
                  label="Cancelados"
                  value={projCounts.cancelados}
                  hint="Já cancelados no mês"
                  tone="rose"
                  active={projView === "cancelados"}
                  onClick={() => setProjView("cancelados")}
                />
              )}
              {views.includes("retidos") && (
                <ProjToggle
                  label="Retidos"
                  value={projCounts.retidos}
                  hint="Voltaram a ficar ativos"
                  tone="emerald"
                  active={projView === "retidos"}
                  onClick={() => setProjView("retidos")}
                />
              )}
            </div>
          );
        })()}

        {/* KPI cards de acompanhamento */}
        <div className="grid grid-cols-3 md:grid-cols-6 gap-2 mb-3">
          <Kpi label="Total" value={stats.total} tone="cyan" active={statusFilter === "all"} onClick={() => { setStatusFilter("all"); setPage(1); }} />
          <Kpi label="Sem dados" value={stats.sem_dados} tone="slate" active={statusFilter === "sem_dados"} onClick={() => { setStatusFilter("sem_dados"); setPage(1); }} />
          <Kpi label="Aguardando" value={stats.aguardando} tone="blue" active={statusFilter === "aguardando"} onClick={() => { setStatusFilter("aguardando"); setPage(1); }} />
          <Kpi label="Enviados" value={stats.enviado} tone="cyanSolid" active={statusFilter === "enviado"} onClick={() => { setStatusFilter("enviado"); setPage(1); }} />
          <Kpi label="Responderam" value={stats.respondeu} tone="amber" active={statusFilter === "respondeu"} onClick={() => { setStatusFilter("respondeu"); setPage(1); }} />
          <Kpi label="Encaminhados" value={stats.encaminhado} tone="indigo" active={statusFilter === "encaminhado"} onClick={() => { setStatusFilter("encaminhado"); setPage(1); }} />
        </div>

        <div className="flex items-center gap-2 mb-2">
          <Input
            placeholder="Buscar cliente por nome..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="bg-slate-900 border-white/10 text-slate-100 placeholder:text-slate-500"
          />
          <div className="text-xs text-slate-400 whitespace-nowrap">
            {loading ? "Carregando..." : `${filtered.length} contrato(s)`}
          </div>
          <button
            type="button"
            onClick={() => exportRows(filtered, filter?.title ?? "contratos", "csv")}
            disabled={loading || filtered.length === 0}
            className="inline-flex items-center h-8 px-2.5 rounded-md border border-white/10 bg-slate-900 text-slate-200 text-xs hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
            title="Exportar CSV"
          >
            <FileDown className="h-3.5 w-3.5 mr-1" /> CSV
          </button>
          <button
            type="button"
            onClick={() => exportRows(filtered, filter?.title ?? "contratos", "xlsx")}
            disabled={loading || filtered.length === 0}
            className="inline-flex items-center h-8 px-2.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 text-xs hover:bg-emerald-500/20 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
            title="Exportar XLSX"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 mr-1" /> XLSX
          </button>
          {filter?.bucketKey && (
            <Button
              type="button"
              size="sm"
              onClick={handleDispatch}
              disabled={dispatching || loading}
              title="Dispara até 10 mensagens, escolhendo o template correto por cliente (novo/fiel quando aplicável)"
              className="h-8 gap-1.5 border border-cyan-500/30 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25 text-xs whitespace-nowrap"
            >
              {dispatching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              Disparar 10
            </Button>
          )}
        </div>


        <div className="max-h-[55vh] overflow-auto rounded-md border border-white/10">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-900/95 text-slate-300">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Cliente</th>
                <th className="text-left px-3 py-2 font-medium">Base</th>
                <th className="text-left px-3 py-2 font-medium">Status</th>
                <th className="text-left px-3 py-2 font-medium">Último envio</th>
                <th className="text-right px-3 py-2 font-medium">Em aberto</th>
                <th className="text-right px-3 py-2 font-medium">Dias atraso</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-slate-400">
                    <Loader2 className="inline h-4 w-4 animate-spin mr-2" />
                    Carregando contratos...
                  </td>
                </tr>
              )}
              {!loading && paginated.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                    Nenhum contrato encontrado neste filtro.
                  </td>
                </tr>
              )}
              {!loading &&
                paginated.map((r) => {
                  const ativ = r.data_ativacao ? new Date(r.data_ativacao) : null;
                  const cutoff = new Date();
                  cutoff.setMonth(cutoff.getMonth() - 12);
                  const isFiel = ativ && !Number.isNaN(ativ.getTime()) && ativ < cutoff;
                  const hasPhone = !!normalizePhone(r.phone);
                  return (
                    <tr
                      key={r.ixc_contract_id}
                      className={`border-t border-white/5 hover:bg-slate-900/50 ${hasPhone ? "cursor-pointer" : ""}`}
                      onClick={() => {
                        if (hasPhone) setConvo({ phone: r.phone!, name: r.client_name });
                      }}
                      title={hasPhone ? "Ver conversa" : ""}
                    >
                      <td className="px-3 py-2 text-slate-100 underline-offset-2 hover:underline">{r.client_name ?? "—"}</td>
                      <td className="px-3 py-2">
                        {ativ ? (
                          <span
                            className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium border ${
                              isFiel
                                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                                : "border-sky-500/30 bg-sky-500/10 text-sky-300"
                            }`}
                            title={`Ativação: ${ativ.toLocaleDateString("pt-BR")}`}
                          >
                            {isFiel ? "Fiel (≥12m)" : "Novo (<12m)"}
                          </span>
                        ) : (
                          <span className="text-slate-500 text-[10px]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <Badge variant="outline" className={STATUS_COLOR[r._status]}>
                          {STATUS_LABEL[r._status]}
                        </Badge>
                      </td>
                      <td
                        className="px-3 py-2 text-slate-300 whitespace-nowrap"
                        title={r._last_sent_at ? new Date(r._last_sent_at).toLocaleString("pt-BR") : "Nunca disparado"}
                      >
                        {fmtUltimoEnvio(r._last_sent_at)}
                      </td>
                      <td className="px-3 py-2 text-right text-emerald-400 font-medium">
                        {fmtMoney(Number(r.valor_em_aberto ?? 0))}
                      </td>
                      <td className="px-3 py-2 text-right text-amber-300">{r.dias_atraso ?? 0}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>

        {!loading && filtered.length > 0 && (
          <div className="flex items-center justify-between pt-2">
            <span className="text-xs text-slate-400">
              Página {currentPage} de {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1}
                className="inline-flex items-center justify-center h-8 px-3 rounded-md border border-white/10 bg-slate-900 text-slate-200 text-sm hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronLeft className="h-4 w-4 mr-1" />
                Anterior
              </button>
              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages}
                className="inline-flex items-center justify-center h-8 px-3 rounded-md border border-white/10 bg-slate-900 text-slate-200 text-sm hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Próxima
                <ChevronRight className="h-4 w-4 ml-1" />
              </button>
            </div>
          </div>
        )}

        <K2CobConversaModal
          open={!!convo}
          onOpenChange={(v) => !v && setConvo(null)}
          phone={convo?.phone ?? null}
          clientName={convo?.name ?? null}
        />
      </DialogContent>
    </Dialog>
  );
}

const toneClasses: Record<string, { ring: string; text: string; activeRing: string }> = {
  cyan: { ring: "border-cyan-500/20", text: "text-cyan-300", activeRing: "ring-cyan-500/50" },
  cyanSolid: { ring: "border-cyan-500/30", text: "text-cyan-300", activeRing: "ring-cyan-500/60" },
  slate: { ring: "border-slate-500/20", text: "text-slate-300", activeRing: "ring-slate-500/50" },
  blue: { ring: "border-blue-500/20", text: "text-blue-300", activeRing: "ring-blue-500/50" },
  amber: { ring: "border-amber-500/20", text: "text-amber-300", activeRing: "ring-amber-500/50" },
  indigo: { ring: "border-indigo-500/20", text: "text-indigo-300", activeRing: "ring-indigo-500/50" },
  rose: { ring: "border-rose-500/30", text: "text-rose-300", activeRing: "ring-rose-500/60" },
  emerald: { ring: "border-emerald-500/30", text: "text-emerald-300", activeRing: "ring-emerald-500/60" },
};

function ProjToggle({
  label,
  value,
  hint,
  tone,
  active,
  onClick,
}: {
  label: string;
  value: number;
  hint?: string;
  tone: keyof typeof toneClasses;
  active?: boolean;
  onClick?: () => void;
}) {
  const t = toneClasses[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-left rounded-lg border ${t.ring} bg-slate-900/60 p-3 hover:bg-slate-900 transition-colors ${
        active ? `ring-2 ${t.activeRing}` : ""
      }`}
    >
      <div className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">{label}</div>
      <div className={`text-2xl font-bold leading-tight ${t.text}`}>{fmtNum(value)}</div>
      {hint && <div className="text-[10px] text-slate-500 mt-0.5">{hint}</div>}
    </button>
  );
}


function Kpi({
  label,
  value,
  tone,
  active,
  onClick,
}: {
  label: string;
  value: number;
  tone: keyof typeof toneClasses;
  active?: boolean;
  onClick?: () => void;
}) {
  const t = toneClasses[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-left rounded-lg border ${t.ring} bg-slate-900/60 p-2.5 hover:bg-slate-900 transition-colors ${
        active ? `ring-2 ${t.activeRing}` : ""
      }`}
    >
      <div className="text-[10px] uppercase tracking-wider text-slate-400 font-medium">{label}</div>
      <div className={`text-xl font-bold leading-tight ${t.text}`}>{fmtNum(value)}</div>
    </button>
  );
}
