import { DollarSign, UserMinus } from "lucide-react";
import { glassCardClass, cardLabelClass, cardDescClass } from "@/lib/theme";

interface Props {
  cancelamentosAtual: number;
  loadingCancelamentos: boolean;
}

const KpisFinanceiroCards = ({ cancelamentosAtual, loadingCancelamentos }: Props) => {
  const projecao = 2016000;
  const faturamento = 1273878.84;
  const pct = Math.min(100, (faturamento / projecao) * 100);
  const projecaoGastos = 1300000;
  const gastosAtuais = 929904.38;
  const pctGastos = Math.min(100, (gastosAtuais / projecaoGastos) * 100);
  const fmt = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  const gastosBarColor = pctGastos >= 90 ? "bg-rose-400" : pctGastos >= 75 ? "bg-amber-400" : "bg-emerald-400";
  const gastosTextColor = pctGastos >= 90 ? "text-rose-400" : pctGastos >= 75 ? "text-amber-400" : "text-emerald-400";
  const gastosGlow =
    pctGastos >= 90
      ? "drop-shadow-[0_0_12px_rgba(251,113,133,0.35)]"
      : pctGastos >= 75
      ? "drop-shadow-[0_0_12px_rgba(251,191,36,0.35)]"
      : "drop-shadow-[0_0_12px_rgba(52,211,153,0.35)]";

  const projecaoCanc = 500;
  const pctCanc = Math.min(100, (cancelamentosAtual / projecaoCanc) * 100);
  const cancBar = pctCanc >= 90 ? "bg-rose-400" : pctCanc >= 75 ? "bg-amber-400" : "bg-emerald-400";
  const cancText = pctCanc >= 90 ? "text-rose-400" : pctCanc >= 75 ? "text-amber-400" : "text-emerald-400";
  const cancGlow =
    pctCanc >= 90
      ? "drop-shadow-[0_0_12px_rgba(251,113,133,0.35)]"
      : pctCanc >= 75
      ? "drop-shadow-[0_0_12px_rgba(251,191,36,0.35)]"
      : "drop-shadow-[0_0_12px_rgba(52,211,153,0.35)]";

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      <div className={glassCardClass + " text-left animate-fade-in"}>
        <div className="flex items-center justify-between mb-3">
          <span className={cardLabelClass}>Projeção de faturamento</span>
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/10">
            <DollarSign className="h-4 w-4 text-emerald-400" />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <p className="text-xl md:text-2xl font-bold leading-tight text-emerald-400 drop-shadow-[0_0_12px_rgba(52,211,153,0.35)] whitespace-nowrap">
            {fmt(projecao)}
          </p>
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-[11px] uppercase tracking-wide text-slate-400">Faturamento atual</span>
            <span className="text-lg font-semibold text-cyan-400 drop-shadow-[0_0_12px_rgba(34,211,238,0.35)]">
              {fmt(faturamento)}
            </span>
            <span className="text-xs text-slate-400">({pct.toFixed(1)}%)</span>
          </div>
        </div>
        <div className="mt-3 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
          <div className="h-full rounded-full bg-cyan-400 transition-all duration-500" style={{ width: `${pct}%` }} />
        </div>
        <p className={cardDescClass}>Progresso em relação à projeção do mês.</p>
      </div>

      <div className={glassCardClass + " text-left animate-fade-in"}>
        <div className="flex items-center justify-between mb-3">
          <span className={cardLabelClass}>Projeção de gastos</span>
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-500/10">
            <DollarSign className="h-4 w-4 text-rose-400" />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <p className="text-xl md:text-2xl font-bold leading-tight text-rose-400 drop-shadow-[0_0_12px_rgba(251,113,133,0.35)] whitespace-nowrap">
            {fmt(projecaoGastos)}
          </p>
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-[11px] uppercase tracking-wide text-slate-400">Gastos atualizados</span>
            <span className={`text-lg font-semibold ${gastosTextColor} ${gastosGlow}`}>{fmt(gastosAtuais)}</span>
            <span className="text-xs text-slate-400">({pctGastos.toFixed(1)}%)</span>
          </div>
        </div>
        <div className="mt-3 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
          <div className={`h-full rounded-full transition-all duration-500 ${gastosBarColor}`} style={{ width: `${pctGastos}%` }} />
        </div>
        <p className={cardDescClass}>Consumo em relação ao teto de gastos do mês.</p>
      </div>

      <div className={glassCardClass + " text-left animate-fade-in"}>
        <div className="flex items-center justify-between mb-3">
          <span className={cardLabelClass}>Projeção de cancelamentos</span>
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-500/10">
            <UserMinus className="h-4 w-4 text-orange-400" />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <p className="text-3xl md:text-4xl font-bold leading-tight text-orange-400 drop-shadow-[0_0_12px_rgba(251,146,60,0.35)]">
            {projecaoCanc}
          </p>
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-[11px] uppercase tracking-wide text-slate-400">Cancelamentos atuais</span>
            <span className={`text-lg font-semibold ${cancText} ${cancGlow}`}>
              {loadingCancelamentos ? "…" : cancelamentosAtual}
            </span>
            <span className="text-xs text-slate-400">({pctCanc.toFixed(1)}%)</span>
          </div>
        </div>
        <div className="mt-3 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
          <div className={`h-full rounded-full transition-all duration-500 ${cancBar}`} style={{ width: `${pctCanc}%` }} />
        </div>
        <p className={cardDescClass}>Cancelamentos elegíveis no mês vs. teto.</p>
      </div>
    </div>
  );
};

export default KpisFinanceiroCards;
