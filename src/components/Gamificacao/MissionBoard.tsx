import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Play, RotateCcw, Wifi as WifiIcon } from "lucide-react";
import K2Avatar from "./K2Avatar";
import CityBackdrop from "./CityBackdrop";
import RivalsParade from "./RivalsParade";
import { playPanicSwoosh, playBlinkBeep } from "@/lib/rivalSfx";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  Wifi, Router, Cable, Headset, Building2, ShieldCheck,
  Flag, Zap, Sparkles, Trophy, Target,
} from "lucide-react";

interface BoardStep {
  label: string;
  icon: any;
  points: number;
}

interface MissionBoardProps {
  totalPoints: number;
  goalPoints?: number;
  steps?: BoardStep[];
}

const DEFAULT_STEPS: BoardStep[] = [
  { label: "Largada", icon: Flag, points: 0 },
  { label: "Cabeamento", icon: Cable, points: 100 },
  { label: "Roteador", icon: Router, points: 250 },
  { label: "Atendimento Eficiente", icon: Headset, points: 500 },
  { label: "Novo Condomínio", icon: Building2, points: 800 },
  { label: "Wi-Fi Pro", icon: Wifi, points: 1200 },
  { label: "0 Cancelamentos", icon: ShieldCheck, points: 1700 },
  { label: "Velocidade", icon: Zap, points: 2300 },
  { label: "Lenda K2", icon: Trophy, points: 3000 },
];

// Geometria do zig-zag em coordenadas SVG (viewBox 1000 x 360)
const VB_W = 1000;
const VB_H = 360;
const PAD_X = 60;

/** Calcula posição (x,y) de cada step ao longo da pista zig-zag */
function getStepPositions(count: number) {
  const usable = VB_W - PAD_X * 2;
  const gap = usable / (count - 1);
  return Array.from({ length: count }, (_, i) => {
    const x = PAD_X + gap * i;
    // alterna entre topo e base com curva suave
    const y = i % 2 === 0 ? VB_H - 80 : 80;
    return { x, y };
  });
}

/** Constrói path SVG suave (curvas) que passa pelos pontos */
function buildPath(points: { x: number; y: number }[]) {
  if (points.length === 0) return "";
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const cx1 = prev.x + (curr.x - prev.x) / 2;
    const cy1 = prev.y;
    const cx2 = prev.x + (curr.x - prev.x) / 2;
    const cy2 = curr.y;
    d += ` C ${cx1} ${cy1}, ${cx2} ${cy2}, ${curr.x} ${curr.y}`;
  }
  return d;
}

/** Interpola posição ao longo de um segmento de Bezier cúbico */
function bezierPoint(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number },
  t: number,
) {
  const mt = 1 - t;
  const x = mt ** 3 * p0.x + 3 * mt ** 2 * t * p1.x + 3 * mt * t ** 2 * p2.x + t ** 3 * p3.x;
  const y = mt ** 3 * p0.y + 3 * mt ** 2 * t * p1.y + 3 * mt * t ** 2 * p2.y + t ** 3 * p3.y;
  return { x, y };
}

