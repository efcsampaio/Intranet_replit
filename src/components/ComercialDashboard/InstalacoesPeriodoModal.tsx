import { useMemo } from "react";
import { X, BarChart3, TrendingUp } from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LabelList,
} from "recharts";
import type { IxcContrato } from "@/hooks/useComercialDashboard";

interface InstalacoesPeriodoModalProps {
  isOpen: boolean;
  onClose: () => void;
  startDate: string;
  endDate: string;
  instalacoes: IxcContrato[];
}

const fmtBr = (iso: string) => {
  const [y, m, d] = iso.substring(0, 10).split("-");
  return `${d}/${m}/${y}`;
};

const InstalacoesPeriodoModal = ({
  isOpen,
  onClose,
  startDate,
  endDate,
  instalacoes,
}: InstalacoesPeriodoModalProps) => {
  const { porDia, mediaDia, totalDias, diasComInst } = useMemo(() => {
    // Inicializa todos os dias do período com 0
    const mapa = new Map<string, number>();
    const start = new Date(`${startDate}T00:00:00`);
    const end = new Date(`${endDate}T00:00:00`);
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const iso = d.toISOString().substring(0, 10);
      mapa.set(iso, 0);
    }

    for (const c of instalacoes) {
      const dataAtiv = String(c.data_ativacao ?? "").substring(0, 10);
      if (!dataAtiv || dataAtiv === "0000-00-00") continue;
      if (dataAtiv < startDate || dataAtiv > endDate) continue;
      mapa.set(dataAtiv, (mapa.get(dataAtiv) ?? 0) + 1);
    }

    const lista = Array.from(mapa.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([iso, qtd]) => {
        const [, m, d] = iso.split("-");
        return { dia: `${d}/${m}`, qtd, iso };
      });

    const total = lista.reduce((s, x) => s + x.qtd, 0);
    // Média considera apenas dias com instalações
    const diasAtivos = lista.filter((x) => x.qtd > 0).length;
    return {
      porDia: lista,
      mediaDia: diasAtivos > 0 ? total / diasAtivos : 0,
      totalDias: lista.length,
      diasComInst: diasAtivos,
    };
  }, [instalacoes, startDate, endDate]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[90vh] overflow-y-auto rounded-2xl bg-slate-900/95 border border-white/10 p-6 shadow-2xl animate-fade-in mx-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h3 className="text-lg font-semibold text-slate-100">
              Instalações no período — Volume diário
            </h3>
            <p className="text-sm text-slate-400 mt-1">
              De {fmtBr(startDate)} a {fmtBr(endDate)} — {instalacoes.length} instalaç
              {instalacoes.length !== 1 ? "ões" : "ão"} em {diasComInst} dia{diasComInst !== 1 ? "s" : ""} com instalação ({totalDias} dia{totalDias !== 1 ? "s" : ""} no período)
            </p>
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/5 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Média destaque */}
        <div className="rounded-xl bg-gradient-to-br from-teal-500/10 to-cyan-500/10 border border-teal-500/20 p-5 mb-6 flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-500/20">
            <TrendingUp className="h-6 w-6 text-teal-400" />
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Média de instalações por dia
            </p>
            <p className="text-3xl font-bold text-teal-300">
              {mediaDia.toFixed(1).replace(".", ",")}
            </p>
          </div>
        </div>

        {/* Gráfico */}
        <div className="rounded-xl bg-slate-800/50 border border-white/5 p-4">
          <div className="flex items-center gap-2 mb-3">
            <BarChart3 className="h-4 w-4 text-cyan-400" />
            <h4 className="text-sm font-semibold text-slate-200">
              Volume de instalações dia a dia
            </h4>
          </div>
          {porDia.length > 0 ? (
            <ResponsiveContainer width="100%" height={Math.max(280, Math.min(420, porDia.length * 28))}>
              <BarChart data={porDia} margin={{ top: 16, right: 20, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                <XAxis
                  dataKey="dia"
                  tick={{ fill: "#94a3b8", fontSize: 11 }}
                  interval={porDia.length > 20 ? Math.floor(porDia.length / 15) : 0}
                />
                <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0f172a",
                    border: "1px solid rgba(255,255,255,0.1)",
                    borderRadius: "12px",
                    fontSize: "12px",
                    color: "#e2e8f0",
                  }}
                  labelFormatter={(label) => `Dia ${label}`}
                  formatter={(v: number) => [`${v} instalação${v !== 1 ? "ões" : ""}`, "Volume"]}
                />
                <Bar dataKey="qtd" fill="#14b8a6" radius={[6, 6, 0, 0]}>
                  <LabelList
                    dataKey="qtd"
                    position="top"
                    fill="#e2e8f0"
                    fontSize={10}
                    fontWeight={600}
                    formatter={(v: number) => (v > 0 ? v : "")}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <p className="text-xs text-slate-500 text-center py-8">Sem dados.</p>
          )}
        </div>
      </div>
    </div>
  );
};

export default InstalacoesPeriodoModal;
