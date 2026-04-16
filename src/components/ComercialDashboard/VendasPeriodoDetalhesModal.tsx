import { useMemo } from "react";
import { X, BarChart3, MapPin, DollarSign } from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from "recharts";
import type { IxcContrato } from "@/hooks/useComercialDashboard";

interface VendasPeriodoDetalhesModalProps {
  isOpen: boolean;
  onClose: () => void;
  startDate: string;
  endDate: string;
  vendasData: IxcContrato[];
}

const COLORS = [
  "#06b6d4", "#f59e0b", "#10b981", "#8b5cf6", "#ef4444",
  "#3b82f6", "#ec4899", "#14b8a6", "#f97316", "#6366f1",
];

const VendasPeriodoDetalhesModal = ({
  isOpen,
  onClose,
  startDate,
  endDate,
  vendasData,
}: VendasPeriodoDetalhesModalProps) => {
  const vendasPorPlano = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const c of vendasData) {
      const plano = c.contrato?.trim() || "Sem plano";
      mapa.set(plano, (mapa.get(plano) ?? 0) + 1);
    }
    return Array.from(mapa.entries())
      .map(([plano, vendas]) => ({ plano, vendas }))
      .sort((a, b) => b.vendas - a.vendas)
      .slice(0, 10);
  }, [vendasData]);

  const vendasPorBairro = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const c of vendasData) {
      const bairro = (c as any).bairro?.trim() || "Não Informado";
      mapa.set(bairro, (mapa.get(bairro) ?? 0) + 1);
    }
    return Array.from(mapa.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 10);
  }, [vendasData]);

  const ticketMedioGeral = useMemo(() => {
    if (vendasData.length === 0) return 0;
    const total = vendasData.reduce((sum, c) => {
      const valor = parseFloat(
        (c as any).valor_contrato || (c as any).valor_plano || (c as any).comissao || "0"
      );
      return sum + valor;
    }, 0);
    return total / vendasData.length;
  }, [vendasData]);

  if (!isOpen) return null;

  const tooltipStyle = {
    contentStyle: {
      backgroundColor: "#0f172a",
      border: "1px solid rgba(255,255,255,0.1)",
      borderRadius: "12px",
      fontSize: "12px",
      color: "#e2e8f0",
    },
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-full max-w-5xl max-h-[90vh] overflow-y-auto rounded-2xl bg-slate-900/95 border border-white/10 p-6 shadow-2xl animate-fade-in mx-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h3 className="text-lg font-semibold text-slate-100">Detalhes das Vendas no Período</h3>
            <p className="text-sm text-slate-400 mt-1">
              Análise de {startDate} a {endDate} — {vendasData.length} venda{vendasData.length !== 1 ? "s" : ""}
            </p>
          </div>
          <button onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/5 transition-colors">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Ticket Médio destaque */}
        <div className="rounded-xl bg-gradient-to-br from-emerald-500/10 to-cyan-500/10 border border-emerald-500/20 p-5 mb-6 flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500/20">
            <DollarSign className="h-6 w-6 text-emerald-400" />
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-slate-400">Ticket Médio Geral</p>
            <p className="text-3xl font-bold text-emerald-300">
              R$ {ticketMedioGeral.toFixed(2).replace(".", ",")}
            </p>
          </div>
        </div>

        {/* Charts grid */}
        <div className="grid gap-6 md:grid-cols-2">
          {/* Vendas por Plano */}
          <div className="rounded-xl bg-slate-800/50 border border-white/5 p-4">
            <div className="flex items-center gap-2 mb-3">
              <BarChart3 className="h-4 w-4 text-cyan-400" />
              <h4 className="text-sm font-semibold text-slate-200">Vendas por Plano</h4>
            </div>
            {vendasPorPlano.length > 0 ? (
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={vendasPorPlano} layout="vertical" margin={{ left: 10, right: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                  <XAxis type="number" tick={{ fill: "#94a3b8", fontSize: 11 }} />
                  <YAxis type="category" dataKey="plano" width={120} tick={{ fill: "#94a3b8", fontSize: 10 }} />
                  <Tooltip {...tooltipStyle} />
                  <Bar dataKey="vendas" fill="#06b6d4" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-xs text-slate-500 text-center py-8">Sem dados de planos.</p>
            )}
          </div>

          {/* Vendas por Bairro */}
          <div className="rounded-xl bg-slate-800/50 border border-white/5 p-4">
            <div className="flex items-center gap-2 mb-3">
              <MapPin className="h-4 w-4 text-amber-400" />
              <h4 className="text-sm font-semibold text-slate-200">Vendas por Bairro</h4>
            </div>
            {vendasPorBairro.length > 0 ? (
              <ResponsiveContainer width="100%" height={250}>
                <PieChart>
                  <Pie
                    data={vendasPorBairro}
                    cx="50%"
                    cy="50%"
                    innerRadius={50}
                    outerRadius={90}
                    dataKey="value"
                    label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                    labelLine={false}
                  >
                    {vendasPorBairro.map((_, i) => (
                      <Cell key={i} fill={COLORS[i % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip {...tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: "11px", color: "#94a3b8" }} />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-xs text-slate-500 text-center py-8">Sem dados de bairro.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default VendasPeriodoDetalhesModal;
