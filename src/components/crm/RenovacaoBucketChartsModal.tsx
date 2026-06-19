import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Loader2, Package, CalendarClock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { RenovacaoBucket } from "@/hooks/useRenovacaoContratos";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  Legend,
} from "recharts";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  bucket: RenovacaoBucket | null;
}

const BUCKET_META: Record<RenovacaoBucket, { label: string; sub: string; color: string }> = {
  vencido:        { label: "Vencidos",       sub: "Contratos já vencidos",        color: "#f87171" },
  vence_30d:      { label: "Vence em 30 dias", sub: "Urgência alta",              color: "#fdba74" },
  vence_60d:      { label: "Vence em 60 dias", sub: "Janela ideal de renovação", color: "#fde047" },
  vence_90d:      { label: "Vence em 90 dias", sub: "Preparar abordagem",        color: "#7dd3fc" },
  acima_90d:      { label: "Acima de 90 dias", sub: "Sem urgência",              color: "#6ee7b7" },
  sem_vencimento: { label: "Sem vencimento",  sub: "Sem data definida",          color: "#94a3b8" },
};

interface Row {
  id: string;
  plano_nome: string | null;
  valor_mensal: number | null;
  dias_para_vencer: number | null;
}

function rangeForBucket(b: RenovacaoBucket): (d: number | null) => string {
  if (b === "vencido") {
    return (d) => {
      if (d == null) return "—";
      const v = Math.abs(d);
      if (v <= 7) return "0-7 dias";
      if (v <= 30) return "8-30 dias";
      if (v <= 60) return "31-60 dias";
      if (v <= 90) return "61-90 dias";
      return "+90 dias";
    };
  }
  if (b === "vence_30d") return (d) => (d == null ? "—" : d <= 7 ? "0-7 dias" : d <= 14 ? "8-14 dias" : d <= 21 ? "15-21 dias" : "22-30 dias");
  if (b === "vence_60d") return (d) => (d == null ? "—" : d <= 35 ? "31-35" : d <= 45 ? "36-45" : d <= 55 ? "46-55" : "56-60");
  if (b === "vence_90d") return (d) => (d == null ? "—" : d <= 70 ? "61-70" : d <= 80 ? "71-80" : "81-90");
  if (b === "acima_90d") return (d) => (d == null ? "—" : d <= 120 ? "91-120" : d <= 180 ? "121-180" : d <= 365 ? "181-365" : "+365");
  return () => "Sem data";
}

export function RenovacaoBucketChartsModal({ open, onOpenChange, bucket }: Props) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !bucket) return;
    let mounted = true;
    setLoading(true);
    (async () => {
      const all: Row[] = [];
      const pageSize = 1000;
      let from = 0;
      // paginação até trazer tudo do bucket
      while (true) {
        const { data, error } = await supabase
          .from("contratos_renovacao")
          .select("id,plano_nome,valor_mensal,dias_para_vencer")
          .eq("bucket_vencimento", bucket)
          .range(from, from + pageSize - 1);
        if (error || !data || data.length === 0) break;
        all.push(...(data as Row[]));
        if (data.length < pageSize) break;
        from += pageSize;
        if (from > 20000) break; // safety
      }
      if (mounted) {
        setRows(all);
        setLoading(false);
      }
    })();
    return () => { mounted = false; };
  }, [open, bucket]);

  const meta = bucket ? BUCKET_META[bucket] : null;

  const porPlano = useMemo(() => {
    const map = new Map<string, { plano: string; clientes: number; mrr: number }>();
    rows.forEach((r) => {
      const k = (r.plano_nome || "Sem plano").trim();
      const cur = map.get(k) ?? { plano: k, clientes: 0, mrr: 0 };
      cur.clientes += 1;
      cur.mrr += Number(r.valor_mensal ?? 0);
      map.set(k, cur);
    });
    return Array.from(map.values()).sort((a, b) => b.clientes - a.clientes).slice(0, 12);
  }, [rows]);

  const porPrazo = useMemo(() => {
    if (!bucket) return [];
    const fn = rangeForBucket(bucket);
    const map = new Map<string, { faixa: string; clientes: number }>();
    rows.forEach((r) => {
      const k = fn(r.dias_para_vencer);
      const cur = map.get(k) ?? { faixa: k, clientes: 0 };
      cur.clientes += 1;
      map.set(k, cur);
    });
    // ordena por nome da faixa (mantém numérica quando possível)
    return Array.from(map.values()).sort((a, b) => {
      const na = parseInt(a.faixa); const nb = parseInt(b.faixa);
      if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
      return a.faixa.localeCompare(b.faixa);
    });
  }, [rows, bucket]);

  const totalMrr = useMemo(() => rows.reduce((s, r) => s + Number(r.valor_mensal ?? 0), 0), [rows]);

  const PIE_COLORS = ["#06b6d4", "#22c55e", "#eab308", "#f97316", "#ec4899", "#a855f7", "#3b82f6", "#14b8a6", "#f43f5e", "#84cc16", "#8b5cf6", "#0ea5e9"];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl crm-scope bg-[#02060f] border-white/10 text-slate-100">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            <span className="h-3 w-3 rounded-full" style={{ backgroundColor: meta?.color }} />
            {meta?.label ?? "Compartimento"}
            <Badge variant="secondary" className="text-[10px] uppercase">{rows.length.toLocaleString("pt-BR")} contratos</Badge>
            {totalMrr > 0 && (
              <Badge variant="outline" className="text-[10px] border-emerald-500/40 text-emerald-300">
                MRR R$ {totalMrr.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}
              </Badge>
            )}
          </DialogTitle>
          <DialogDescription className="text-slate-400">
            {meta?.sub} — distribuição dos clientes por plano e por tempo até vencimento.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-20 text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin mr-2" />
            Carregando contratos...
          </div>
        ) : rows.length === 0 ? (
          <div className="py-12 text-center text-slate-400">Nenhum contrato neste compartimento.</div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <div className="flex items-center gap-2 mb-3">
                <Package className="h-4 w-4 text-cyan-400" />
                <h4 className="text-sm font-semibold">Clientes por plano</h4>
                <span className="text-[10px] text-slate-500 ml-auto">Top {porPlano.length}</span>
              </div>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={porPlano} layout="vertical" margin={{ left: 8, right: 16, top: 4, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis type="number" stroke="#64748b" fontSize={11} />
                    <YAxis type="category" dataKey="plano" stroke="#cbd5e1" fontSize={11} width={140} tick={{ fill: "#cbd5e1" }} />
                    <Tooltip
                      contentStyle={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 8, fontSize: 12 }}
                      formatter={(v: any, _n, p: any) => [`${v} clientes · R$ ${Number(p.payload.mrr).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} MRR`, p.payload.plano]}
                    />
                    <Bar dataKey="clientes" fill={meta?.color ?? "#06b6d4"} radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <div className="flex items-center gap-2 mb-3">
                <CalendarClock className="h-4 w-4 text-amber-400" />
                <h4 className="text-sm font-semibold">Clientes por tempo de vencimento</h4>
              </div>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={porPrazo}
                      dataKey="clientes"
                      nameKey="faixa"
                      cx="50%"
                      cy="50%"
                      outerRadius={95}
                      innerRadius={50}
                      paddingAngle={2}
                      label={(e: any) => `${e.faixa} (${e.clientes})`}
                      labelLine={false}
                    >
                      {porPrazo.map((_, i) => (
                        <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 8, fontSize: 12 }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11, color: "#cbd5e1" }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
