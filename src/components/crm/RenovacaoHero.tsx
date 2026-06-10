import rocketAsset from "@/assets/rocket-clean.png.asset.json";
import type { RenovacaoBucket, RenovacaoKpis } from "@/hooks/useRenovacaoContratos";
import { Target, TrendingUp, ShieldAlert } from "lucide-react";

interface Props {
  kpis?: RenovacaoKpis;
  loading?: boolean;
  activeBucket: RenovacaoBucket | "todos";
  onSelectBucket: (b: RenovacaoBucket) => void;
}

// Posições (% sobre a imagem 1584x672) dos centros de cada compartimento.
const COMPARTMENTS: Array<{
  bucket: RenovacaoBucket;
  label: string;
  sub: string;
  x: number;
  textClass: string;
}> = [
  { bucket: "vencido",   x: 25.4, label: "Vencidos",   sub: "Já venceram",         textClass: "text-red-300" },
  { bucket: "vence_30d", x: 36.2, label: "30 dias",    sub: "Urgência alta",       textClass: "text-orange-300" },
  { bucket: "vence_60d", x: 45.6, label: "60 dias",    sub: "Janela ideal",        textClass: "text-yellow-200" },
  { bucket: "vence_90d", x: 54.5, label: "90 dias",    sub: "Preparar abordagem",  textClass: "text-sky-300" },
  { bucket: "acima_90d", x: 63.0, label: "+ 90 dias",  sub: "Sem urgência",        textClass: "text-emerald-300" },
];

function fmt(n?: number): string {
  if (n == null) return "—";
  return n.toLocaleString("pt-BR");
}

