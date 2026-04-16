import { useMemo } from "react";
import { X, BarChart3, PieChart as PieChartIcon, TrendingUp } from "lucide-react";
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
  LineChart,
  Line,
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
  // Vendas por plano (campo "contrato")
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

  // Distribuição por status
  const distribuicaoStatus = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const c of vendasData) {
      const label = c.status === "P" ? "Pré-contrato" : c.status === "A" ? "Ativado" : `Status ${c.status}`;
      mapa.set(label, (mapa.get(label) ?? 0) + 1);
    }
    return Array.from(mapa.entries()).map(([name, value]) => ({ name, value }));
  }, [vendasData]);

  // Evolução diária
  const evolucaoDiaria = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const c of vendasData) {
      const raw = c.status === "P" ? c.data_cadastro_sistema : c.data_ativacao;
      const dia = raw?.substring(0, 10);
      if (!dia) continue;
      mapa.set(dia, (mapa.get(dia) ?? 0) + 1);
    }
    return Array.from(mapa.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([dia, vendas]) => ({ dia: dia.substring(5), vendas }));
  }, [vendasData]);

  // Comissão por plano (ticket médio usando campo comissao)
  const ticketMedioPorPlano = useMemo(() => {
    const mapa = new Map<string, { total: number; count: number }>();
    for (const c of vendasData) {
      const plano = c.contrato?.trim() || "Sem plano";
      const val = parseFloat(c.comissao || "0");
      if (!val) continue;
      const entry = mapa.get(plano) ?? { total: 0, count: 0 };
      entry.total += val;
      entry.count += 1;
      mapa.set(plano, entry);
    }
    return Array.from(mapa.entries())
      .map(([plano, { total, count }]) => ({
        plano,
        ticketMedio: Math.round((total / count) * 100) / 100,
      }))
      .sort((a, b) => b.ticketMedio - a.ticketMedio)
      .slice(0, 10);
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
            <h3 className="text-lg font-semibold text-slate-100">
              Detalhes das Vendas no Período
            </h3>
            <p className="text-sm text-slate-400 mt-1">
              Análise de {startDate} a {endDate} — {vendasData.length} venda{vendasData.length !== 1 ? "s" : ""}
            </p>
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/5 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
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
                  <YAxis
                    type="category"
                    dataKey="plano"
                    width={120}
                    tick={{ fill: "#94a3b8", fontSize: 10 }}
                  />
                  <Tooltip {...tooltipStyle} />
                  <Bar dataKey="vendas" fill="#06b6d4" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-xs text-slate-500 text-center py-8">Sem dados de planos.</p>
            )}
          </div>

          {/* Distribuição por Status */}
          <div className="rounded-xl bg-slate-800/50 border border-white/5 p-4">
            <div className="flex items-center gap-2 mb-3">
              <PieChartIcon className="h-4 w-4 text-amber-400" />
              <h4 className="text-sm font-semibold text-slate-200">Distribuição por Status</h4>
            </div>
            {distribuicaoStatus.length > 0 ? (
              <ResponsiveContainer width="100%" height={250}>
                <PieChart>
                  <Pie
                    data={distribuicaoStatus}
                    cx="50%"
                    cy="50%"
                    innerRadius={50}
                    outerRadius={90}
                    dataKey="value"
                    label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                    labelLine={false}
                  >
                    {distribuicaoStatus.map((_, i) => (
                      <Cell key={i} fill={COLORS[i % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip {...tooltipStyle} />
                  <Legend
                    wrapperStyle={{ fontSize: "11px", color: "#94a3b8" }}
                  />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-xs text-slate-500 text-center py-8">Sem dados.</p>
            )}
          </div>

          {/* Evolução Diária */}
          <div className="rounded-xl bg-slate-800/50 border border-white/5 p-4">
            <div className="flex items-center gap-2 mb-3">
              <TrendingUp className="h-4 w-4 text-emerald-400" />
              <h4 className="text-sm font-semibold text-slate-200">Evolução Diária</h4>
            </div>
            {evolucaoDiaria.length > 0 ? (
              <ResponsiveContainer width="100%" height={250}>
                <LineChart data={evolucaoDiaria} margin={{ left: 0, right: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                  <XAxis dataKey="dia" tick={{ fill: "#94a3b8", fontSize: 10 }} />
                  <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} />
                  <Tooltip {...tooltipStyle} />
                  <Line
                    type="monotone"
                    dataKey="vendas"
                    stroke="#10b981"
                    strokeWidth={2}
                    dot={{ fill: "#10b981", r: 3 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-xs text-slate-500 text-center py-8">Sem dados diários.</p>
            )}
          </div>

          {/* Comissão Média por Plano */}
          <div className="rounded-xl bg-slate-800/50 border border-white/5 p-4">
            <div className="flex items-center gap-2 mb-3">
              <BarChart3 className="h-4 w-4 text-violet-400" />
              <h4 className="text-sm font-semibold text-slate-200">Comissão Média por Plano</h4>
            </div>
            {ticketMedioPorPlano.length > 0 ? (
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={ticketMedioPorPlano} layout="vertical" margin={{ left: 10, right: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                  <XAxis type="number" tick={{ fill: "#94a3b8", fontSize: 11 }} />
                  <YAxis
                    type="category"
                    dataKey="plano"
                    width={120}
                    tick={{ fill: "#94a3b8", fontSize: 10 }}
                  />
                  <Tooltip
                    {...tooltipStyle}
                    formatter={(value: number) => [`R$ ${value.toFixed(2)}`, "Comissão média"]}
                  />
                  <Bar dataKey="ticketMedio" fill="#8b5cf6" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-xs text-slate-500 text-center py-8">Sem dados de comissão.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default VendasPeriodoDetalhesModal;
