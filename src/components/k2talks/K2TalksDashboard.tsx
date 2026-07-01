import { useEffect, useMemo, useState, useCallback } from "react";
import {
  Send,
  ShieldAlert,
  Ban,
  Gauge,
  XCircle,
  UserMinus,
  Loader2,
  TrendingUp,
  RefreshCw,
  FileText,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  BarChart,
  Bar,
  Legend,
} from "recharts";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { KpiCard } from "@/components/crm/KpiCard";
import { supabase } from "@/integrations/supabase/client";

type TplOutreach = { bucket_key: string | null; dias_atraso_at_send: number | null };

function pickK2cobTemplate(bucket: string | null, dias: number | null): string {
  const d = dias ?? 0;
  switch (bucket) {
    case "atr_ate_7":
      return d <= 3 ? "k2cob_lembrete_suave_d2" : "k2cob_aviso_corte_d6";
    case "atr_7_10":
      return "k2cob_corte_d7";
    case "bloq_11_20":
      return "k2cob_reengajamento_d11";
    case "bloq_21_30":
      return "k2cob_retencao_d21";
    case "bloq_31_60":
      return "k2cob_retencao_d31_novo / k2cob_perdao_d31_fiel";
    case "bloq_mais_60":
      return "k2cob_retencao_d61_novo / k2cob_perdao_d61_fiel";
    default:
      return bucket ? `bucket:${bucket}` : "desconhecido";
  }
}

type Row = {
  id: number;
  phone: string;
  queue_key: string | null;
  function_name: string | null;
  status: string;
  reason: string | null;
  sent_at: string;
};

const RANGES = [
  { value: "today", label: "Hoje", hours: 24 },
  { value: "24h", label: "Últimas 24h", hours: 24 },
  { value: "7d", label: "Últimos 7 dias", hours: 24 * 7 },
  { value: "30d", label: "Últimos 30 dias", hours: 24 * 30 },
];


const REASON_LABEL: Record<string, string> = {
  blacklist: "Blacklist",
  optout: "Opt-out",
  throttle: "Throttle",
  invalid_phone: "Telefone inválido",
  meta_error: "Erro Meta/WhatsApp",
};

const REASON_COLOR: Record<string, string> = {
  blacklist: "#ef4444",
  optout: "#f59e0b",
  throttle: "#06b6d4",
  invalid_phone: "#a855f7",
  meta_error: "#ef4444",
};

