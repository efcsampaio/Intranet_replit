import rocketAsset from "@/assets/rocket-v2.png.asset.json";
import type { RenovacaoBucket, RenovacaoKpis } from "@/hooks/useRenovacaoContratos";
import { Target, TrendingUp, Rocket } from "lucide-react";

interface Props {
  kpis?: RenovacaoKpis;
  loading?: boolean;
  activeBucket: RenovacaoBucket | "todos";
  onSelectBucket: (b: RenovacaoBucket) => void;
}

// Centros (x, y em % da imagem 1584x672) de cada compartimento — seguem a
// inclinação real do foguete (~ -3°, subindo da esquerda para a direita).
const ROCKET_TILT_DEG = -3.2;
const COMPARTMENTS: Array<{
  bucket: RenovacaoBucket;
  label: string;
  sub: string;
  x: number;
  y: number;
  textClass: string;
  labelClass: string;
  stageTitle: string;
  stageDesc: string;
  dotClass: string;
  titleClass: string;
}> = [
  { bucket: "vencido",   x: 26.8, y: 53.0, label: "VENCIDOS",  sub: "Já venceram",        textClass: "text-red-300 [text-shadow:_0_0_12px_rgb(248_113_113_/_0.9)]",      labelClass: "text-red-300 [text-shadow:_0_0_8px_rgb(248_113_113_/_0.8)]",     stageTitle: "Contratos vencidos", stageDesc: "Nosso ponto de partida. Urgência máxima para evitar perdas.", dotClass: "bg-red-400 shadow-[0_0_10px_rgb(248_113_113_/_0.9)]",      titleClass: "text-red-300" },
  { bucket: "vence_30d", x: 37.1, y: 51.5, label: "30 DIAS",   sub: "Urgência alta",      textClass: "text-orange-300 [text-shadow:_0_0_12px_rgb(253_186_116_/_0.9)]", labelClass: "text-orange-300 [text-shadow:_0_0_8px_rgb(253_186_116_/_0.8)]", stageTitle: "Ação imediata",      stageDesc: "Contratos que vencem em até 30 dias. Foco total.",            dotClass: "bg-orange-400 shadow-[0_0_10px_rgb(253_186_116_/_0.9)]", titleClass: "text-orange-300" },
  { bucket: "vence_60d", x: 47.0, y: 50.0, label: "60 DIAS",   sub: "Janela ideal",       textClass: "text-yellow-200 [text-shadow:_0_0_12px_rgb(253_224_71_/_0.9)]",  labelClass: "text-yellow-200 [text-shadow:_0_0_8px_rgb(253_224_71_/_0.8)]",  stageTitle: "Momento ideal",      stageDesc: "A janela perfeita para abordar e gerar valor.",               dotClass: "bg-yellow-300 shadow-[0_0_10px_rgb(253_224_71_/_0.9)]",  titleClass: "text-yellow-200" },
  { bucket: "vence_90d", x: 56.4, y: 48.5, label: "90 DIAS",   sub: "Preparar abordagem", textClass: "text-sky-300 [text-shadow:_0_0_12px_rgb(125_211_252_/_0.9)]",   labelClass: "text-sky-300 [text-shadow:_0_0_8px_rgb(125_211_252_/_0.8)]",   stageTitle: "Preparação",         stageDesc: "Planeje a abordagem e fortaleça o relacionamento.",           dotClass: "bg-sky-300 shadow-[0_0_10px_rgb(125_211_252_/_0.9)]",    titleClass: "text-sky-300" },
  { bucket: "acima_90d", x: 65.8, y: 47.0, label: "+ 90 DIAS", sub: "Sem urgência",       textClass: "text-emerald-300 [text-shadow:_0_0_12px_rgb(110_231_183_/_0.9)]", labelClass: "text-emerald-300 [text-shadow:_0_0_8px_rgb(110_231_183_/_0.8)]", stageTitle: "Oportunidade",       stageDesc: "Contratos sem urgência, mas que constroem receita recorrente.", dotClass: "bg-emerald-300 shadow-[0_0_10px_rgb(110_231_183_/_0.9)]", titleClass: "text-emerald-300" },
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
      {/* ===================== Versão MOBILE (sem foguete) ===================== */}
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
          {COMPARTMENTS.map(({ bucket, label, sub, textClass, labelClass }) => {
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
                <span className={`text-[10px] font-bold uppercase tracking-wider ${labelClass}`}>
                  {label}
                </span>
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
              <span className="text-[9px] uppercase tracking-wide text-slate-500">Renovar</span>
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

      {/* ===================== Versão DESKTOP (com foguete) ===================== */}
      <div className="hidden md:block relative w-full bg-gradient-to-b from-[#0a1832] via-[#040c20] to-[#02060f]">

      {/* Rocket area — reduzido proporcionalmente para dar espaço à timeline abaixo */}
      <div className="relative mx-auto w-[94%]" style={{ aspectRatio: "1584 / 672" }}>
        <img
          src={rocketAsset.url}
          alt="Foguete da renovação"
          className="absolute inset-0 h-full w-full object-contain select-none pointer-events-none"
          draggable={false}
        />

        {/* Título sobre o canto superior esquerdo (fora dos compartimentos) */}
        <div className="absolute top-[4%] left-[3%] right-auto max-w-[42%]">
          <h2 className="font-display text-lg md:text-2xl lg:text-3xl text-white leading-tight drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]">
            Impulsione cada contrato.
          </h2>
          <h2 className="font-display text-lg md:text-2xl lg:text-3xl text-emerald-300 leading-tight drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]">
            Alcance a renovação.
          </h2>
          <p className="text-[11px] md:text-xs text-slate-300/90 mt-1 drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]">
            A jornada em etapas — clique numa fase para filtrar.
          </p>
        </div>

        {/* Números + legendas dentro de cada compartimento — inclinados como o foguete */}
        {COMPARTMENTS.map(({ bucket, x, y, label, sub, textClass, labelClass }) => {
          const count = kpis?.[bucket] ?? 0;
          const isActive = activeBucket === bucket;
          return (
            <button
              key={bucket}
              onClick={() => onSelectBucket(bucket)}
              aria-label={`Filtrar por ${label}`}
              className={`absolute flex flex-col items-center justify-center px-2 py-1 rounded-lg transition-all duration-300 ${
                isActive
                  ? "ring-2 ring-white/60 bg-black/15 backdrop-blur-[1px]"
                  : "hover:bg-black/10"
              }`}
              style={{
                left: `${x}%`,
                top: `${y}%`,
                transform: `translate(-50%, -50%) rotate(${ROCKET_TILT_DEG}deg) scale(${isActive ? 1.1 : 1})`,
                transformOrigin: "center",
              }}
            >
              <span
                className={`font-display font-extrabold tabular-nums leading-none ${textClass} drop-shadow-[0_2px_4px_rgba(0,0,0,0.55)]`}
                style={{ fontSize: "clamp(14px, 1.9vw, 30px)" }}
              >
                {loading ? "…" : fmt(count)}
              </span>
              <span
                className={`mt-1 font-bold uppercase tracking-wider ${labelClass} drop-shadow-[0_1px_3px_rgba(0,0,0,0.7)]`}
                style={{ fontSize: "clamp(9px, 0.9vw, 13px)" }}
              >
                {label}
              </span>
              <span
                className={`${labelClass} opacity-90 font-semibold`}
                style={{ fontSize: "clamp(9px, 0.8vw, 12px)" }}
              >
                {sub}
              </span>
            </button>
          );
        })}
      </div>

      {/* Timeline pontilhada (arco ascendente) com informativos das fases */}
      <div className="px-6 lg:px-10 -mt-2 pb-4">
        <div className="relative">
          {/* Posições normalizadas (0-100) acompanhando a inclinação do foguete:
              y diminui (sobe) da esquerda para a direita. */}
          {(() => {
            const points = [
              { x: 11, y: 78 },
              { x: 28, y: 58 },
              { x: 47, y: 46 },
              { x: 65, y: 32 },
              { x: 82, y: 18 },
            ];
            const path = `M ${points[0].x} ${points[0].y} ` +
              points.slice(1).map((p, i) => {
                const prev = points[i];
                const cx = (prev.x + p.x) / 2;
                return `Q ${cx} ${prev.y} ${p.x} ${p.y}`;
              }).join(" ");

            return (
              <>
                {/* SVG da curva pontilhada — overlay; svg em si não captura clique */}
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  className="absolute inset-x-0 top-0 w-full h-[110px] pointer-events-none"
                  aria-hidden
                >
                  <path
                    d={path}
                    fill="none"
                    stroke="rgba(255,255,255,0.28)"
                    strokeWidth="0.5"
                    strokeDasharray="1.2 1.6"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>

                {/* Dots posicionados sobre a curva */}
                <div className="relative h-[110px]">
                  {COMPARTMENTS.map(({ bucket, dotClass }, i) => {
                    const isActive = activeBucket === bucket;
                    const p = points[i];
                    return (
                      <button
                        key={`dot-${bucket}`}
                        onClick={() => onSelectBucket(bucket)}
                        aria-label={bucket}
                        className="absolute -translate-x-1/2 -translate-y-1/2"
                        style={{ left: `${p.x}%`, top: `${p.y}%` }}
                      >
                        <span
                          className={`block rounded-full ring-2 ring-black/40 transition-transform ${dotClass} ${
                            isActive ? "h-3.5 w-3.5 scale-110" : "h-3 w-3 hover:scale-110"
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>

                {/* Textos abaixo, alinhados com cada dot */}
                <div className="relative h-[88px]">
                  {COMPARTMENTS.map(({ bucket, stageTitle, stageDesc, titleClass }, i) => {
                    const isActive = activeBucket === bucket;
                    const p = points[i];
                    return (
                      <button
                        key={`label-${bucket}`}
                        onClick={() => onSelectBucket(bucket)}
                        className={`absolute -translate-x-1/2 top-0 max-w-[18ch] text-left transition-opacity ${
                          isActive ? "opacity-100" : "opacity-90 hover:opacity-100"
                        }`}
                        style={{ left: `${p.x}%` }}
                      >
                        <div className={`text-[12px] font-bold ${titleClass}`}>
                          {stageTitle}
                        </div>
                        <div className="mt-1 text-[10.5px] leading-snug text-slate-400">
                          {stageDesc}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            );
          })()}
        </div>
      </div>


      {/* Barra inferior */}
      <div className="mx-3 mb-3 md:mx-5 md:mb-5 rounded-2xl border border-white/10 bg-black/55 backdrop-blur-md">
        <div className="grid grid-cols-1 md:grid-cols-[1.1fr_2fr_1fr] gap-3 md:gap-6 p-3 md:p-4 items-center">
          {/* Objetivo */}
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

          {/* Progresso */}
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
              {/* Pequeno foguete cavalgando a barra */}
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

          {/* Total */}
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
