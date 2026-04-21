import { useMemo } from "react";
import K2Avatar from "./K2Avatar";
import {
  Wifi, Router, Cable, Antenna, Signal, Wrench, Award,
  Flag, Zap, Sparkles, Trophy, Target,
} from "lucide-react";

interface BoardStep {
  label: string;
  icon: any;
  points: number;
}

interface MissionBoardProps {
  /** Pontos totais acumulados do usuário */
  totalPoints: number;
  /** Pontos da próxima meta (nível, missão, etc) */
  goalPoints?: number;
  /** Etapas customizadas (caso queira sobrescrever as padrões) */
  steps?: BoardStep[];
}

// Etapas temáticas de provedor de internet — jornada do instalador
const DEFAULT_STEPS: BoardStep[] = [
  { label: "Largada", icon: Flag, points: 0 },
  { label: "Cabeamento", icon: Cable, points: 100 },
  { label: "Roteador", icon: Router, points: 250 },
  { label: "Antena", icon: Antenna, points: 500 },
  { label: "Sinal Forte", icon: Signal, points: 800 },
  { label: "Wi-Fi Pro", icon: Wifi, points: 1200 },
  { label: "Mestre da Rede", icon: Wrench, points: 1700 },
  { label: "Velocidade", icon: Zap, points: 2300 },
  { label: "Lenda K2", icon: Trophy, points: 3000 },
];

/**
 * Tabuleiro estilo board game: o Uno Mille K2 avança por etapas
 * temáticas de provedor de internet, mostrando o progresso visual.
 */
const MissionBoard = ({
  totalPoints,
  goalPoints,
  steps = DEFAULT_STEPS,
}: MissionBoardProps) => {
  const { currentIndex, progressInSegment } = useMemo(() => {
    let idx = 0;
    for (let i = 0; i < steps.length; i++) {
      if (totalPoints >= steps[i].points) idx = i;
      else break;
    }
    const next = steps[idx + 1];
    let segProgress = 1;
    if (next) {
      const span = next.points - steps[idx].points;
      segProgress = span > 0 ? (totalPoints - steps[idx].points) / span : 1;
      segProgress = Math.min(1, Math.max(0, segProgress));
    }
    return { currentIndex: idx, progressInSegment: segProgress };
  }, [totalPoints, steps]);

  const nextStep = steps[currentIndex + 1];
  const finalGoal = goalPoints ?? steps[steps.length - 1].points;

  // Pontos do peão na trilha (em %): cada step ocupa um intervalo igual
  const segmentSize = 100 / (steps.length - 1);
  const carPosition = currentIndex * segmentSize + progressInSegment * segmentSize;

  return (
    <div className="relative rounded-2xl border border-purple-500/30 bg-gradient-to-br from-slate-900/90 via-slate-900/70 to-purple-900/30 backdrop-blur p-5 md:p-6 shadow-[0_0_40px_-10px_rgba(168,85,247,0.4)] overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between mb-5 flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <Target className="h-5 w-5 text-fuchsia-400" />
          <h3 className="font-bold text-white text-lg bg-gradient-to-r from-cyan-300 to-fuchsia-400 bg-clip-text text-transparent">
            Trilha de Conquistas
          </h3>
        </div>
        <div className="text-xs text-slate-400">
          <span className="font-mono text-cyan-300 font-bold">{totalPoints}</span>
          {" / "}
          <span className="font-mono text-fuchsia-300">{finalGoal}</span>
          {" pts"}
        </div>
      </div>

      {/* Tabuleiro */}
      <div className="relative pt-12 pb-2">
        {/* Estrada (linha base) */}
        <div className="relative h-2 mx-4">
          {/* Asfalto */}
          <div className="absolute inset-0 rounded-full bg-slate-800 border border-slate-700/60" />
          {/* Faixa central tracejada */}
          <div
            className="absolute inset-y-0 left-0 right-0 flex items-center"
            aria-hidden
          >
            <div
              className="w-full border-t border-dashed border-yellow-400/40"
            />
          </div>
          {/* Trilha preenchida (gradiente neon) */}
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-cyan-400 via-fuchsia-500 to-purple-500 shadow-[0_0_15px_rgba(217,70,239,0.6)] transition-all duration-700"
            style={{ width: `${carPosition}%` }}
          />
        </div>

        {/* Marcos (etapas) */}
        <div className="absolute inset-x-4 top-12 flex justify-between -translate-y-1/2 pointer-events-none">
          {steps.map((step, i) => {
            const Icon = step.icon;
            const reached = i <= currentIndex;
            const isCurrent = i === currentIndex;
            return (
              <div key={i} className="flex flex-col items-center" style={{ width: 1 }}>
                <div
                  className={`relative -mt-1 h-8 w-8 md:h-9 md:w-9 rounded-full flex items-center justify-center border-2 transition-all ${
                    reached
                      ? "bg-gradient-to-br from-fuchsia-500 to-cyan-500 border-white/40 shadow-[0_0_12px_rgba(217,70,239,0.7)]"
                      : "bg-slate-800 border-slate-700"
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 md:h-4.5 md:w-4.5 ${
                      reached ? "text-white" : "text-slate-600"
                    }`}
                  />
                  {isCurrent && (
                    <Sparkles className="absolute -top-2 -right-2 h-3.5 w-3.5 text-yellow-300 animate-pulse" />
                  )}
                </div>
                <div
                  className={`mt-2 text-[10px] md:text-xs font-medium whitespace-nowrap ${
                    reached ? "text-slate-200" : "text-slate-500"
                  }`}
                >
                  {step.label}
                </div>
                <div className="text-[9px] md:text-[10px] font-mono text-slate-500">
                  {step.points}
                </div>
              </div>
            );
          })}
        </div>

        {/* Avatar (carro K2 3D) */}
        <div
          className="absolute top-12 -translate-y-[70%] transition-all duration-700 ease-out"
          style={{ left: `calc(1rem + ${carPosition}% - 40px)` }}
        >
          <K2Avatar size={80} driving interactive />
        </div>
      </div>

      {/* Próxima etapa */}
      {nextStep && (
        <div className="mt-10 flex items-center justify-between gap-3 rounded-lg border border-cyan-400/20 bg-cyan-500/5 p-3">
          <div className="flex items-center gap-2 text-sm">
            <Sparkles className="h-4 w-4 text-cyan-300" />
            <span className="text-slate-300">Próxima parada:</span>
            <span className="font-semibold text-white">{nextStep.label}</span>
          </div>
          <div className="text-xs font-mono text-fuchsia-300">
            faltam {Math.max(0, nextStep.points - totalPoints)} pts
          </div>
        </div>
      )}
      {!nextStep && (
        <div className="mt-10 flex items-center justify-center gap-2 rounded-lg border border-yellow-400/30 bg-yellow-500/10 p-3 text-sm">
          <Trophy className="h-4 w-4 text-yellow-300" />
          <span className="text-yellow-200 font-semibold">
            Você é uma Lenda K2! 🏆
          </span>
        </div>
      )}
    </div>
  );
};

export default MissionBoard;
