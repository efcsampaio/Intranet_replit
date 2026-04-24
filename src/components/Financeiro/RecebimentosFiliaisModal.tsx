import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Cell,
} from "recharts";
import type { FilialAgg } from "@/hooks/useRecebimentosMes";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  porFilial: FilialAgg[];
  loading?: boolean;
}

// Mapeamento dos IDs IXC para nomes amigáveis das filiais
const FILIAL_NAMES: Record<string, string> = {
  "1": "Filial 1",
  "9": "Filial 9",
  "10": "Filial 10",
};
const FILIAIS_VISIVEIS = ["1", "9", "10"];

const COLORS = ["#22d3ee", "#a78bfa", "#34d399"];

const fmt = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const RecebimentosFiliaisModal = ({ open, onOpenChange, porFilial, loading }: Props) => {
  const data = FILIAIS_VISIVEIS.map((id) => {
    const f = porFilial.find((x) => x.id === id);
    return {
      id,
      nome: FILIAL_NAMES[id],
      total: f?.total ?? 0,
      titulos: f?.titulos ?? 0,
      clientes: f?.clientes ?? 0,
    };
  });

  const totalGeral = data.reduce((acc, d) => acc + d.total, 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Recebimentos por filial</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            {data.map((d, i) => (
              <div
                key={d.id}
                className="rounded-lg border border-white/10 bg-white/[0.02] p-3"
              >
                <div className="text-[11px] uppercase tracking-wide text-slate-400">
                  {d.nome}
                </div>
                <div
                  className="text-lg font-semibold mt-1"
                  style={{ color: COLORS[i] }}
                >
                  {fmt(d.total)}
                </div>
                <div className="text-[11px] text-slate-400 mt-1">
                  {d.titulos.toLocaleString("pt-BR")} títulos · {d.clientes.toLocaleString("pt-BR")} clientes
                </div>
              </div>
            ))}
          </div>

          <div className="h-72 w-full rounded-lg border border-white/10 bg-white/[0.02] p-3">
            {loading ? (
              <div className="flex h-full items-center justify-center text-sm text-slate-400">
                Carregando…
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data} margin={{ top: 10, right: 16, left: 0, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="nome" stroke="#94a3b8" fontSize={12} />
                  <YAxis
                    stroke="#94a3b8"
                    fontSize={11}
                    tickFormatter={(v) =>
                      v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v)
                    }
                  />
                  <Tooltip
                    cursor={{ fill: "rgba(255,255,255,0.04)" }}
                    contentStyle={{
                      background: "#0b1220",
                      border: "1px solid rgba(255,255,255,0.1)",
                      borderRadius: 8,
                      color: "#e2e8f0",
                    }}
                    formatter={(value: number) => fmt(value)}
                  />
                  <Bar dataKey="total" radius={[6, 6, 0, 0]}>
                    {data.map((_, i) => (
                      <Cell key={i} fill={COLORS[i]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.02] p-3">
            <span className="text-sm text-slate-400">Total das 3 filiais</span>
            <span className="text-base font-semibold text-cyan-400">
              {fmt(totalGeral)}
            </span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default RecebimentosFiliaisModal;
