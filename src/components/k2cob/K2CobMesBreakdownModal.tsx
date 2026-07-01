import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";

type BreakdownRow = {
  dia_grupo: number;
  pagaram_em_dia_qtd: number;
  inadimplentes_qtd: number;
  bloqueados_qtd: number;
  titulos_total: number;
};

interface Props {
  mes: string | null; // YYYY-MM-DD primeiro dia do mês
  onClose: () => void;
}

const fmtMonth = (iso: string) => {
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
};

export default function K2CobMesBreakdownModal({ mes, onClose }: Props) {
  const [rows, setRows] = useState<BreakdownRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!mes) return;
    setLoading(true);
    setError(null);
    (supabase.rpc as any)("k2cob_analytics_mes_breakdown", { p_mes: mes })
      .then(({ data, error }: any) => {
        if (error) setError(error.message);
        else setRows((data ?? []) as BreakdownRow[]);
        setLoading(false);
      });
  }, [mes]);

  const chartData = rows.map((r) => ({
    ...r,
    label: `Dia ${r.dia_grupo}`,
  }));

  return (
    <Dialog open={!!mes} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl bg-slate-950 border-slate-800 text-slate-100">
        <DialogHeader>
          <DialogTitle>
            Breakdown por data de pagamento — {mes ? fmtMonth(mes) : ""}
          </DialogTitle>
          <DialogDescription>
            Contratos agrupados pelas 5 datas de vencimento (5, 10, 15, 23 e 30).
          </DialogDescription>
        </DialogHeader>

        {loading && (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-cyan-400" />
          </div>
        )}

        {error && (
          <div className="rounded-md border border-red-500/40 bg-red-500/5 p-3 text-sm text-red-300">
            {error}
          </div>
        )}

        {!loading && !error && (
          <>
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="label" stroke="#64748b" fontSize={11} />
                <YAxis stroke="#64748b" fontSize={11} />
                <Tooltip
                  cursor={{ fill: "rgba(148,163,184,0.08)" }}
                  contentStyle={{
                    backgroundColor: "#0f172a",
                    border: "1px solid #334155",
                    borderRadius: 8,
                    fontSize: 12,
                    color: "#e2e8f0",
                  }}
                />

                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="pagaram_em_dia_qtd" name="Em dia" fill="#10b981" />
                <Bar dataKey="inadimplentes_qtd" name="Atrasaram" fill="#f59e0b" />
                <Bar dataKey="bloqueados_qtd" name="Bloqueados (≥7d)" fill="#ef4444" />
              </BarChart>
            </ResponsiveContainer>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-2 py-2 text-left">Data</th>
                    <th className="px-2 py-2 text-right">Em dia</th>
                    <th className="px-2 py-2 text-right">Atrasaram</th>
                    <th className="px-2 py-2 text-right">Bloqueados (≥7d)</th>
                    <th className="px-2 py-2 text-right">Títulos</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.dia_grupo} className="border-t border-slate-800">
                      <td className="px-2 py-2 font-medium">Dia {r.dia_grupo}</td>
                      <td className="px-2 py-2 text-right text-emerald-300">{r.pagaram_em_dia_qtd}</td>
                      <td className="px-2 py-2 text-right text-amber-300">{r.inadimplentes_qtd}</td>
                      <td className="px-2 py-2 text-right text-red-300">{r.bloqueados_qtd}</td>
                      <td className="px-2 py-2 text-right text-muted-foreground">{r.titulos_total}</td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-2 py-6 text-center text-xs text-muted-foreground">
                        Sem dados para este mês.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
