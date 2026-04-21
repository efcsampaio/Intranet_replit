/**
 * 🤡 Bonecos da concorrência atravessando a tela em pânico.
 * Aparecem da esquerda, giram/tropeçam e somem pela direita.
 * Cores remetem às operadoras rivais (roxo, azul, laranja, amarelo).
 */
const RIVALS = [
  { shirt: "hsl(270 70% 50%)", pants: "hsl(270 50% 25%)", delay: "0s",   dur: "3.8s" },
  { shirt: "hsl(220 85% 55%)", pants: "hsl(220 60% 25%)", delay: "0.6s", dur: "4.2s" },
  { shirt: "hsl(25 95% 55%)",  pants: "hsl(25 70% 28%)",  delay: "1.2s", dur: "3.6s" },
  { shirt: "hsl(48 95% 55%)",  pants: "hsl(40 70% 30%)",  delay: "1.8s", dur: "4.0s" },
];

const RivalFigure = ({ shirt, pants }: { shirt: string; pants: string }) => (
  <svg viewBox="0 0 40 64" className="h-full w-full" aria-hidden>
    {/* cabeça */}
    <circle cx="20" cy="10" r="7" fill="hsl(30 45% 75%)" stroke="hsl(0 0% 0% / 0.3)" strokeWidth="0.6" />
    {/* olhos arregalados */}
    <circle cx="17" cy="9" r="1.4" fill="white" />
    <circle cx="23" cy="9" r="1.4" fill="white" />
    <circle cx="17" cy="9.3" r="0.7" fill="black" />
    <circle cx="23" cy="9.3" r="0.7" fill="black" />
    {/* boca em "O" de espanto */}
    <ellipse cx="20" cy="13.5" rx="1.4" ry="1.8" fill="hsl(0 60% 30%)" />
    {/* corpo (camisa) */}
    <path d="M9 20 Q20 17 31 20 L33 40 Q20 43 7 40 Z" fill={shirt} stroke="hsl(0 0% 0% / 0.25)" strokeWidth="0.6" />
    {/* braços agitados */}
    <path d="M9 22 Q2 16 5 8" stroke={shirt} strokeWidth="3.2" fill="none" strokeLinecap="round" />
    <path d="M31 22 Q38 16 35 8" stroke={shirt} strokeWidth="3.2" fill="none" strokeLinecap="round" />
    {/* pernas */}
    <path d="M14 40 Q12 52 10 62" stroke={pants} strokeWidth="3.6" fill="none" strokeLinecap="round" />
    <path d="M26 40 Q28 52 30 62" stroke={pants} strokeWidth="3.6" fill="none" strokeLinecap="round" />
  </svg>
);

interface Props {
  /** se false, não renderiza nada */
  active: boolean;
}

const RivalsParade = ({ active }: Props) => {
  if (!active) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 overflow-hidden">
      {RIVALS.map((r, i) => (
        <div
          key={i}
          className="k2-rival absolute bottom-1"
          style={{
            left: 0,
            width: "44px",
            height: "70px",
            animationDelay: r.delay,
            animationDuration: r.dur,
            top: `${10 + (i % 2) * 18}px`,
          }}
        >
          <div className="k2-rival-wobble h-full w-full">
            <RivalFigure shirt={r.shirt} pants={r.pants} />
          </div>
        </div>
      ))}
    </div>
  );
};

export default RivalsParade;
