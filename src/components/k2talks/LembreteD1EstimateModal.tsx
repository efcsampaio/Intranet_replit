import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { Loader2 } from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}

interface Row {
  data_vencimento: string;
  dispatch_status: string | null;
}

interface Totals {
  proj: number;
  sent: number;
  pending: number;
  skipped: number;
}

export function LembreteD1EstimateModal({ open, onOpenChange }: Props) {
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<Row[]>([]);
  const [totals, setTotals] = useState<Totals>({ proj: 0, sent: 0, pending: 0, skipped: 0 });

  useEffect(() => {
    if (!open) return;
    const load = async () => {
      setLoading(true);
      // Mês corrente em SP
      const nowSP = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
      const y = nowSP.getFullYear();
      const m = nowSP.getMonth();
      const start = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
      const end = new Date(Date.UTC(y, m + 1, 1)).toISOString().slice(0, 10);
      const [alvoRes, rpcRes] = await Promise.all([
        supabase
          .from("lembrete_vencimento_alvo")
          .select("data_vencimento, dispatch_status")
          .gte("data_vencimento", start)
          .lt("data_vencimento", end)
          .limit(50000),
        (supabase.rpc as any)("lembrete_d1_estimativa_mes", {}),
      ]);
      setRows((alvoRes.data ?? []) as Row[]);
      const r = (rpcRes.data ?? [])[0];
      setTotals({
        proj: Number(r?.total_titulos_mes ?? 0),
        sent: Number(r?.sent_alvo ?? 0),
        pending: Number(r?.pending_alvo ?? 0),
        skipped: Number(r?.skipped_alvo ?? 0),
      });
      setLoading(false);
    };
    load();
  }, [open]);

  const { chartData } = useMemo(() => {
    const grouped = new Map<string, { projecao: number; realizado: number }>();
    for (const r of rows) {
      const key = r.data_vencimento;
      const cur = grouped.get(key) ?? { projecao: 0, realizado: 0 };
      cur.projecao += 1;
      if (r.dispatch_status === "sent") cur.realizado += 1;
      grouped.set(key, cur);
    }
    const chartData = Array.from(grouped.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([data, v]) => {
        const [_, mm, dd] = data.split("-");
        return { label: `${dd}/${mm}`, ...v };
      });
    return { chartData };
  }, [rows]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl bg-slate-900 border-slate-700 text-slate-100">
        <DialogHeader>
          <DialogTitle>Estimativa de disparos — Lembrete D-1 (mês corrente)</DialogTitle>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-cyan-400" />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-4 gap-3">
              <div className="rounded-md border border-slate-700/60 bg-slate-800/40 p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Total vencimentos (base cobrança)</div>
                <div className="text-2xl font-bold text-cyan-300 mt-1">{totals.proj.toLocaleString("pt-BR")}</div>
              </div>
              <div className="rounded-md border border-slate-700/60 bg-slate-800/40 p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Disparados</div>
                <div className="text-2xl font-bold text-emerald-300 mt-1">{totals.sent.toLocaleString("pt-BR")}</div>
              </div>
              <div className="rounded-md border border-slate-700/60 bg-slate-800/40 p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Pendentes no alvo</div>
                <div className="text-2xl font-bold text-amber-300 mt-1">{totals.pending.toLocaleString("pt-BR")}</div>
              </div>
              <div className="rounded-md border border-slate-700/60 bg-slate-800/40 p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">Sem telefone</div>
                <div className="text-2xl font-bold text-rose-300 mt-1">{totals.skipped.toLocaleString("pt-BR")}</div>
              </div>
            </div>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                  <XAxis dataKey="label" stroke="#94a3b8" fontSize={12} />
                  <YAxis stroke="#94a3b8" fontSize={12} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{ background: "#0f172a", border: "1px solid #334155", color: "#e2e8f0" }}
                    formatter={(v: any, n: string) => [Number(v).toLocaleString("pt-BR"), n === "projecao" ? "Projeção" : "Disparado"]}
                  />
                  <Legend
                    formatter={(v) => (v === "projecao" ? "Projeção" : "Disparado")}
                    wrapperStyle={{ color: "#cbd5e1" }}
                  />
                  <Bar dataKey="projecao" fill="#22d3ee" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="realizado" fill="#34d399" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <p className="text-xs text-slate-400">
              Agrupamento por data de vencimento. As 5 datas fixas da base K2 (05, 10, 15, 23, 30) aparecem quando houver alvos elegíveis no mês.
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default LembreteD1EstimateModal;