const MissionBoard = ({
  totalPoints,
  goalPoints,
  steps = DEFAULT_STEPS,
}: MissionBoardProps) => {
  const isMobile = useIsMobile();
  // Demo: anima o carro de 0 até a meta final
  const [demoPoints, setDemoPoints] = useState<number | null>(null);
  const effectivePoints = demoPoints ?? totalPoints;

  useEffect(() => {
    if (demoPoints === null) return;
    const finalGoal = goalPoints ?? steps[steps.length - 1].points;
    if (demoPoints >= finalGoal) return;
    const id = setTimeout(() => {
      setDemoPoints((p) => {
        const cur = p ?? 0;
        // Encontra o segmento atual e avança proporcionalmente ao seu span,
        // assim cada curva leva ~o mesmo tempo (sem "voar" nas iniciais).
        let idx = 0;
        for (let i = 0; i < steps.length; i++) {
          if (cur >= steps[i].points) idx = i;
          else break;
        }
        const next = steps[idx + 1];
        const span = next ? next.points - steps[idx].points : 0;
        // 28 ticks por curva → ritmo igual ao das últimas
        const inc = span > 0 ? Math.max(1, Math.round(span / 28)) : 20;
        return Math.min(finalGoal, cur + inc);
      });
    }, 70);
    return () => clearTimeout(id);
  }, [demoPoints, goalPoints, steps]);

  const positions = useMemo(() => getStepPositions(steps.length), [steps.length]);
  const pathD = useMemo(() => buildPath(positions), [positions]);

  const { currentIndex, progressInSegment } = useMemo(() => {
    let idx = 0;
    for (let i = 0; i < steps.length; i++) {
      if (effectivePoints >= steps[i].points) idx = i;
      else break;
    }
    const next = steps[idx + 1];
    let segProgress = 1;
    if (next) {
      const span = next.points - steps[idx].points;
      segProgress = span > 0 ? (effectivePoints - steps[idx].points) / span : 1;
      segProgress = Math.min(1, Math.max(0, segProgress));
    }
    return { currentIndex: idx, progressInSegment: segProgress };
  }, [effectivePoints, steps]);

  const nextStep = steps[currentIndex + 1];
  const finalGoal = goalPoints ?? steps[steps.length - 1].points;
  const pathProgress = nextStep
    ? Math.min(1, Math.max(0, (currentIndex + progressInSegment) / (steps.length - 1)))
    : 1;

  // 🤡 Quando alcança o final (Lenda K2), dispara a "Parada da Concorrência" por 10s
  const reachedEnd = !nextStep;
  const [rivalsActive, setRivalsActive] = useState(false);
  useEffect(() => {
    if (!reachedEnd) {
      setRivalsActive(false);
      return;
    }
    setRivalsActive(true);
    // 🔊 swoosh de pânico ao iniciar a parada
    playPanicSwoosh();
    // 🔊 bipes sincronizados com o piscar do texto (700ms = mesmo passo da animação)
    const beepInterval = setInterval(() => playBlinkBeep(), 700);
    const t = setTimeout(() => setRivalsActive(false), 10000);
    return () => {
      clearTimeout(t);
      clearInterval(beepInterval);
    };
  }, [reachedEnd]);

  // Posição do carro ao longo da curva atual
  const carPos = useMemo(() => {
    const p0 = positions[currentIndex];
    const p3 = positions[currentIndex + 1];
    if (!p3) return { x: p0.x, y: p0.y };
    const cx1 = p0.x + (p3.x - p0.x) / 2;
    const cy1 = p0.y;
    const cx2 = p0.x + (p3.x - p0.x) / 2;
    const cy2 = p3.y;
    return bezierPoint(p0, { x: cx1, y: cy1 }, { x: cx2, y: cy2 }, p3, progressInSegment);
  }, [positions, currentIndex, progressInSegment]);

  return (
    <div className="relative rounded-2xl border border-k2-cyan/25 bg-gradient-to-br from-k2-header/70 via-k2-header/50 to-k2-emerald/15 backdrop-blur p-4 md:p-6 shadow-lg overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <Target className="h-5 w-5 text-k2-cyan" />
          <div>
            <h3 className="font-bold text-primary-foreground text-base md:text-lg bg-gradient-to-r from-k2-lime via-k2-cyan to-k2-teal bg-clip-text text-transparent leading-tight">
              Ajude a K2 a cabear a cidade!
            </h3>
            <p className="text-[11px] text-muted-foreground -mt-0.5">
              <span className="font-mono text-k2-cyan font-semibold">{currentIndex}</span>
              {" / "}
              <span className="font-mono text-k2-lime">{steps.length - 1}</span>
              {" bairros conectados"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 md:gap-3">
          <div className="text-xs text-muted-foreground">
            <span className="font-mono text-k2-cyan font-bold">{effectivePoints}</span>
            {" / "}
            <span className="font-mono text-k2-lime">{finalGoal}</span>
            {" pts"}
          </div>
          {demoPoints === null ? (
            <Button
              size="sm"
              className="h-8 px-3 bg-k2-green text-primary-foreground hover:bg-k2-emerald border border-k2-lime/40 shadow-sm"
              onClick={() => setDemoPoints(0)}
            >
              <Play className="h-3 w-3 mr-1" /> Demo
            </Button>
          ) : (
            <Button
              size="sm"
              className="h-8 px-3 bg-k2-green text-primary-foreground hover:bg-k2-emerald border border-k2-lime/40 shadow-sm"
              onClick={() => setDemoPoints(null)}
            >
              <RotateCcw className="h-3 w-3 mr-1" /> Reset
            </Button>
          )}
        </div>
      </div>

      {/* Tabuleiro SVG zig-zag com cidade ao fundo */}
      <div className="relative w-full overflow-hidden rounded-xl" style={{ aspectRatio: `${VB_W} / ${VB_H}` }}>
        {/* Cidade cartoon ao entardecer */}
        <CityBackdrop width={VB_W} height={VB_H} positions={positions} currentIndex={currentIndex} />

        {/* 🤡 Concorrência em pânico — só aparece nos 10s após virar Lenda */}
        <RivalsParade active={rivalsActive} />

        <svg
          viewBox={`0 0 ${VB_W} ${VB_H}`}
          className="absolute inset-0 w-full h-full"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id="roadGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="hsl(var(--k2-lime))" />
              <stop offset="50%" stopColor="hsl(var(--k2-cyan))" />
              <stop offset="100%" stopColor="hsl(var(--k2-green))" />
            </linearGradient>
            <filter id="neonGlow">
              <feGaussianBlur stdDeviation="4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Asfalto (linha base escura) */}
          <path
            d={pathD}
            fill="none"
            stroke="hsl(var(--k2-city-ground))"
            strokeWidth="28"
            strokeLinecap="round"
          />
          {/* Borda da pista */}
          <path
            d={pathD}
            fill="none"
            stroke="hsl(var(--k2-cyan))"
            strokeWidth="30"
            strokeLinecap="round"
            opacity="0.2"
          />
          {/* Faixa central tracejada */}
          <path
            d={pathD}
            fill="none"
            stroke="hsl(var(--k2-lime))"
            strokeWidth="1.5"
            strokeDasharray="8 10"
            opacity="0.55"
          />
          {/* Trilha preenchida (gradiente neon) - usa pathLength para progresso */}
          <path
            d={pathD}
            fill="none"
            stroke="url(#roadGrad)"
            strokeWidth="6"
            strokeLinecap="round"
            pathLength={1}
            strokeDasharray={1}
            strokeDashoffset={1 - pathProgress}
            filter="url(#neonGlow)"
            style={{ transition: "stroke-dashoffset 700ms ease" }}
          />
        </svg>

        {/* Marcos (etapas) - sobrepostos em coordenadas % */}
        {steps.map((step, i) => {
          const Icon = step.icon;
          const reached = i <= currentIndex;
          const isCurrent = i === currentIndex;
          const pos = positions[i];
          const leftPct = (pos.x / VB_W) * 100;
          const topPct = (pos.y / VB_H) * 100;
          const isTop = i % 2 !== 0; // y=80 → topo
          return (
            <div
              key={i}
              className="absolute flex flex-col items-center pointer-events-none"
              style={{
                left: `${leftPct}%`,
                top: `${topPct}%`,
                transform: "translate(-50%, -50%)",
              }}
            >
              {/* label acima OU abaixo do ícone para não cruzar a pista */}
              {isTop && (
                <div className="mb-1 text-center">
                  <div className={`text-[10px] md:text-xs font-medium whitespace-nowrap ${reached ? "text-primary-foreground" : "text-muted-foreground"}`}>
                    {step.label}
                  </div>
                  <div className="text-[9px] md:text-[10px] font-mono text-muted-foreground">
                    {step.points}
                  </div>
                </div>
              )}
              <div
                className={`relative h-9 w-9 md:h-10 md:w-10 rounded-full flex items-center justify-center border-2 transition-all ${
                  reached
                    ? "bg-gradient-to-br from-k2-lime via-k2-cyan to-k2-green border-primary-foreground/40 shadow-lg"
                    : "bg-k2-city-building-b border-k2-city-building-a"
                }`}
              >
                <Icon className={`h-4 w-4 md:h-5 md:w-5 ${reached ? "text-primary-foreground" : "text-muted-foreground"}`} />
                {/* Wi-Fi pulsando sobre o bairro conectado */}
                {reached && i > 0 && (
                  <div className="absolute -top-3 -left-3 h-4 w-4 rounded-full bg-k2-cyan/30 flex items-center justify-center animate-pulse">
                    <WifiIcon className="h-2.5 w-2.5 text-primary-foreground" />
                  </div>
                )}
                {isCurrent && (
                  <Sparkles className="absolute -top-2 -right-2 h-3.5 w-3.5 text-k2-lime animate-pulse" />
                )}
                {/* 🎆 Fogos celebrando o bairro recém-cabeado (etapa atual) */}
                {isCurrent && i > 0 && (
                  <div
                    key={`fw-${i}-${currentIndex}`}
                    className="absolute -top-12 left-1/2 -translate-x-1/2 pointer-events-none"
                    aria-hidden
                  >
                    <div className="relative w-16 h-16">
                      {[0, 45, 90, 135, 180, 225, 270, 315].map((deg, idx) => (
                        <span
                          key={idx}
                          className="k2-firework-spark"
                          style={{
                            ["--angle" as any]: `${deg}deg`,
                            ["--color" as any]:
                              idx % 3 === 0 ? "hsl(var(--k2-lime))" : idx % 3 === 1 ? "hsl(var(--k2-cyan))" : "hsl(var(--k2-green))",
                            animationDelay: `${idx * 30}ms`,
                          }}
                        />
                      ))}
                      <span
                        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-[10px] font-bold text-k2-cyan whitespace-nowrap k2-firework-label"
                      >
                        +1 bairro!
                      </span>
                    </div>
                  </div>
                )}
              </div>
              {!isTop && (
                <div className="mt-1 text-center">
                  <div className={`text-[10px] md:text-xs font-medium whitespace-nowrap ${reached ? "text-primary-foreground" : "text-muted-foreground"}`}>
                    {step.label}
                  </div>
                  <div className="text-[9px] md:text-[10px] font-mono text-muted-foreground">
                    {step.points}
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {/* Avatar K2 - posicionado em % conforme a curva, levemente acima da pista */}
        <div
          className="absolute pointer-events-auto"
          style={{
            left: `${(carPos.x / VB_W) * 100}%`,
            top: `${(carPos.y / VB_H) * 100}%`,
            transform: "translate(-50%, -50%)",
            transition: "left 700ms ease, top 700ms ease",
          }}
        >
          <K2Avatar size={isMobile ? 58 : 76} driving interactive />
        </div>
      </div>

      {/* Próxima etapa */}
      {nextStep && (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-k2-cyan/25 bg-k2-green/5 p-3">
          <div className="flex items-center gap-2 text-sm">
            <Sparkles className="h-4 w-4 text-k2-cyan" />
            <span className="text-muted-foreground">Próxima parada:</span>
            <span className="font-semibold text-primary-foreground">{nextStep.label}</span>
          </div>
          <div className="text-xs font-mono text-k2-lime">
            faltam {Math.max(0, nextStep.points - effectivePoints)} pts
          </div>
        </div>
      )}
      {!nextStep && (
        <div className="mt-4 flex items-center justify-center gap-2 rounded-lg border border-k2-cyan/40 bg-gradient-to-r from-k2-lime/10 via-k2-cyan/15 to-k2-green/10 p-3 text-sm">
          <Trophy className="h-4 w-4 text-k2-lime shrink-0" />
          {rivalsActive ? (
            <span className="k2-blink-text font-bold text-k2-orange text-center">
              😱 A concorrência vai enlouquecer!
            </span>
          ) : (
            <span className="text-primary-foreground font-semibold text-center">
              🎉 Cidade 100% K2! Você cabeou todos os bairros e virou uma Lenda!
            </span>
          )}
        </div>
      )}
    </div>
  );
};

export default MissionBoard;