export function K2TalksDashboard() {
  const [range, setRange] = useState("today");
  const [rows, setRows] = useState<Row[]>([]);
  const [optouts, setOptouts] = useState<{ created_at: string }[]>([]);
  const [templatesCount, setTemplatesCount] = useState(0);
  const [templatesBreakdown, setTemplatesBreakdown] = useState<{ template: string; count: number }[]>([]);
  const [templatesModalOpen, setTemplatesModalOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let cancel = false;
    (async () => {
      setLoading(true);
      const r = RANGES.find((x) => x.value === range)!;
      // "Hoje" = desde 00:00 do dia atual (local). Demais ranges = janela rolante.
      const since =
        range === "today"
          ? new Date(new Date().setHours(0, 0, 0, 0)).toISOString()
          : new Date(Date.now() - r.hours * 3600 * 1000).toISOString();

      // PostgREST limita 1000 linhas/request — paginamos em chunks de 1000.
      const PAGE = 1000;
      const fetchAll = async (
        build: (from: number, to: number) => any,
      ): Promise<{ data: any[] }> => {
        const all: any[] = [];
        for (let from = 0; from < 50000; from += PAGE) {
          const to = from + PAGE - 1;
          const { data, error } = await build(from, to);
          if (error) {
            console.error("[K2TalksDashboard] paginação", error);
            break;
          }
          const chunk = (data as any[]) ?? [];
          all.push(...chunk);
          if (chunk.length < PAGE) break;
        }
        return { data: all };
      };

      const [logRes, optRes, k2cobMsgsRes, waMsgsRes, k2cobTplRes, waTplRes, renovTplRes] = await Promise.all([
        // Compliance log (motivos de bloqueio)
        fetchAll((from, to) =>
          supabase
            .from("crm_outbound_log" as any)
            .select("id,phone,queue_key,function_name,status,reason,sent_at")
            .gte("sent_at", since)
            .order("sent_at", { ascending: false })
            .range(from, to),
        ),
        supabase
          .from("crm_optout" as any)
          .select("created_at")
          .gte("created_at", since),
        // K2Cob outbound real
        fetchAll((from, to) =>
          supabase
            .from("k2cob_messages" as any)
            .select("id, wa_status, created_at, conversation:k2cob_conversations(phone)")
            .eq("direction", "outbound")
            .gte("created_at", since)
            .order("created_at", { ascending: false })
            .range(from, to),
        ),
        // CRM/Retenção/Bot outbound real
        fetchAll((from, to) =>
          supabase
            .from("whatsapp_messages" as any)
            .select("id, status, created_at, conversation:whatsapp_conversations(phone, queue_key)")
            .in("role", ["assistant", "bot", "system"])
            .gte("created_at", since)
            .order("created_at", { ascending: false })
            .range(from, to),
        ),
        // Templates Meta K2Cob — disparos com custo/limite diário
        fetchAll((from, to) =>
          supabase
            .from("k2cob_outreach" as any)
            .select("id, sent_at, bucket_key, dias_atraso_at_send")
            .gte("sent_at", since)
            .order("sent_at", { ascending: false })
            .range(from, to),
        ),
        // Templates Meta CRM/Retenção (whatsapp_outreach)
        fetchAll((from, to) =>
          supabase
            .from("whatsapp_outreach" as any)
            .select("id, sent_at, phone, status")
            .eq("status", "success")
            .gte("sent_at", since)
            .order("sent_at", { ascending: false })
            .range(from, to),
        ),
        // Templates Meta Renovação IA (renovacao_outreach)
        fetchAll((from, to) =>
          supabase
            .from("renovacao_outreach" as any)
            .select("id, sent_at, phone, status, template_name")
            .in("status", ["sent", "delivered", "read", "replied"])
            .gte("sent_at", since)
            .order("sent_at", { ascending: false })
            .range(from, to),
        ),
      ]);


      if (cancel) return;

      const merged: Row[] = [];
      let seq = 1;

      // crm_outbound_log (mantém para motivos/bloqueios)
      ((logRes.data as any[]) ?? []).forEach((r: any) => {
        merged.push({
          id: r.id ?? seq++,
          phone: r.phone,
          queue_key: r.queue_key,
          function_name: r.function_name,
          status: r.status,
          reason: r.reason,
          sent_at: r.sent_at,
        });
      });

      // K2Cob
      ((k2cobMsgsRes.data as any[]) ?? []).forEach((m: any) => {
        const wa = (m.wa_status || "").toLowerCase();
        let status: string = "sent";
        if (wa === "failed") status = "failed";
        else if (wa === "sent" || wa === "delivered" || wa === "read" || wa === "") status = "sent";
        merged.push({
          id: seq++,
          phone: m.conversation?.phone ?? "",
          queue_key: "k2cob",
          function_name: "k2cob-send",
          status,
          reason: status === "failed" ? "meta_error" : null,
          sent_at: m.created_at,
        });
      });

      // CRM / Retenção / Bot (whatsapp_messages)
      ((waMsgsRes.data as any[]) ?? []).forEach((m: any) => {
        const s = (m.status || "").toLowerCase();
        let status: string = "sent";
        if (s === "failed") status = "failed";
        else if (s === "sent" || s === "delivered" || s === "read" || s === "") status = "sent";
        merged.push({
          id: seq++,
          phone: m.conversation?.phone ?? "",
          queue_key: m.conversation?.queue_key ?? "crm",
          function_name: "whatsapp-send",
          status,
          reason: status === "failed" ? "meta_error" : null,
          sent_at: m.created_at,
        });
      });

      // Templates Meta — K2Cob (entram nos gráficos como queue=k2cob, function=template-meta)
      const k2cobTpls = (k2cobTplRes.data as any[]) ?? [];
      k2cobTpls.forEach((t: any) => {
        merged.push({
          id: seq++,
          phone: "",
          queue_key: "k2cob",
          function_name: "template-meta",
          status: "sent",
          reason: null,
          sent_at: t.sent_at,
        });
      });

      // Templates Meta — CRM/Retenção (whatsapp_outreach)
      const waTpls = (waTplRes.data as any[]) ?? [];
      waTpls.forEach((t: any) => {
        merged.push({
          id: seq++,
          phone: t.phone ?? "",
          queue_key: "crm",
          function_name: "template-meta",
          status: "sent",
          reason: null,
          sent_at: t.sent_at,
        });
      });

      // Templates Meta — Renovação IA (renovacao_outreach)
      const renovTpls = (renovTplRes.data as any[]) ?? [];
      renovTpls.forEach((t: any) => {
        merged.push({
          id: seq++,
          phone: t.phone ?? "",
          queue_key: "renov_ia",
          function_name: "template-meta",
          status: "sent",
          reason: null,
          sent_at: t.sent_at,
        });
      });

      setRows(merged);
      setOptouts(((optRes.data as any) ?? []) as { created_at: string }[]);
      setTemplatesCount(k2cobTpls.length + waTpls.length + renovTpls.length);

      // Distribuição por template (deriva do bucket_key + dias_atraso_at_send)
      const tplMap = new Map<string, number>();
      k2cobTpls.forEach((t: any) => {
        const name = pickK2cobTemplate(t.bucket_key ?? null, t.dias_atraso_at_send ?? null);
        tplMap.set(name, (tplMap.get(name) ?? 0) + 1);
      });
      if (waTpls.length > 0) {
        tplMap.set("crm/retenção (whatsapp_outreach)", (tplMap.get("crm/retenção (whatsapp_outreach)") ?? 0) + waTpls.length);
      }
      renovTpls.forEach((t: any) => {
        const name = t.template_name || "renovacao (sem nome)";
        tplMap.set(name, (tplMap.get(name) ?? 0) + 1);
      });
      const breakdown = Array.from(tplMap.entries())
        .map(([template, count]) => ({ template, count }))
        .sort((a, b) => b.count - a.count);
      setTemplatesBreakdown(breakdown);
      setLoading(false);
    })();
    return () => {
      cancel = true;
    };
  }, [range, refreshKey]);

  const stats = useMemo(() => {
    const sent = rows.filter((r) => r.status === "sent").length;
    const blocked = rows.filter((r) => r.status === "blocked").length;
    const failed = rows.filter((r) => r.status === "failed").length;
    const total = rows.length;
    const blacklist = rows.filter((r) => r.reason === "blacklist").length;
    const optoutBlock = rows.filter((r) => r.reason === "optout").length;
    const throttle = rows.filter((r) => r.reason === "throttle").length;
    const uniquePhones = new Set(rows.map((r) => r.phone)).size;
    const successRate = total > 0 ? Math.round((sent / total) * 100) : 100;
    return {
      sent,
      blocked,
      failed,
      total,
      blacklist,
      optoutBlock,
      throttle,
      uniquePhones,
      successRate,
      newOptouts: optouts.length,
    };
  }, [rows, optouts]);

  const series = useMemo(() => {
    const r = RANGES.find((x) => x.value === range)!;
    const bucketHours = r.hours <= 24 ? 1 : 24;
    const buckets = new Map<string, { t: string; enviadas: number; bloqueadas: number; falhas: number; templates: number }>();
    // Bucketiza no fuso America/Sao_Paulo (UTC-3, sem DST) para o gráfico
    // refletir o horário local de Brasília em vez de UTC.
    const TZ = "America/Sao_Paulo";
    const fmtKey = (d: Date) => {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: TZ,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        hour12: false,
      }).formatToParts(d);
      const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
      const y = get("year");
      const mo = get("month");
      const da = get("day");
      const h = (get("hour") === "24" ? "00" : get("hour")).padStart(2, "0");
      return bucketHours === 1 ? `${y}-${mo}-${da} ${h}` : `${y}-${mo}-${da}`;
    };
    const now = Date.now();
    for (let i = r.hours / bucketHours - 1; i >= 0; i--) {
      const d = new Date(now - i * bucketHours * 3600 * 1000);
      const k = fmtKey(d);
      buckets.set(k, { t: k, enviadas: 0, bloqueadas: 0, falhas: 0, templates: 0 });
    }
    for (const row of rows) {
      const k = fmtKey(new Date(row.sent_at));
      const b = buckets.get(k);
      if (!b) continue;
      if (row.function_name === "template-meta") b.templates++;
      else if (row.status === "sent") b.enviadas++;
      else if (row.status === "blocked") b.bloqueadas++;
      else if (row.status === "failed") b.falhas++;
    }
    return Array.from(buckets.values()).map((b) => ({
      ...b,
      label:
        bucketHours === 1
          ? b.t.slice(11, 13) + "h"
          : b.t.slice(5).replace("-", "/"),
    }));
  }, [rows, range]);

  const byQueue = useMemo(() => {
    const map = new Map<string, { queue: string; enviadas: number; bloqueadas: number; falhas: number; templates: number }>();
    for (const r of rows) {
      const k = r.queue_key || "—";
      const cur = map.get(k) || { queue: k, enviadas: 0, bloqueadas: 0, falhas: 0, templates: 0 };
      if (r.function_name === "template-meta") cur.templates++;
      else if (r.status === "sent") cur.enviadas++;
      else if (r.status === "blocked") cur.bloqueadas++;
      else if (r.status === "failed") cur.falhas++;
      map.set(k, cur);
    }
    return Array.from(map.values()).sort(
      (a, b) => b.enviadas + b.bloqueadas + b.falhas + b.templates - (a.enviadas + a.bloqueadas + a.falhas + a.templates),
    );
  }, [rows]);

  const reasonsBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of rows) {
      if (!r.reason) continue;
      map.set(r.reason, (map.get(r.reason) || 0) + 1);
    }
    return Array.from(map.entries())
      .map(([reason, count]) => ({ reason, count, label: REASON_LABEL[reason] || reason }))
      .sort((a, b) => b.count - a.count);
  }, [rows]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin mr-2" />
        Carregando métricas...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-cyan-400" />
            Visão geral — disparos e compliance
          </h2>
          <p className="text-xs text-muted-foreground">
            Métricas consolidadas de todas as filas (K2Cob, Retenção, Renovação...).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setRefreshKey((k) => k + 1)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            title="Atualizar dados"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Atualizar
          </button>
          <Select value={range} onValueChange={setRange}>
            <SelectTrigger className="w-[180px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RANGES.map((r) => (
                <SelectItem key={r.value} value={r.value}>
                  {r.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
        <KpiCard
          label="Enviadas (todas)"
          value={stats.sent}
          icon={Send}
          tone="success"
        />
        <button
          type="button"
          onClick={() => setTemplatesModalOpen(true)}
          className="text-left focus:outline-none focus:ring-2 focus:ring-cyan-500/40 rounded-2xl"
          title="Ver distribuição por template"
        >
          <KpiCard
            label="Templates Meta"
            value={templatesCount}
            icon={FileText}
            tone="info"
            description="Clique para ver por template"
          />
        </button>
        <KpiCard
          label="Taxa de sucesso"
          value={`${stats.successRate}%`}
          icon={Gauge}
          tone={stats.successRate >= 90 ? "success" : stats.successRate >= 70 ? "warning" : "danger"}
        />
        <KpiCard label="Bloqueadas" value={stats.blocked} icon={ShieldAlert} tone="warning" />
        <KpiCard label="Falhas Meta" value={stats.failed} icon={XCircle} tone="danger" />
        <KpiCard label="Números únicos" value={stats.uniquePhones} icon={Send} tone="info" />
        <KpiCard
          label="Novos opt-outs"
          value={stats.newOptouts}
          icon={UserMinus}
          tone={stats.newOptouts > 0 ? "warning" : "neutral"}
        />
      </div>

      <Card className="p-4 bg-slate-900/40 border-slate-800">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold">Disparos ao longo do tempo</h3>
          <Badge variant="outline" className="text-[10px]">
            {range === "24h" ? "Por hora" : "Por dia"}
          </Badge>
        </div>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="gSent" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" stopOpacity={0.5} />
                  <stop offset="100%" stopColor="#10b981" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="gBlocked" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#f59e0b" stopOpacity={0.4} />
                  <stop offset="100%" stopColor="#f59e0b" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="gFailed" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ef4444" stopOpacity={0.4} />
                  <stop offset="100%" stopColor="#ef4444" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="gTpl" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#06b6d4" stopOpacity={0.5} />
                  <stop offset="100%" stopColor="#06b6d4" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
              <XAxis dataKey="label" stroke="#64748b" fontSize={11} />
              <YAxis stroke="#64748b" fontSize={11} allowDecimals={false} />
              <Tooltip
                contentStyle={{
                  background: "#0f172a",
                  border: "1px solid #334155",
                  borderRadius: 8,
                  fontSize: 12,
                }}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Area type="monotone" dataKey="enviadas" stroke="#10b981" fill="url(#gSent)" />
              <Area type="monotone" dataKey="templates" name="templates meta" stroke="#06b6d4" fill="url(#gTpl)" />
              <Area type="monotone" dataKey="bloqueadas" stroke="#f59e0b" fill="url(#gBlocked)" />
              <Area type="monotone" dataKey="falhas" stroke="#ef4444" fill="url(#gFailed)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4 bg-slate-900/40 border-slate-800">
          <h3 className="text-sm font-semibold mb-3">Por fila</h3>
          {byQueue.length === 0 ? (
            <div className="text-xs text-muted-foreground py-8 text-center">Sem dados no período.</div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byQueue}>
                  <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
                  <XAxis dataKey="queue" stroke="#64748b" fontSize={11} />
                  <YAxis stroke="#64748b" fontSize={11} allowDecimals={false} />
                  <Tooltip
                    cursor={{ fill: "rgba(148,163,184,0.08)" }}
                    contentStyle={{
                      background: "#0f172a",
                      border: "1px solid #334155",
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="enviadas" stackId="a" fill="#10b981" />
                  <Bar dataKey="templates" name="templates meta" stackId="a" fill="#06b6d4" />
                  <Bar dataKey="bloqueadas" stackId="a" fill="#f59e0b" />
                  <Bar dataKey="falhas" stackId="a" fill="#ef4444" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card className="p-4 bg-slate-900/40 border-slate-800">
          <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
            <Ban className="h-4 w-4 text-amber-400" />
            Motivos de bloqueio
          </h3>
          {reasonsBreakdown.length === 0 ? (
            <div className="text-xs text-muted-foreground py-8 text-center">
              Nenhum bloqueio no período — compliance limpo.
            </div>
          ) : (
            <ul className="space-y-2">
              {reasonsBreakdown.map((r) => {
                const pct = stats.blocked > 0 ? Math.round((r.count / stats.blocked) * 100) : 0;
                return (
                  <li key={r.reason} className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ background: REASON_COLOR[r.reason] || "#64748b" }}
                      />
                      <span className="text-sm truncate text-slate-100">{r.label}</span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="w-24 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full"
                          style={{
                            width: `${pct}%`,
                            background: REASON_COLOR[r.reason] || "#64748b",
                          }}
                        />
                      </div>
                      <span className="text-xs font-medium tabular-nums w-12 text-right text-slate-100">
                        {r.count}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <Dialog open={templatesModalOpen} onOpenChange={setTemplatesModalOpen}>
        <DialogContent className="max-w-lg bg-slate-900 border-slate-800 text-slate-100">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-100">
              <FileText className="h-4 w-4 text-cyan-400" />
              Templates Meta — distribuição
            </DialogTitle>
            <DialogDescription className="text-slate-400">
              Total {templatesCount} envios no período selecionado. Distribuição derivada de
              <span className="font-mono text-slate-300"> bucket_key + dias_atraso_at_send</span> em <span className="font-mono text-slate-300">k2cob_outreach</span>.
            </DialogDescription>
          </DialogHeader>
          {templatesBreakdown.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">Sem envios no período.</p>
          ) : (
            <ul className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
              {templatesBreakdown.map((r) => {
                const pct = templatesCount > 0 ? Math.round((r.count / templatesCount) * 100) : 0;
                return (
                  <li key={r.template} className="rounded-lg border border-white/10 bg-slate-900/40 px-3 py-2">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-mono text-slate-200 truncate" title={r.template}>
                        {r.template}
                      </span>
                      <span className="text-xs tabular-nums text-slate-100 font-semibold">
                        {r.count} <span className="text-slate-400 font-normal">({pct}%)</span>
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full rounded bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-cyan-500/70"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
