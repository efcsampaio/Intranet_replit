import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Loader2, Info } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
  LabelList,
} from "recharts";

type Row = { fonte: string; qtd: number };

const LABELS: Record<string, string> = {
  mudanca_endereco: "Mudança de endereço",
  inadimplencia: "Inadimplência",
  insatisfacao: "Insatisfação",
  outros: "Outros / não informado",
};
const ORDER = ["mudanca_endereco", "inadimplencia", "insatisfacao", "outros"];
const COLORS: Record<string, string> = {
  mudanca_endereco: "#38bdf8",
  inadimplencia: "#f59e0b",
  insatisfacao: "#ef4444",
  outros: "#94a3b8",
};

interface Props {
  mes: string | null;
  onClose: () => void;
}

const fmtMonth = (iso: string) => {
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
};

export default function K2CobChurnVigenteMotivosModal({ mes, onClose }: Props) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!mes) return;
    setLoading(true);
    setError(null);
    (supabase.rpc as any)("k2cob_churn_vigente_motivos", { p_mes: mes }).then(
      ({ data, error }: any) => {
        if (error) setError(error.message);
        else setRows((data ?? []) as Row[]);
        setLoading(false);
      },
    );
  }, [mes]);

  const byFonte = new Map(rows.map((r) => [r.fonte, r.qtd]));
  const chartData = ORDER.map((f) => ({
    fonte: f,
    label: LABELS[f],
    qtd: Number(byFonte.get(f) ?? 0),
  }));
  const total = chartData.reduce((a, r) => a + r.qtd, 0);
  const outrosPct = total > 0 ? Math.round(((byFonte.get("outros") ?? 0) / total) * 100) : 0;

  return (
    <Dialog open={!!mes} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl bg-slate-950 border-slate-800 text-slate-100">
        <DialogHeader>
          <DialogTitle>
            Cancelamentos com contrato vigente — {mes ? fmtMonth(mes) : ""}
          </DialogTitle>
          <DialogDescription>
            Clientes que cancelaram dentro dos 12 meses após a data de renovação, agrupados por motivo.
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
            {total === 0 ? (
              <div className="rounded-md border border-slate-800 bg-slate-900/50 p-6 text-center text-sm text-muted-foreground">
                Nenhum cancelamento com contrato vigente neste mês.
              </div>
            ) : (
              <>
                {outrosPct >= 60 && (
                  <div className="mb-2 flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-200">
                    <Info className="h-3.5 w-3.5 mt-0.5 flex-shrink-0" />
                    <span>
                      A maioria ({outrosPct}%) está em "Outros" porque o motivo ainda não foi
                      capturado do IXC nesses contratos. A classificação melhora conforme novos
                      cancelamentos são sincronizados.
                    </span>
                  </div>
                )}
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart data={chartData} margin={{ top: 24, right: 16, left: 0, bottom: 0 }}>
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
                      }}
                      formatter={(v: any) => [`${v} (${Math.round((v / total) * 100)}%)`, "Cancelados"]}
                    />
                    <Bar dataKey="qtd" radius={[4, 4, 0, 0]}>
                      {chartData.map((d) => (
                        <Cell key={d.fonte} fill={COLORS[d.fonte]} />
                      ))}
                      <LabelList
                        dataKey="qtd"
                        position="top"
                        fill="#e2e8f0"
                        fontSize={11}
                        formatter={(v: any) =>
                          v > 0 ? `${v} (${Math.round((v / total) * 100)}%)` : ""
                        }
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>

                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-2 py-2 text-left">Motivo</th>
                        <th className="px-2 py-2 text-right">Quantidade</th>
                        <th className="px-2 py-2 text-right">%</th>
                      </tr>
                    </thead>
                    <tbody>
                      {chartData.map((r) => (
                        <tr key={r.fonte} className="border-t border-slate-800">
                          <td className="px-2 py-2 font-medium" style={{ color: COLORS[r.fonte] }}>
                            {r.label}
                          </td>
                          <td className="px-2 py-2 text-right">{r.qtd}</td>
                          <td className="px-2 py-2 text-right text-muted-foreground">
                            {total > 0 ? Math.round((r.qtd / total) * 100) : 0}%
                          </td>
                        </tr>
                      ))}
                      <tr className="border-t border-slate-700 font-semibold">
                        <td className="px-2 py-2">Total</td>
                        <td className="px-2 py-2 text-right">{total}</td>
                        <td className="px-2 py-2 text-right">100%</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
