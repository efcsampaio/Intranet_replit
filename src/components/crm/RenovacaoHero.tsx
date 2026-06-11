import rocketAsset from "@/assets/rocket-v3.png.asset.json";
import type { RenovacaoBucket, RenovacaoKpis } from "@/hooks/useRenovacaoContratos";
import { Target, TrendingUp, Rocket } from "lucide-react";

interface Props {
  kpis?: RenovacaoKpis;
  loading?: boolean;
  activeBucket: RenovacaoBucket | "todos";
  onSelectBucket: (b: RenovacaoBucket) => void;
}

// Coordenadas vindas do JSON técnico da arte (rocket-v3).
// Aspect ratio 1536/1024, inclinação ~ -4.8°.
const ROCKET_TILT_DEG = -4.8;

type Stage = {
  bucket: RenovacaoBucket;
  label: string;
  sub: string;
  // posição do número dentro do compartimento do foguete
  numX: number;
  numY: number;
  // posição da bolinha na timeline pontilhada (já desenhada na arte)
  dotX: number;
  dotY: number;
  stageTitle: string;
  stageDesc: string;
  textClass: string;
  labelClass: string;
  titleClass: string;
};

const STAGES: Stage[] = [
  {
    bucket: "vencido",
    label: "VENCIDOS",
    sub: "Já venceram",
    numX: 25.0, numY: 45.8,
    dotX: 18.8, dotY: 70.1,
    stageTitle: "Contratos vencidos",
    stageDesc: "Nosso ponto de partida. Urgência máxima.",
    textClass: "text-red-300 [text-shadow:_0_0_12px_rgb(248_113_113_/_0.9)]",
    labelClass: "text-red-300 [text-shadow:_0_0_8px_rgb(248_113_113_/_0.8)]",
    titleClass: "text-red-300",
  },
  {
    bucket: "vence_30d",
    label: "30 DIAS",
    sub: "Urgência alta",
    numX: 39.3, numY: 44.7,
    dotX: 31.4, dotY: 68.2,
    stageTitle: "Ação imediata",
    stageDesc: "Vencem em até 30 dias. Foco total.",
    textClass: "text-orange-300 [text-shadow:_0_0_12px_rgb(253_186_116_/_0.9)]",
    labelClass: "text-orange-300 [text-shadow:_0_0_8px_rgb(253_186_116_/_0.8)]",
    titleClass: "text-orange-300",
  },
  {
    bucket: "vence_60d",
    label: "60 DIAS",
    sub: "Janela ideal",
    numX: 52.4, numY: 43.6,
    dotX: 44.6, dotY: 67.0,
    stageTitle: "Momento ideal",
    stageDesc: "A janela perfeita para abordar e gerar valor.",
    textClass: "text-yellow-200 [text-shadow:_0_0_12px_rgb(253_224_71_/_0.9)]",
    labelClass: "text-yellow-200 [text-shadow:_0_0_8px_rgb(253_224_71_/_0.8)]",
    titleClass: "text-yellow-200",
  },
  {
    bucket: "vence_90d",
    label: "90 DIAS",
    sub: "Preparar abordagem",
    numX: 65.4, numY: 42.5,
    dotX: 57.3, dotY: 64.2,
    stageTitle: "Preparação",
    stageDesc: "Planeje a abordagem e fortaleça o vínculo.",
    textClass: "text-sky-300 [text-shadow:_0_0_12px_rgb(125_211_252_/_0.9)]",
    labelClass: "text-sky-300 [text-shadow:_0_0_8px_rgb(125_211_252_/_0.8)]",
    titleClass: "text-sky-300",
  },
  {
    bucket: "acima_90d",
    label: "+ 90 DIAS",
    sub: "Sem urgência",
    numX: 78.0, numY: 41.0,
    dotX: 69.1, dotY: 61.4,
    stageTitle: "Oportunidade",
    stageDesc: "Sem urgência, mas constrói receita recorrente.",
    textClass: "text-emerald-300 [text-shadow:_0_0_12px_rgb(110_231_183_/_0.9)]",
    labelClass: "text-emerald-300 [text-shadow:_0_0_8px_rgb(110_231_183_/_0.8)]",
    titleClass: "text-emerald-300",
  },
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
    <div className="relative w-full overflow-hidden rounded-3xl border border-white/10">
      {/* ===================== MOBILE ===================== */}
      <div className="md:hidden bg-gradient-to-b from-[#0a1832] via-[#040c20] to-[#02060f] p-4 space-y-4">
        <div>
          <h2 className="font-display text-xl text-white leading-tight">
            Impulsione cada contrato.
          </h2>
          <h2 className="font-display text-xl text-emerald-300 leading-tight">
            Alcance a renovação.
          </h2>
          <p className="text-[11px] text-slate-400 mt-1">
            Toque numa fase para filtrar.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {STAGES.map(({ bucket, label, sub, textClass, labelClass }) => {
            const count = kpis?.[bucket] ?? 0;
            const isActive = activeBucket === bucket;
            return (
              <button
                key={bucket}
                onClick={() => onSelectBucket(bucket)}
                className={`flex flex-col items-start rounded-xl border px-3 py-2.5 transition-all text-left ${
                  isActive
                    ? "border-white/40 bg-white/10 ring-1 ring-white/30"
                    : "border-white/10 bg-white/5 hover:bg-white/10"
                }`}
              >
                <span className={`text-[10px] font-bold uppercase tracking-wider ${labelClass}`}>{label}</span>
                <span className={`font-display font-extrabold tabular-nums text-2xl leading-tight ${textClass}`}>
                  {loading ? "…" : fmt(count)}
                </span>
                <span className={`text-[10px] opacity-80 ${labelClass}`}>{sub}</span>
              </button>
            );
          })}
        </div>

        <div className="rounded-2xl border border-white/10 bg-black/40 p-3 space-y-3">
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-emerald-500/15 p-1.5 ring-1 ring-emerald-500/30">
              <Target className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="text-[11px] text-slate-300">
              Levar contratos em <span className="text-red-300">risco</span> para a{" "}
              <span className="text-emerald-300">renovação</span>.
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex flex-col items-end">
              <span className="text-[9px] uppercase tracking-wide text-slate-500">Risco</span>
              <span className="font-display text-base font-bold text-red-300 tabular-nums leading-none">
                {loading ? "…" : fmt(emRisco)}
              </span>
            </div>
            <div className="relative flex-1 h-2 rounded-full bg-white/5 overflow-hidden ring-1 ring-white/10">
              <div
                className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-emerald-500 to-emerald-300 shadow-[0_0_12px_rgba(74,222,128,0.6)]"
                style={{ width: `${progresso}%` }}
              />
            </div>
            <div className="flex flex-col items-start">
              <span className="text-[9px] uppercase tracking-wide text-slate-500">Renovados</span>
              <span className="font-display text-base font-bold text-emerald-300 tabular-nums leading-none">
                {loading ? "…" : fmt(aRenovar)}
              </span>
            </div>
          </div>
          <div className="flex items-center justify-between border-t border-white/5 pt-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-sky-400" />
              <span className="text-[10px] uppercase tracking-wide text-slate-500">Total ativo</span>
            </div>
            <span className="font-display text-base font-bold text-slate-100 tabular-nums">
              {loading ? "…" : fmt(total)}
            </span>
          </div>
        </div>
      </div>

      {/* ===================== DESKTOP ===================== */}
      <div className="hidden md:block relative w-full bg-gradient-to-b from-[#0a1832] via-[#040c20] to-[#02060f]">
        {/* Arte do foguete + timeline pontilhada já vem baked no PNG */}
        <div className="relative mx-auto w-[96%]" style={{ aspectRatio: "1536 / 1024" }}>
          <img
            src={rocketAsset.url}
            alt="Foguete da renovação"
            className="absolute inset-0 h-full w-full object-contain select-none pointer-events-none"
            draggable={false}
          />

          {/* Título sobre o canto superior esquerdo */}
          <div className="absolute top-[3%] left-[3%] max-w-[34%]">
            <h2 className="font-display text-lg md:text-2xl lg:text-3xl text-white leading-tight drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
              Impulsione cada contrato.
            </h2>
            <h2 className="font-display text-lg md:text-2xl lg:text-3xl text-emerald-300 leading-tight drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
              Alcance a renovação.
            </h2>
            <p className="text-[11px] md:text-xs text-slate-300/90 mt-1 drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]">
              A jornada em etapas — clique numa fase para filtrar.
            </p>
          </div>

          {/* Números nos compartimentos do foguete (inclinados como a arte) */}
          {STAGES.map(({ bucket, label, numX, numY, textClass, labelClass }) => {
            const count = kpis?.[bucket] ?? 0;
            const isActive = activeBucket === bucket;
            return (
              <button
                key={`num-${bucket}`}
                onClick={() => onSelectBucket(bucket)}
                aria-label={`Filtrar por ${label}`}
                className={`absolute flex flex-col items-center justify-center px-2 py-1 rounded-lg transition-all duration-300 ${
                  isActive
                    ? "ring-2 ring-white/60 bg-black/15 backdrop-blur-[1px]"
                    : "hover:bg-black/10"
                }`}
                style={{
                  left: `${numX}%`,
                  top: `${numY}%`,
                  transform: `translate(-50%, -50%) rotate(${ROCKET_TILT_DEG}deg) scale(${isActive ? 1.1 : 1})`,
                  transformOrigin: "center",
                }}
              >
                <span
                  className={`font-display font-extrabold tabular-nums leading-none ${textClass} drop-shadow-[0_2px_4px_rgba(0,0,0,0.6)]`}
                  style={{ fontSize: "clamp(16px, 2.1vw, 34px)" }}
                >
                  {loading ? "…" : fmt(count)}
                </span>
                <span
                  className={`mt-1 font-bold uppercase tracking-wider ${labelClass} drop-shadow-[0_1px_3px_rgba(0,0,0,0.7)]`}
                  style={{ fontSize: "clamp(9px, 0.85vw, 12px)" }}
                >
                  {label}
                </span>
              </button>
            );
          })}

          {/* Hotspots clicáveis sobre cada bolinha da timeline pontilhada */}
          {STAGES.map(({ bucket, dotX, dotY, label }) => {
            const isActive = activeBucket === bucket;
            return (
              <button
                key={`dot-${bucket}`}
                onClick={() => onSelectBucket(bucket)}
                aria-label={label}
                className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full transition-all ${
                  isActive
                    ? "h-5 w-5 ring-2 ring-white/80 bg-white/10"
                    : "h-4 w-4 hover:bg-white/10 hover:ring-1 hover:ring-white/40"
                }`}
                style={{ left: `${dotX}%`, top: `${dotY}%` }}
              />
            );
          })}

          {/* Informativos das fases abaixo de cada bolinha */}
          {STAGES.map(({ bucket, dotX, dotY, stageTitle, stageDesc, titleClass }) => {
            const isActive = activeBucket === bucket;
            return (
              <button
                key={`label-${bucket}`}
                onClick={() => onSelectBucket(bucket)}
                className={`absolute -translate-x-1/2 text-center max-w-[14ch] transition-opacity ${
                  isActive ? "opacity-100" : "opacity-85 hover:opacity-100"
                }`}
                style={{ left: `${dotX}%`, top: `calc(${dotY}% + 14px)` }}
              >
                <div className={`text-[11px] lg:text-[12px] font-bold leading-tight ${titleClass} drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]`}>
                  {stageTitle}
                </div>
                <div className="mt-0.5 text-[9.5px] lg:text-[10.5px] leading-snug text-slate-400 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
                  {stageDesc}
                </div>
              </button>
            );
          })}
        </div>

        {/* Barra inferior */}
        <div className="mx-3 mb-3 md:mx-5 md:mb-5 rounded-2xl border border-white/10 bg-black/55 backdrop-blur-md">
          <div className="grid grid-cols-1 md:grid-cols-[1.1fr_2fr_1fr] gap-3 md:gap-6 p-3 md:p-4 items-center">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-emerald-500/15 p-2 ring-1 ring-emerald-500/30">
                <Target className="h-5 w-5 text-emerald-400" />
              </div>
              <div>
                <div className="text-sm font-semibold text-emerald-300">Nosso objetivo</div>
                <div className="text-[11px] text-slate-400 leading-relaxed">
                  Levar contratos em <span className="text-red-300">risco</span> para a{" "}
                  <span className="text-emerald-300">renovação</span>.
                </div>
              </div>
            </div>

            <div className="flex items-center gap-4">
              <div className="flex flex-col items-end">
                <span className="text-[11px] font-bold uppercase tracking-wider text-red-300/90 [text-shadow:_0_0_8px_rgb(248_113_113_/_0.6)]">
                  Em risco
                </span>
                <span className="font-display text-2xl md:text-3xl font-extrabold text-red-300 tabular-nums leading-none [text-shadow:_0_0_14px_rgb(248_113_113_/_0.75)]">
                  {loading ? "…" : fmt(emRisco)}
                </span>
              </div>
              <div className="relative flex-1 h-2.5 rounded-full bg-white/5 overflow-visible ring-1 ring-white/10">
                <div
                  className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-emerald-500 via-emerald-400 to-emerald-300 shadow-[0_0_18px_rgba(74,222,128,0.7)] transition-all duration-700"
                  style={{ width: `${progresso}%` }}
                />
                <div
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 transition-all duration-700"
                  style={{ left: `${progresso}%` }}
                >
                  <div className="rounded-full bg-emerald-400/15 p-1 ring-1 ring-emerald-300/60 shadow-[0_0_14px_rgba(74,222,128,0.85)]">
                    <Rocket className="h-4 w-4 text-emerald-200 rotate-45" />
                  </div>
                </div>
              </div>
              <div className="flex flex-col items-start">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-300/90 [text-shadow:_0_0_8px_rgb(110_231_183_/_0.6)]">
                  Renovados
                </span>
                <span className="font-display text-2xl md:text-3xl font-extrabold text-emerald-300 tabular-nums leading-none [text-shadow:_0_0_14px_rgb(110_231_183_/_0.75)]">
                  {loading ? "…" : fmt(aRenovar)}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-center md:justify-end gap-3">
              <div className="rounded-lg bg-sky-500/15 p-2 ring-1 ring-sky-500/30">
                <TrendingUp className="h-5 w-5 text-sky-400" />
              </div>
              <div className="text-right">
                <div className="text-[10px] uppercase tracking-wide text-slate-500">Total ativo</div>
                <div className="font-display text-lg md:text-xl font-bold text-slate-100 tabular-nums leading-none">
                  {loading ? "…" : fmt(total)}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
