import { useEffect, useMemo, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import {
  Loader2,
  ArrowRightLeft,
  XCircle,
  Phone,
  User,
  Clock,
  Search,
  ArrowLeft,
  MessageSquare,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { WhatsAppStatusTicks } from "./WhatsAppStatusTicks";
import { useAuth } from "@/contexts/AuthContext";
import { Headset } from "lucide-react";


export type SupervisorBucket =
  | "fila"
  | "em_atendimento"
  | "aguardando_pagamento"
  | "encerradas_periodo"
  | "encerradas_bot_hoje";

const titles: Record<SupervisorBucket, string> = {
  fila: "Fila — Aguardando atendimento",
  em_atendimento: "Em atendimento",
  aguardando_pagamento: "Aguardando pagamento",
  encerradas_periodo: "Encerradas no período",
  encerradas_bot_hoje: "Encerradas pelo bot hoje",
};

type PeriodKey = "dia" | "semana" | "mes" | "semestre" | "ano";

const periodLabels: Record<PeriodKey, string> = {
  dia: "Hoje",
  semana: "Esta semana",
  mes: "Este mês",
  semestre: "Últimos 6 meses",
  ano: "Este ano",
};

interface ConvRow {
  id: string;
  client_name: string | null;
  phone: string;
  status: string;
  assigned_to: string | null;
  assigned_at: string | null;
  closed_at: string | null;
  outcome: string | null;
  last_message_at: string | null;
  last_inbound_at: string | null;
  created_at: string;
  ixc_contract_id: string | null;
  payment_confirmed_at: string | null;
  pix_sent_at: string | null;
  closing_note: string | null;
  closed_by: string | null;
  origem: string | null;
}

function nowSP(): Date {
  return new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
}

function startOfPeriodSP(period: PeriodKey): Date {
  const d = nowSP();
  d.setHours(0, 0, 0, 0);
  if (period === "dia") return d;
  if (period === "semana") {
    const day = d.getDay(); // 0=dom..6=sáb — usa segunda como início
    const diff = (day + 6) % 7;
    d.setDate(d.getDate() - diff);
    return d;
  }
  if (period === "mes") {
    d.setDate(1);
    return d;
  }
  if (period === "semestre") {
    d.setMonth(d.getMonth() - 6);
    d.setDate(1);
    return d;
  }
  // ano
  d.setMonth(0, 1);
  return d;
}

export default function K2CobSupervisorCardModal({
  open,
  onOpenChange,
  bucket,
  paidIds,
  onPaidActed,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  bucket: SupervisorBucket | null;
  paidIds?: Set<string>;
  onPaidActed?: (id: string) => void;
}) {
  const [rows, setRows] = useState<ConvRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [agents, setAgents] = useState<{ user_id: string; name: string }[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [period, setPeriod] = useState<PeriodKey>("mes");
  const [operatorFilter, setOperatorFilter] = useState<string>("all");
  const [queueOperators, setQueueOperators] = useState<{ user_id: string; name: string }[]>([]);
  const showOperatorFilter = bucket === "em_atendimento" || bucket === "encerradas_periodo";

  const canAct =
    bucket === "fila" ||
    bucket === "aguardando_pagamento" ||
    bucket === "em_atendimento";

  useEffect(() => {
    if (!open || !bucket) return;
    let cancelled = false;
    setLoading(true);
    setSelectedId(null);
    setSearch("");

    (async () => {
      let query = supabase
        .from("k2cob_conversations" as any)
        .select(
          "id, client_name, phone, status, assigned_to, assigned_at, closed_at, outcome, last_message_at, last_inbound_at, created_at, ixc_contract_id, payment_confirmed_at, pix_sent_at, closing_note, closed_by, origem",
        )
        .limit(500);

      if (bucket === "fila") {
        query = query.eq("status", "aguardando").order("created_at", { ascending: true });
      } else if (bucket === "em_atendimento") {
        query = query.eq("status", "em_atendimento").order("assigned_at", { ascending: true });
      } else if (bucket === "aguardando_pagamento") {
        query = query
          .eq("status", "aguardando_pagamento")
          .order("updated_at" as any, { ascending: false });
      } else if (bucket === "encerradas_periodo") {
        query = query
          .eq("status", "encerrada")
          .gte("closed_at", startOfPeriodSP(period).toISOString())
          .order("closed_at", { ascending: false });
      } else if (bucket === "encerradas_bot_hoje") {
        query = query
          .eq("status", "encerrada")
          .gte("closed_at", startOfPeriodSP("dia").toISOString())
          .is("assigned_to", null)
          .order("closed_at", { ascending: false });
      }

      const { data } = await query;
      if (cancelled) return;
      const list = ((data as any[]) ?? []) as ConvRow[];
      setRows(list);
      setLoading(false);

      // Carrega nomes dos usuários referenciados
      const ids = new Set<string>();
      list.forEach((c) => {
        if (c.assigned_to) ids.add(c.assigned_to);
        if (c.closed_by) ids.add(c.closed_by);
      });
      if (ids.size) {
        const { data: profs } = await (supabase as any)
          .from("profiles_public")
          .select("user_id, name")
          .in("user_id", [...ids]);
        const m: Record<string, string> = {};
        (profs ?? []).forEach((p: any) => {
          m[p.user_id] = p.name;
        });
        if (!cancelled) setNames(m);
      }

      // Agentes disponíveis para transferência
      if (bucket !== "encerradas_periodo" && bucket !== "encerradas_bot_hoje") {
        const { data: presence } = await supabase
          .from("k2cob_agent_presence" as any)
          .select("user_id, status, last_heartbeat");
        const STALE_MS = 90_000;
        const online = ((presence as any[]) ?? []).filter((p: any) => {
          const stale =
            !p.last_heartbeat ||
            Date.now() - new Date(p.last_heartbeat).getTime() > STALE_MS;
          return !stale && p.status === "online";
        });
        const onlineIds = online.map((p: any) => p.user_id);
        if (onlineIds.length) {
          const { data: aProfs } = await (supabase as any)
            .from("profiles_public")
            .select("user_id, name")
            .in("user_id", onlineIds);
          const am: Record<string, string> = {};
          (aProfs ?? []).forEach((p: any) => {
            am[p.user_id] = p.name;
          });
          if (!cancelled)
            setAgents(
              onlineIds.map((id: string) => ({ user_id: id, name: am[id] || id.slice(0, 8) })),
            );
        } else if (!cancelled) {
          setAgents([]);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, bucket, period]);

  // Reset operator filter on bucket change
  useEffect(() => {
    setOperatorFilter("all");
  }, [bucket]);

  // Load queue operators (k2cob queue) for the filter dropdown
  useEffect(() => {
    if (!open || !showOperatorFilter) return;
    let cancelled = false;
    (async () => {
      const { data: agRows } = await (supabase as any)
        .from("k2talks_queue_agents")
        .select("user_id")
        .eq("queue_key", "k2cob")
        .eq("active", true);
      const ids = Array.from(new Set(((agRows as any[]) ?? []).map((a) => a.user_id))).filter(Boolean);
      if (!ids.length) {
        if (!cancelled) setQueueOperators([]);
        return;
      }
      const { data: profs } = await (supabase as any)
        .from("profiles_public")
        .select("user_id,name")
        .in("user_id", ids);
      const list = ((profs as any[]) ?? []).map((p: any) => ({
        user_id: p.user_id,
        name: p.name || p.user_id.slice(0, 8),
      }));
      list.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
      if (!cancelled) setQueueOperators(list);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, showOperatorFilter]);

  const filtered = useMemo(() => {
    let base = !search.trim()
      ? rows
      : (() => {
          const s = search.toLowerCase();
          return rows.filter(
            (r) =>
              (r.client_name || "").toLowerCase().includes(s) ||
              (r.phone || "").toLowerCase().includes(s) ||
              (r.ixc_contract_id || "").toLowerCase().includes(s),
          );
        })();
    if (showOperatorFilter && operatorFilter !== "all") {
      base = base.filter((r) =>
        operatorFilter === "__unassigned__"
          ? !r.assigned_to
          : r.assigned_to === operatorFilter,
      );
    }
    if (paidIds && paidIds.size && (bucket === "em_atendimento" || bucket === "aguardando_pagamento")) {
      // conversas pagas primeiro
      return [...base].sort((a, b) => {
        const pa = paidIds.has(a.id) ? 0 : 1;
        const pb = paidIds.has(b.id) ? 0 : 1;
        return pa - pb;
      });
    }
    return base;
  }, [rows, search, paidIds, bucket, operatorFilter, showOperatorFilter]);

  useEffect(() => {
    setPage(1);
  }, [bucket, search, rows.length, operatorFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paged = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page],
  );

  // Contagens server-side (não dependem do .limit(500) da lista paginada)
  const [outcomeStats, setOutcomeStats] = useState<{
    sucesso: number;
    semSucesso: number;
    outros: number;
    auto: number;
    total: number;
  } | null>(null);

  useEffect(() => {
    if (!open || bucket !== "encerradas_periodo") {
      setOutcomeStats(null);
      return;
    }
    let cancelled = false;
    (async () => {
      const startISO = startOfPeriodSP(period).toISOString();
      const base = () =>
        supabase
          .from("k2cob_conversations" as any)
          .select("id", { count: "exact", head: true })
          .eq("status", "encerrada")
          .gte("closed_at", startISO);
      const [totalRes, sucessoRes, semSucessoRes, autoRes] = await Promise.all([
        base(),
        base().eq("outcome", "sucesso"),
        base().eq("outcome", "sem_sucesso"),
        base().not("pix_sent_at", "is", null).not("payment_confirmed_at", "is", null),
      ]);
      if (cancelled) return;
      const total = totalRes.count ?? 0;
      const sucesso = sucessoRes.count ?? 0;
      const semSucesso = semSucessoRes.count ?? 0;
      const auto = autoRes.count ?? 0;
      setOutcomeStats({
        sucesso,
        semSucesso,
        outros: Math.max(0, total - sucesso - semSucesso),
        auto,
        total,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [open, bucket, period]);

  const selected = useMemo(
    () => rows.find((r) => r.id === selectedId) ?? null,
    [rows, selectedId],
  );

  const refresh = async () => {
    if (!bucket) return;
    // re-run loader by toggling
    setLoading(true);
    let query = supabase
      .from("k2cob_conversations" as any)
      .select(
        "id, client_name, phone, status, assigned_to, assigned_at, closed_at, outcome, last_message_at, last_inbound_at, created_at, ixc_contract_id, payment_confirmed_at, pix_sent_at, closing_note, closed_by, origem",
      )
      .limit(500);

    if (bucket === "fila") query = query.eq("status", "aguardando");
    else if (bucket === "em_atendimento") query = query.eq("status", "em_atendimento");
    else if (bucket === "aguardando_pagamento")
      query = query.eq("status", "aguardando_pagamento");
    else if (bucket === "encerradas_periodo")
      query = query
        .eq("status", "encerrada")
        .gte("closed_at", startOfPeriodSP(period).toISOString());
    else if (bucket === "encerradas_bot_hoje")
      query = query
        .eq("status", "encerrada")
        .gte("closed_at", startOfPeriodSP("dia").toISOString())
        .is("assigned_to", null);

    const { data } = await query;
    setRows(((data as any[]) ?? []) as ConvRow[]);
    setLoading(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-slate-950 border-white/10 text-slate-100 max-w-3xl w-[95vw] max-h-[92vh] overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {selected && (
              <button
                onClick={() => setSelectedId(null)}
                className="text-xs text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> voltar
              </button>
            )}
            {bucket ? titles[bucket] : ""}
            <Badge variant="secondary" className="ml-1 text-[10px]">
              {rows.length}
            </Badge>
          </DialogTitle>
          <DialogDescription>
            {selected
              ? "Detalhes da negociação e ações disponíveis."
              : "Clique em um cliente para ver detalhes e agir."}
          </DialogDescription>
        </DialogHeader>

        {!selected ? (
          <>
            {bucket === "encerradas_periodo" && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] uppercase tracking-wide text-muted-foreground mr-1">
                  Período:
                </span>
                {(Object.keys(periodLabels) as PeriodKey[]).map((p) => (
                  <button
                    key={p}
                    onClick={() => setPeriod(p)}
                    className={cn(
                      "px-2 py-1 rounded text-[11px] border transition-colors",
                      period === p
                        ? "bg-cyan-500/20 border-cyan-400/60 text-cyan-100"
                        : "bg-slate-900 border-white/10 text-slate-300 hover:bg-white/5",
                    )}
                  >
                    {periodLabels[p]}
                  </button>
                ))}
              </div>
            )}
            {outcomeStats && outcomeStats.total > 0 && (
              <div className="rounded-lg border border-white/10 bg-slate-900/60 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold text-slate-200 uppercase tracking-wide">
                    Resultado das negociações
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    {outcomeStats.total} encerrada{outcomeStats.total === 1 ? "" : "s"}
                  </div>
                </div>
                <div className="flex h-3 w-full overflow-hidden rounded bg-slate-800">
                  {outcomeStats.sucesso > 0 && (
                    <div
                      className="bg-emerald-500 transition-all"
                      style={{ width: `${(outcomeStats.sucesso / outcomeStats.total) * 100}%` }}
                      title={`Sucesso: ${outcomeStats.sucesso}`}
                    />
                  )}
                  {outcomeStats.semSucesso > 0 && (
                    <div
                      className="bg-rose-500 transition-all"
                      style={{ width: `${(outcomeStats.semSucesso / outcomeStats.total) * 100}%` }}
                      title={`Sem sucesso: ${outcomeStats.semSucesso}`}
                    />
                  )}
                  {outcomeStats.outros > 0 && (
                    <div
                      className="bg-amber-500 transition-all"
                      style={{ width: `${(outcomeStats.outros / outcomeStats.total) * 100}%` }}
                      title={`Outros: ${outcomeStats.outros}`}
                    />
                  )}
                </div>
                <div className="flex flex-wrap gap-3 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 text-emerald-300">
                    <span className="h-2 w-2 rounded-sm bg-emerald-500" /> Sucesso{" "}
                    <strong>{outcomeStats.sucesso}</strong>
                    <span className="text-muted-foreground">
                      ({outcomeStats.total ? Math.round((outcomeStats.sucesso / outcomeStats.total) * 100) : 0}%)
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-rose-300">
                    <span className="h-2 w-2 rounded-sm bg-rose-500" /> Sem sucesso{" "}
                    <strong>{outcomeStats.semSucesso}</strong>
                    <span className="text-muted-foreground">
                      ({outcomeStats.total ? Math.round((outcomeStats.semSucesso / outcomeStats.total) * 100) : 0}%)
                    </span>
                  </span>
                  {outcomeStats.outros > 0 && (
                    <span className="inline-flex items-center gap-1.5 text-amber-300">
                      <span className="h-2 w-2 rounded-sm bg-amber-500" /> Outros{" "}
                      <strong>{outcomeStats.outros}</strong>
                    </span>
                  )}
                  {outcomeStats.auto > 0 && (
                    <span className="inline-flex items-center gap-1.5 text-cyan-300">
                      <span className="h-2 w-2 rounded-sm bg-cyan-500" /> ✓ AUTO{" "}
                      <strong>{outcomeStats.auto}</strong>
                      <span className="text-muted-foreground">
                        ({outcomeStats.total ? Math.round((outcomeStats.auto / outcomeStats.total) * 100) : 0}%)
                      </span>
                    </span>
                  )}
                </div>
              </div>
            )}

            {showOperatorFilter && (() => {
              const map = new Map<string, string>();
              queueOperators.forEach((o) => map.set(o.user_id, o.name));
              rows.forEach((r) => {
                if (r.assigned_to && !map.has(r.assigned_to)) {
                  map.set(r.assigned_to, names[r.assigned_to] || r.assigned_to.slice(0, 8));
                }
              });
              const options = Array.from(map.entries())
                .map(([user_id, name]) => ({ user_id, name }))
                .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
              return (
                <div className="flex items-center gap-2">
                  <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    Operador:
                  </span>
                  <Select value={operatorFilter} onValueChange={setOperatorFilter}>
                    <SelectTrigger className="h-8 w-[240px] bg-slate-900 border-white/10 text-xs">
                      <SelectValue placeholder="Todos" />
                    </SelectTrigger>
                    <SelectContent className="bg-slate-950 border-white/10 text-slate-100">
                      <SelectItem value="all">Todos os operadores</SelectItem>
                      {bucket === "encerradas_periodo" && (
                        <SelectItem value="__unassigned__">Sem responsável (bot)</SelectItem>
                      )}
                      {options.map((o) => (
                        <SelectItem key={o.user_id} value={o.user_id}>
                          {o.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              );
            })()}

            <div className="relative">
              <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nome, telefone ou contrato…"
                className="pl-8 h-8 text-xs bg-slate-900 border-white/10"
              />
            </div>

            <div className="max-h-[55vh] overflow-y-auto rounded border border-white/10">
              {loading ? (
                <div className="p-3 space-y-2">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-12 rounded-md bg-muted/30 animate-pulse" />
                  ))}
                </div>
              ) : filtered.length === 0 ? (
                <div className="p-8 text-center text-xs text-muted-foreground">
                  Nenhum cliente encontrado.
                </div>
              ) : (
                <ul className="divide-y divide-white/5">
                  {paged.map((c) => {
                    const isPaid = !!paidIds?.has(c.id);
                    const isAuto =
                      !!c.payment_confirmed_at &&
                      !!c.pix_sent_at;
                    return (
                    <li key={c.id}>
                      <button
                        onClick={() => setSelectedId(c.id)}
                        className={cn(
                          "w-full text-left px-3 py-2 transition-colors",
                          isPaid
                            ? "bg-emerald-500/15 hover:bg-emerald-500/25 ring-1 ring-emerald-400/60 animate-pulse"
                            : "hover:bg-white/5",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className={cn("text-xs font-semibold uppercase truncate flex items-center gap-1.5", isPaid && "text-emerald-200")}>
                              {isPaid && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-500/30 text-emerald-100 border border-emerald-400/50">
                                  ✓ PAGO
                                </span>
                              )}
                              {isAuto && !isPaid && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-600/30 text-emerald-100 border border-emerald-500/60" title="Boleto enviado e pago automaticamente, sem intervenção humana — apenas para fechamento">
                                  ✓ AUTO
                                </span>
                              )}
                              {c.client_name || c.phone}
                            </div>
                            <div className="text-[10px] text-muted-foreground truncate">
                              {c.phone}
                              {c.assigned_to ? (
                                <>
                                  {" · "}
                                  <span className="text-cyan-300">
                                    {names[c.assigned_to] || c.assigned_to.slice(0, 8)}
                                  </span>
                                </>
                              ) : (c.status === "encerrada" && (isAuto || (c.closing_note || "").startsWith("Encerramento automático"))) ? (
                                <>
                                  {" · "}
                                  <span className="text-cyan-300">Isabela (bot)</span>
                                </>
                              ) : null}
                              {isPaid && (
                                <span className="text-emerald-300 ml-1">· clique para encerrar</span>
                              )}
                            </div>
                          </div>
                          <div className="text-[10px] text-right text-muted-foreground shrink-0">
                            {(bucket === "encerradas_periodo" || bucket === "encerradas_bot_hoje") && c.closed_at
                              ? new Date(c.closed_at).toLocaleString("pt-BR", {
                                  day: "2-digit",
                                  month: "2-digit",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                              : c.last_message_at
                                ? new Date(c.last_message_at).toLocaleString("pt-BR", {
                                    day: "2-digit",
                                    month: "2-digit",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })
                                : "—"}
                            {(bucket === "encerradas_periodo" || bucket === "encerradas_bot_hoje") && c.outcome && (
                              <div
                                className={cn(
                                  "mt-0.5 inline-block px-1.5 py-0.5 rounded text-[9px] font-medium",
                                  c.outcome === "sucesso"
                                    ? "bg-emerald-500/20 text-emerald-300"
                                    : c.outcome === "sem_sucesso"
                                      ? "bg-rose-500/20 text-rose-300"
                                      : "bg-amber-500/20 text-amber-300",
                                )}
                              >
                                {c.outcome === "sucesso"
                                  ? "✓ Sucesso"
                                  : c.outcome === "sem_sucesso"
                                    ? "✗ Sem sucesso"
                                    : c.outcome}
                              </div>
                            )}
                          </div>
                        </div>
                      </button>
                    </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="text-[11px] text-muted-foreground">
                  Página {page} de {totalPages} · {filtered.length} cliente{filtered.length === 1 ? "" : "s"}
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs border-primary/40 text-primary hover:bg-primary/10"
                    disabled={page === 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Anterior
                  </Button>
                  {Array.from({ length: totalPages }, (_, i) => i + 1)
                    .filter((n) => n === 1 || n === totalPages || Math.abs(n - page) <= 1)
                    .map((n, idx, arr) => (
                      <span key={n} className="inline-flex items-center">
                        {idx > 0 && n - arr[idx - 1] > 1 && (
                          <span className="px-1 text-xs text-muted-foreground">…</span>
                        )}
                        <Button
                          size="sm"
                          variant={n === page ? "default" : "outline"}
                          className={cn(
                            "h-7 w-7 p-0 text-xs",
                            n !== page && "border-primary/40 text-primary hover:bg-primary/10",
                          )}
                          onClick={() => setPage(n)}
                        >
                          {n}
                        </Button>
                      </span>
                    ))}
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs border-primary/40 text-primary hover:bg-primary/10"
                    disabled={page === totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Próxima
                  </Button>
                </div>
              </div>
            )}
          </>
        ) : (
          <SupervisorConversationDetail
            conv={selected}
            agentName={selected.assigned_to ? names[selected.assigned_to] : undefined}
            closedByName={
              selected.closed_by
                ? names[selected.closed_by]
                : selected.status === "encerrada" &&
                  (selected.closing_note ?? "").startsWith("Encerramento automático")
                ? "Isabela (bot)"
                : undefined
            }
            canAct={canAct}
            agents={agents}
            paid={!!paidIds?.has(selected.id)}
            onActed={async () => {
              if (selected && onPaidActed) onPaidActed(selected.id);
              await refresh();
              setSelectedId(null);
            }}
          />
        )}

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="bg-slate-900 border-white/10 text-slate-100 hover:bg-slate-800 hover:text-white"
          >
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ============ Detalhe + Ações ============ */

function SupervisorConversationDetail({
  conv,
  agentName,
  closedByName,
  canAct,
  agents,
  onActed,
  paid,
}: {
  conv: ConvRow;
  agentName?: string;
  closedByName?: string;
  canAct: boolean;
  agents: { user_id: string; name: string }[];
  onActed: () => void;
  paid?: boolean;
}) {
  const [messages, setMessages] = useState<any[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(true);
  const [events, setEvents] = useState<any[]>([]);
  const msgsEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!loadingMsgs && messages.length > 0) {
      msgsEndRef.current?.scrollIntoView({ block: "end" });
    }
  }, [loadingMsgs, messages]);

  const [closeOpen, setCloseOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoadingMsgs(true);
    (async () => {
      const [{ data: msgs }, { data: evts }] = await Promise.all([
        supabase
          .from("k2cob_messages" as any)
          .select("id, direction, body, wa_status, error_detail, created_at, imported_from")
          .eq("conversation_id", conv.id)
          .order("created_at", { ascending: false })
          .limit(50),
        supabase
          .from("k2cob_conversation_events" as any)
          .select("id, event_type, note, created_at, from_user_id, to_user_id")
          .eq("conversation_id", conv.id)
          .order("created_at", { ascending: false })
          .limit(15),
      ]);
      if (cancelled) return;
      setMessages(((msgs as any[]) ?? []).reverse());
      setEvents((evts as any[]) ?? []);
      setLoadingMsgs(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [conv.id]);

  const elapsed = conv.assigned_at
    ? Math.floor((Date.now() - new Date(conv.assigned_at).getTime()) / 60000)
    : null;

  return (
    <div className="space-y-3">
      {paid && (
        <div className="p-3 rounded border-2 border-emerald-400/70 bg-emerald-500/15 animate-pulse">
          <div className="text-sm font-bold text-emerald-200 flex items-center gap-2">
            ✓ Cliente quitou a dívida no IXC
          </div>
          <div className="text-[11px] text-emerald-300/90 mt-0.5">
            Os títulos em atraso deste contrato sumiram. Encerre o atendimento como sucesso.
          </div>
        </div>
      )}
      {/* Cabeçalho cliente */}
      <div className="flex items-start gap-3 p-3 rounded border border-white/10 bg-slate-900/60">
        <div className="h-12 w-12 rounded-full bg-muted/50 flex items-center justify-center shrink-0">
          <User className="h-6 w-6 text-muted-foreground" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-sm uppercase truncate">
            {conv.client_name || "Sem nome"}
          </div>
          <div className="text-[11px] text-muted-foreground flex items-center gap-1">
            <Phone className="h-3 w-3" />
            {conv.phone}
          </div>
          {conv.ixc_contract_id && (
            <div className="text-[11px] text-muted-foreground mt-0.5">
              Contrato IXC: {conv.ixc_contract_id}
            </div>
          )}
        </div>
        <Badge
          variant="secondary"
          className={cn(
            "text-[10px]",
            conv.status === "aguardando"
              ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
              : conv.status === "aguardando_pagamento"
                ? "bg-cyan-500/15 text-cyan-200 border-cyan-500/30"
                : conv.status === "encerrada"
                  ? "bg-slate-500/20 text-slate-300 border-slate-500/30"
                  : "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
          )}
        >
          {conv.status === "aguardando"
            ? "Aguardando"
            : conv.status === "aguardando_pagamento"
              ? "Aguardando pagamento"
              : conv.status === "encerrada"
                ? "Encerrada"
                : "Em atendimento"}
        </Badge>
      </div>

      {/* Metadados negociação */}
      <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-300">
        <div className="p-2 rounded border border-white/10 bg-slate-900/40">
          <div className="text-[10px] text-muted-foreground">Operador atribuído</div>
          <div className="font-medium">
            {agentName ||
              (conv.assigned_to
                ? "—"
                : conv.status === "encerrada" &&
                  (conv.closing_note ?? "").startsWith("Encerramento automático")
                ? "Isabela (bot)"
                : "Sem operador")}
          </div>
        </div>
        <div className="p-2 rounded border border-white/10 bg-slate-900/40">
          <div className="text-[10px] text-muted-foreground flex items-center gap-1">
            <Clock className="h-3 w-3" /> Tempo
          </div>
          <div className="font-medium">
            {conv.status === "encerrada" && conv.closed_at
              ? `Encerrada ${new Date(conv.closed_at).toLocaleString("pt-BR")}`
              : conv.assigned_at
                ? `Em atendimento há ${elapsed} min`
                : `Na fila desde ${new Date(conv.created_at).toLocaleString("pt-BR")}`}
          </div>
        </div>
        {conv.status === "aguardando_pagamento" && (
          <div className="col-span-2 p-2 rounded border border-cyan-500/30 bg-cyan-500/5 text-cyan-200">
            PIX {conv.pix_sent_at ? `enviado em ${new Date(conv.pix_sent_at).toLocaleString("pt-BR")}` : "ainda não enviado"}
            {conv.payment_confirmed_at && " · ✓ pagamento confirmado"}
          </div>
        )}
        {conv.status === "encerrada" && (
          <div className="col-span-2 p-2 rounded border border-white/10 bg-slate-900/40">
            <div className="text-[10px] text-muted-foreground">Resultado</div>
            <div className="font-medium">
              {conv.outcome === "sucesso"
                ? "✓ Finalizado com sucesso"
                : conv.outcome === "sem_sucesso"
                  ? "✗ Finalizado sem sucesso"
                  : conv.outcome || "—"}
              {closedByName && (
                <span className="text-[10px] text-muted-foreground"> · por {closedByName}</span>
              )}
            </div>
            {conv.closing_note && (
              <div className="mt-1 text-[11px] italic text-slate-400">"{conv.closing_note}"</div>
            )}
          </div>
        )}
      </div>

      {/* Últimas mensagens */}
      <div>
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1 flex items-center gap-1">
          <MessageSquare className="h-3 w-3" /> Últimas mensagens
        </div>
        <div className="rounded border border-white/10 bg-[#02060f] p-2 space-y-1.5 max-h-72 md:max-h-96 overflow-y-auto">
          {loadingMsgs ? (
            <div className="h-16 rounded bg-muted/30 animate-pulse" />
          ) : messages.length === 0 ? (
            <div className="text-[11px] text-muted-foreground text-center py-3">
              Sem mensagens.
            </div>
          ) : (
            messages.map((m, idx) => {
              const out = m.direction === "outbound";
              const isImported = !!(m as any).imported_from;
              const prev = idx > 0 ? messages[idx - 1] : null;
              const showHistDivider = isImported && !(prev as any)?.imported_from;
              const showEndDivider = !isImported && (prev as any)?.imported_from;
              const bodyNorm = (m.body || "").trim().toLowerCase();
              const isPixClick =
                !out &&
                !isImported &&
                (/quero\s*receber\s*o?\s*pix/.test(bodyNorm) ||
                  /^(me\s*manda|envia|manda|enviar|mandar)\s*(o\s*)?pix/.test(bodyNorm) ||
                  /desbloque[ia].*pix/.test(bodyNorm) ||
                  /pix.*desbloque[ia]/.test(bodyNorm) ||
                  bodyNorm === "pix" ||
                  bodyNorm === "quero o pix" ||
                  bodyNorm === "quero pix");
              // Separador de dia — a conversa pode cruzar vários dias
              // (cliente responde só no próximo disparo). Sem o divisor, só
              // aparece HH:mm e não dá pra distinguir "agora" de "6 dias atrás".
              const curDayKey = new Date(m.created_at).toLocaleDateString("pt-BR", {
                timeZone: "America/Sao_Paulo",
              });
              const prevDayKey = prev
                ? new Date(prev.created_at).toLocaleDateString("pt-BR", {
                    timeZone: "America/Sao_Paulo",
                  })
                : null;
              const showDayDivider = !prev || curDayKey !== prevDayKey;
              const today = new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
              const yesterday = new Date(Date.now() - 86400000).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
              const dayLabel =
                curDayKey === today
                  ? "Hoje"
                  : curDayKey === yesterday
                  ? "Ontem"
                  : new Date(m.created_at).toLocaleDateString("pt-BR", {
                      timeZone: "America/Sao_Paulo",
                      weekday: "short",
                      day: "2-digit",
                      month: "2-digit",
                      year: "numeric",
                    });

              return (
                <div key={m.id}>
                  {showDayDivider && (
                    <div className="my-2 flex items-center gap-2 text-[9px] uppercase tracking-wider text-slate-400">
                      <div className="flex-1 border-t border-white/10" />
                      <span className="px-2 py-0.5 rounded-full bg-slate-800/60 border border-slate-700/60 text-slate-200 font-medium">
                        {dayLabel}
                      </span>
                      <div className="flex-1 border-t border-white/10" />
                    </div>
                  )}
                  {showHistDivider && (
                    <div className="my-2 flex items-center gap-2 text-[9px] uppercase tracking-wider text-slate-500">
                      <div className="flex-1 border-t border-white/10" />
                      <span>Histórico ({(m as any).imported_from === "retencao_final" ? "Cecília" : "bot K2Cob"})</span>
                      <div className="flex-1 border-t border-white/10" />
                    </div>
                  )}
                  {showEndDivider && (
                    <div className="my-2 flex items-center gap-2 text-[9px] uppercase tracking-wider text-cyan-400/80">
                      <div className="flex-1 border-t border-cyan-500/30" />
                      <span>Atendimento K2Cob</span>
                      <div className="flex-1 border-t border-cyan-500/30" />
                    </div>
                  )}

                  <div className={`flex ${out ? "justify-end" : "justify-start"}`}>
                    <div
                      className={cn(
                        "max-w-[78%] rounded-lg px-2 py-1 text-[11px] whitespace-pre-wrap break-words",
                        out
                          ? "bg-cyan-600/80 text-white"
                          : "bg-slate-800/80 text-slate-100 border border-slate-700/60",
                        isImported && "opacity-70",
                        isPixClick && "ring-1 ring-emerald-400/60 bg-emerald-900/30 border-emerald-500/40",
                      )}
                    >
                      {isPixClick && (
                        <div className="mb-1 inline-flex items-center gap-1 rounded-sm bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-emerald-300">
                          ✓ Cliente aceitou — pediu o PIX
                        </div>
                      )}
                      {m.body || <em className="opacity-70">[mídia]</em>}
                      <div
                        className={cn(
                          "mt-0.5 flex items-center gap-1 text-[9px]",
                          out ? "text-cyan-100/80" : "text-slate-400",
                        )}
                      >
                        <span>
                          {new Date(m.created_at).toLocaleTimeString("pt-BR", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        {out && !isImported && (
                          <WhatsAppStatusTicks status={m.wa_status} sentAt={m.created_at} failedReason={(m as any).error_detail} />
                        )}
                      </div>
                    </div>
                  </div>
                  {isPixClick && (
                    <div className="my-2 flex items-center gap-2 text-[9px] uppercase tracking-wider text-emerald-400/80">
                      <div className="flex-1 border-t border-emerald-500/30" />
                      <span>PIX enviado automaticamente após o aceite</span>
                      <div className="flex-1 border-t border-emerald-500/30" />
                    </div>
                  )}
                </div>
              );
            })
          )}
          <div ref={msgsEndRef} />
        </div>
      </div>

      {/* Histórico de eventos */}
      {events.length > 0 && (
        <div>
          <div className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1">
            Histórico
          </div>
          <ul className="rounded border border-white/10 bg-slate-900/40 divide-y divide-white/5 max-h-32 overflow-y-auto">
            {events.map((e) => (
              <li key={e.id} className="px-2 py-1 text-[11px]">
                <span className="text-cyan-300">{e.event_type}</span>{" "}
                <span className="text-muted-foreground">
                  · {new Date(e.created_at).toLocaleString("pt-BR")}
                </span>
                {e.note && (
                  <div className="text-[10px] text-slate-400 italic mt-0.5">"{e.note}"</div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Ações */}
      {canAct && (
        <SupervisorActionButtons
          conv={conv}
          onTransfer={() => setTransferOpen(true)}
          onClose={() => setCloseOpen(true)}
          onActed={onActed}
        />
      )}

      <SupervisorCloseDialog
        open={closeOpen}
        onOpenChange={setCloseOpen}
        conversation={conv}
        onDone={onActed}
      />
      <SupervisorTransferDialog
        open={transferOpen}
        onOpenChange={setTransferOpen}
        conversationId={conv.id}
        agents={agents}
        onDone={onActed}
      />
    </div>
  );
}

/* ============ Diálogos de ação ============ */

function SupervisorActionButtons({
  conv,
  onTransfer,
  onClose,
  onActed,
}: {
  conv: ConvRow;
  onTransfer: () => void;
  onClose: () => void;
  onActed: () => void;
}) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);

  const isMine = !!user?.id && conv.assigned_to === user.id;
  const isUnassigned = !conv.assigned_to || conv.status === "aguardando";

  async function claim() {
    if (!user?.id) return;
    setBusy(true);
    try {
      if (isUnassigned) {
        const { data, error } = await supabase.rpc("k2cob_claim" as any, {
          _conversation_id: conv.id,
        });
        if (error || !data) {
          toast.error("Falha ao atender.");
          return;
        }
      } else {
        // Já está atribuída a outro agente — reatribui para mim (supervisor assume).
        const { error } = await supabase.rpc("k2cob_transfer" as any, {
          _conversation_id: conv.id,
          _to_user_id: user.id,
          _note: "Supervisor assumiu o atendimento.",
        });
        if (error) {
          toast.error("Falha ao assumir.");
          return;
        }
      }
      toast.success(isUnassigned ? "Atendimento assumido." : "Você assumiu este atendimento.");
      onActed();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap gap-2 pt-1">
      {!isMine && (
        <Button
          onClick={claim}
          disabled={busy}
          className="flex-1 min-w-[120px] bg-emerald-500 hover:bg-emerald-600 text-white"
        >
          {busy ? (
            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
          ) : (
            <Headset className="h-4 w-4 mr-2" />
          )}
          {isUnassigned ? "Atender" : "Assumir"}
        </Button>
      )}
      <Button
        onClick={onTransfer}
        variant="outline"
        className="flex-1 min-w-[120px] bg-slate-900 border-white/10 hover:bg-slate-800 text-slate-100"
      >
        <ArrowRightLeft className="h-4 w-4 mr-2" />
        Transferir
      </Button>
      <Button
        onClick={onClose}
        className="flex-1 min-w-[120px] bg-rose-500 hover:bg-rose-600 text-white"
      >
        <XCircle className="h-4 w-4 mr-2" />
        Encerrar
      </Button>
    </div>
  );
}


function SupervisorCloseDialog({
  open,
  onOpenChange,
  conversation,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  conversation: ConvRow;
  onDone: () => void;
}) {
  const pixPending = !!conversation.pix_sent_at && !conversation.payment_confirmed_at;
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<"aguardando_pagamento" | "sucesso" | "sem_sucesso">(
    pixPending ? "aguardando_pagamento" : "sucesso",
  );

  useEffect(() => {
    if (open) setOutcome(pixPending ? "aguardando_pagamento" : "sucesso");
  }, [open, pixPending]);

  const submit = async () => {
    setBusy(true);
    const { error } = await supabase.rpc("k2cob_close" as any, {
      _conversation_id: conversation.id,
      _note: note.trim() || null,
      _outcome: outcome,
    });
    setBusy(false);
    if (error) return toast.error("Falha ao encerrar atendimento.");
    toast.success(
      outcome === "aguardando_pagamento"
        ? "Marcado como aguardando pagamento."
        : "Atendimento encerrado.",
    );
    setNote("");
    onOpenChange(false);
    onDone();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-slate-950 border-white/10 text-slate-100">
        <DialogHeader>
          <DialogTitle>Encerrar atendimento</DialogTitle>
          <DialogDescription>
            Selecione o resultado e adicione uma observação opcional.
          </DialogDescription>
        </DialogHeader>

        {pixPending && (
          <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
            PIX enviado e pagamento ainda não confirmado — recomendamos manter como
            <strong> aguardando pagamento</strong>.
          </div>
        )}

        <div className="space-y-1.5">
          <label className="text-xs text-slate-300">Resultado do atendimento</label>
          <Select value={outcome} onValueChange={(v) => setOutcome(v as any)}>
            <SelectTrigger className="bg-slate-900 border-white/10 text-slate-100">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-slate-900 border-white/10 text-slate-100">
              <SelectItem value="aguardando_pagamento">Aguardando pagamento</SelectItem>
              <SelectItem value="sucesso">Finalizado com sucesso</SelectItem>
              <SelectItem value="sem_sucesso">Finalizado sem sucesso</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Observação (opcional)"
          rows={3}
          maxLength={500}
          className="bg-slate-900 border-white/10 text-slate-100 placeholder:text-slate-500"
        />

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={busy}
            className="bg-slate-900 border-white/10 text-slate-100 hover:bg-slate-800 hover:text-white"
          >
            Cancelar
          </Button>
          <Button
            onClick={submit}
            disabled={busy}
            className={cn(
              "text-white",
              outcome === "aguardando_pagamento"
                ? "bg-amber-500 hover:bg-amber-600"
                : outcome === "sucesso"
                  ? "bg-emerald-500 hover:bg-emerald-600"
                  : "bg-rose-500 hover:bg-rose-600",
            )}
          >
            {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            {outcome === "aguardando_pagamento" ? "Marcar aguardando pagamento" : "Encerrar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SupervisorTransferDialog({
  open,
  onOpenChange,
  conversationId,
  agents,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  conversationId: string;
  agents: { user_id: string; name: string }[];
  onDone: () => void;
}) {
  const [mode, setMode] = useState<"fila" | "agente">("fila");
  const [agentId, setAgentId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      setMode("fila");
      setAgentId(null);
      setNote("");
    }
  }, [open]);

  const submit = async () => {
    if (mode === "agente" && !agentId) {
      toast.error("Selecione um agente.");
      return;
    }
    setBusy(true);
    const { error } = await supabase.rpc("k2cob_transfer" as any, {
      _conversation_id: conversationId,
      _to_user_id: mode === "agente" ? agentId : null,
      _note: note.trim() || null,
    });
    setBusy(false);
    if (error) return toast.error("Falha ao transferir.");
    toast.success(mode === "agente" ? "Transferido para o agente." : "Devolvido à fila.");
    onOpenChange(false);
    onDone();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-slate-950 border-white/10 text-slate-100">
        <DialogHeader>
          <DialogTitle>Transferir atendimento (supervisor)</DialogTitle>
          <DialogDescription>
            Devolva a conversa à fila ou escolha um agente online para receber.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex gap-2">
            <button
              onClick={() => setMode("fila")}
              className={cn(
                "flex-1 text-sm py-2 rounded border",
                mode === "fila"
                  ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
                  : "border-border/40 text-muted-foreground hover:text-foreground",
              )}
            >
              Devolver à fila
            </button>
            <button
              onClick={() => setMode("agente")}
              className={cn(
                "flex-1 text-sm py-2 rounded border",
                mode === "agente"
                  ? "bg-cyan-500/15 text-cyan-300 border-cyan-500/40"
                  : "border-border/40 text-muted-foreground hover:text-foreground",
              )}
            >
              Transferir para agente
            </button>
          </div>

          {mode === "agente" && (
            <div className="space-y-1.5">
              <label className="text-xs text-muted-foreground">
                Agente online ({agents.length} disponíveis)
              </label>
              <Select value={agentId ?? ""} onValueChange={setAgentId}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione um agente…" />
                </SelectTrigger>
                <SelectContent>
                  {agents.length === 0 ? (
                    <div className="px-3 py-2 text-xs text-muted-foreground">
                      Nenhum agente online.
                    </div>
                  ) : (
                    agents.map((a) => (
                      <SelectItem key={a.user_id} value={a.user_id}>
                        {a.name}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs text-muted-foreground">Observação (opcional)</label>
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Motivo da transferência, contexto…"
              rows={3}
              className="bg-slate-900 border-white/10 text-slate-100 placeholder:text-slate-500"
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={busy}
            className="bg-slate-900 border-white/10 text-slate-100 hover:bg-slate-800 hover:text-white"
          >
            Cancelar
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Confirmar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