export function RenovacaoHero({ kpis, loading, activeBucket, onSelectBucket }: Props) {
  const total = kpis?.total ?? 0;
  const emRisco = (kpis?.vencido ?? 0) + (kpis?.vence_30d ?? 0);
  const aRenovar = (kpis?.vence_60d ?? 0) + (kpis?.vence_90d ?? 0) + (kpis?.acima_90d ?? 0);
  const progresso = total > 0 ? Math.round((aRenovar / total) * 100) : 0;

  return (
    <div className="relative w-full overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-[#070a14] via-[#080612] to-[#04060c]">
      {/* Fundo estelar sutil */}
      <div
        className="pointer-events-none absolute inset-0 opacity-60"
        style={{
          backgroundImage:
            "radial-gradient(circle at 20% 30%, rgba(99,102,241,0.08), transparent 40%), radial-gradient(circle at 80% 70%, rgba(16,185,129,0.08), transparent 40%)",
        }}
      />

      <div className="relative px-6 pt-7 md:px-10 md:pt-9">
        {/* Título */}
        <div className="max-w-xl">
          <h2 className="font-display text-2xl md:text-3xl text-slate-100 leading-tight">
            Impulsione cada contrato.
          </h2>
          <h2 className="font-display text-2xl md:text-3xl text-emerald-300 leading-tight">
            Alcance a renovação.
          </h2>
          <p className="text-sm text-slate-400 mt-2">
            A jornada da renovação em etapas — clique em uma fase para filtrar.
          </p>
        </div>
      </div>

      {/* Foguete (tamanho contido, centralizado) */}
      <div className="relative mx-auto mt-2 w-full max-w-5xl px-4">
        <div className="relative w-full" style={{ aspectRatio: "1584 / 672" }}>
          <img
            src={rocketAsset.url}
            alt="Foguete da renovação"
            className="absolute inset-0 h-full w-full object-contain select-none pointer-events-none"
            draggable={false}
          />

          {/* Números sobre cada compartimento */}
          {COMPARTMENTS.map(({ bucket, x, textClass }) => {
            const count = kpis?.[bucket] ?? 0;
            const isActive = activeBucket === bucket;
            return (
              <button
                key={bucket}
                onClick={() => onSelectBucket(bucket)}
                aria-label={`Filtrar por ${bucket}`}
                className={`absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center justify-center px-2 py-1 rounded-lg transition-all duration-300 ${
                  isActive
                    ? "ring-2 ring-white/40 bg-black/30 backdrop-blur-[2px] scale-110"
                    : "hover:scale-110 hover:bg-black/20"
                }`}
                style={{ left: `${x}%`, top: "58%" }}
              >
                <span
                  className={`font-display font-bold tabular-nums leading-none ${textClass} drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)]`}
                  style={{ fontSize: "clamp(14px, 1.8vw, 28px)" }}
                >
                  {loading ? "…" : fmt(count)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Legendas das fases (linha abaixo do foguete, alinhadas aos compartimentos) */}
      <div className="relative mx-auto w-full max-w-5xl px-4 pb-1">
        <div className="relative h-14">
          {COMPARTMENTS.map(({ bucket, x, label, sub, textClass }) => {
            const isActive = activeBucket === bucket;
            return (
              <button
                key={bucket}
                onClick={() => onSelectBucket(bucket)}
                className={`absolute -translate-x-1/2 text-center transition-opacity ${
                  isActive ? "opacity-100" : "opacity-80 hover:opacity-100"
                }`}
                style={{ left: `${x}%`, top: 0 }}
              >
                <div className={`text-[11px] md:text-xs font-semibold uppercase tracking-wide ${textClass}`}>
                  {label}
                </div>
                <div className="text-[10px] text-slate-500">{sub}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Barra de stats inferior (fora da imagem, harmônica) */}
      <div className="relative mx-4 mb-5 md:mx-8 md:mb-7 rounded-2xl border border-white/10 bg-black/40 backdrop-blur-sm">
        <div className="grid grid-cols-1 md:grid-cols-[1.2fr_2fr_1fr] gap-4 md:gap-6 p-4 md:p-5 items-center">
          {/* Objetivo */}
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-emerald-500/10 p-2 ring-1 ring-emerald-500/20">
              <Target className="h-5 w-5 text-emerald-400" />
            </div>
            <div>
              <div className="text-sm font-semibold text-emerald-300">Nosso objetivo</div>
              <div className="text-xs text-slate-400 leading-relaxed">
                Levar o máximo de contratos em <span className="text-red-300">risco</span> para o caminho da{" "}
                <span className="text-emerald-300">renovação</span>.
              </div>
            </div>
          </div>

          {/* Progresso */}
          <div className="flex items-center gap-3">
            <div className="flex flex-col items-end">
              <span className="text-[10px] uppercase tracking-wide text-slate-500">Em risco</span>
              <span className="font-display text-xl md:text-2xl font-bold text-red-300 tabular-nums leading-none">
                {loading ? "…" : fmt(emRisco)}
              </span>
            </div>
            <div className="relative flex-1 h-2.5 rounded-full bg-white/5 overflow-hidden ring-1 ring-white/10">
              <div
                className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-emerald-500 via-emerald-400 to-emerald-300 shadow-[0_0_18px_rgba(74,222,128,0.6)] transition-all duration-700"
                style={{ width: `${progresso}%` }}
              />
            </div>
            <div className="flex flex-col items-start">
              <span className="text-[10px] uppercase tracking-wide text-slate-500">A renovar</span>
              <span className="font-display text-xl md:text-2xl font-bold text-emerald-300 tabular-nums leading-none">
                {loading ? "…" : fmt(aRenovar)}
              </span>
            </div>
          </div>

          {/* Total */}
          <div className="flex items-center justify-center md:justify-end gap-3">
            <div className="rounded-lg bg-sky-500/10 p-2 ring-1 ring-sky-500/20">
              <TrendingUp className="h-5 w-5 text-sky-400" />
            </div>
            <div className="text-right">
              <div className="text-[10px] uppercase tracking-wide text-slate-500">Total ativo</div>
              <div className="font-display text-xl md:text-2xl font-bold text-slate-100 tabular-nums leading-none">
                {loading ? "…" : fmt(total)}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
