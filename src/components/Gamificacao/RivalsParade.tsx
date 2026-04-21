/**
 * 🤡 Bonecos palito da concorrência atravessando a tela em pânico.
 * Entram 1 a 1 da esquerda (Largada) e correm em linha reta até a direita (Lenda K2),
 * tropeçando e gesticulando. Cores remetem às operadoras rivais.
 */

const RIVALS = [
  { color: "hsl(270 75% 55%)", delay: 0.0,  dur: 4.5 }, // roxo
  { color: "hsl(220 85% 58%)", delay: 1.6,  dur: 4.5 }, // azul
  { color: "hsl(25 95% 55%)",  delay: 3.2,  dur: 4.5 }, // laranja
  { color: "hsl(48 95% 55%)",  delay: 4.8,  dur: 4.5 }, // amarelo
];

/** Boneco palito assustado, com bracinhos pra cima */
const StickFigure = ({ color }: { color: string }) => (
  <svg viewBox="0 0 30 56" className="h-full w-full" aria-hidden>
    {/* cabeça */}
    <circle cx="15" cy="7" r="6" fill="none" stroke={color} strokeWidth="2.2" />
    {/* olhos arregalados */}
    <circle cx="13" cy="6" r="0.9" fill={color} />
    <circle cx="17" cy="6" r="0.9" fill={color} />
    {/* boca em "O" */}
    <ellipse cx="15" cy="9.5" rx="1" ry="1.4" fill="none" stroke={color} strokeWidth="1.2" />
    {/* tronco */}
    <line x1="15" y1="13" x2="15" y2="34" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
    {/* braços pra cima (pânico) */}
    <line x1="15" y1="17" x2="5"  y2="6"  stroke={color} strokeWidth="2.2" strokeLinecap="round" />
    <line x1="15" y1="17" x2="25" y2="6"  stroke={color} strokeWidth="2.2" strokeLinecap="round" />
    {/* pernas correndo */}
    <line x1="15" y1="34" x2="7"  y2="52" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
    <line x1="15" y1="34" x2="23" y2="52" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);

interface Props {
  /** se false, não renderiza nada */
  active: boolean;
}

const RivalsParade = ({ active }: Props) => {
  if (!active) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 overflow-hidden">
      {RIVALS.map((r, i) => (
        <div
          key={i}
          className="k2-rival-runner absolute"
          style={{
            // alturas levemente diferentes para não sobrepor
            bottom: `${4 + (i % 2) * 6}px`,
            width: "32px",
            height: "60px",
            animationDelay: `${r.delay}s`,
            animationDuration: `${r.dur}s`,
          }}
        >
          <div className="k2-rival-trip h-full w-full">
            <StickFigure color={r.color} />
          </div>
        </div>
      ))}
    </div>
  );
};

export default RivalsParade;
