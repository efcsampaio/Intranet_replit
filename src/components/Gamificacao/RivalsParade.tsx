/**
 * 🐭🐉 Cena "gato e rato": o boneco palito roxo "Conecta" foge desesperado,
 * e o dragão verde "K2" vem logo atrás, soltando fogo. Atravessam a tela
 * em linha reta da Largada até a Lenda K2.
 */

/** Boneco palito roxo "Conecta" — pequeno, assustado, fugindo */
const ConectaStick = () => (
  <svg viewBox="0 0 30 56" className="h-full w-full" aria-hidden>
    <circle cx="15" cy="7" r="6" fill="none" stroke="hsl(270 75% 55%)" strokeWidth="2.2" />
    <circle cx="13" cy="6" r="0.9" fill="hsl(270 75% 55%)" />
    <circle cx="17" cy="6" r="0.9" fill="hsl(270 75% 55%)" />
    <ellipse cx="15" cy="9.5" rx="1" ry="1.4" fill="none" stroke="hsl(270 75% 55%)" strokeWidth="1.2" />
    <line x1="15" y1="13" x2="15" y2="34" stroke="hsl(270 75% 55%)" strokeWidth="2.2" strokeLinecap="round" />
    {/* braços pra cima (pânico) */}
    <line x1="15" y1="17" x2="5"  y2="6"  stroke="hsl(270 75% 55%)" strokeWidth="2.2" strokeLinecap="round" />
    <line x1="15" y1="17" x2="25" y2="6"  stroke="hsl(270 75% 55%)" strokeWidth="2.2" strokeLinecap="round" />
    <line x1="15" y1="34" x2="7"  y2="52" stroke="hsl(270 75% 55%)" strokeWidth="2.2" strokeLinecap="round" />
    <line x1="15" y1="34" x2="23" y2="52" stroke="hsl(270 75% 55%)" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);

/** Dragão K2 — maior, verde/cyan, com chifres, asa e fogo saindo da boca */
const K2Dragon = () => (
  <svg viewBox="0 0 90 70" className="h-full w-full" aria-hidden>
    {/* cauda */}
    <path d="M8 50 Q2 38 14 32" fill="none" stroke="hsl(var(--k2-green))" strokeWidth="5" strokeLinecap="round" />
    <polygon points="2,38 -2,32 4,34" fill="hsl(var(--k2-lime))" />
    {/* corpo */}
    <ellipse cx="36" cy="42" rx="26" ry="15" fill="hsl(var(--k2-green))" stroke="hsl(var(--k2-emerald))" strokeWidth="1.5" />
    {/* barriga */}
    <ellipse cx="36" cy="46" rx="18" ry="8" fill="hsl(var(--k2-lime) / 0.5)" />
    {/* asa */}
    <path d="M30 30 Q38 12 50 24 Q44 28 38 32 Z" fill="hsl(var(--k2-cyan))" stroke="hsl(var(--k2-emerald))" strokeWidth="1.2" />
    {/* patas correndo */}
    <line x1="24" y1="55" x2="20" y2="68" stroke="hsl(var(--k2-emerald))" strokeWidth="3.5" strokeLinecap="round" />
    <line x1="48" y1="55" x2="52" y2="68" stroke="hsl(var(--k2-emerald))" strokeWidth="3.5" strokeLinecap="round" />
    {/* cabeça */}
    <ellipse cx="64" cy="34" rx="14" ry="11" fill="hsl(var(--k2-green))" stroke="hsl(var(--k2-emerald))" strokeWidth="1.5" />
    {/* chifres */}
    <path d="M58 25 L55 16" stroke="hsl(var(--k2-emerald))" strokeWidth="2.5" strokeLinecap="round" />
    <path d="M66 24 L66 14" stroke="hsl(var(--k2-emerald))" strokeWidth="2.5" strokeLinecap="round" />
    {/* olho bravo */}
    <circle cx="66" cy="32" r="2.2" fill="white" />
    <circle cx="66.5" cy="32.5" r="1.2" fill="black" />
    <path d="M62 28 L70 30" stroke="black" strokeWidth="1.2" strokeLinecap="round" />
    {/* dentes */}
    <polygon points="74,38 76,42 72,40" fill="white" />
    <polygon points="76,36 78,40 74,38" fill="white" />
    {/* fogo saindo da boca */}
    <path d="M78 36 Q86 32 88 38 Q84 38 88 42 Q82 42 86 46 Q80 44 82 48 Q76 44 78 36 Z"
          fill="hsl(var(--k2-orange))" stroke="hsl(45 100% 55%)" strokeWidth="1" />
    <path d="M80 38 Q84 36 86 40 Q83 40 84 43 Q80 41 80 38 Z" fill="hsl(48 100% 60%)" />
  </svg>
);

interface Props {
  active: boolean;
}

const RivalsParade = ({ active }: Props) => {
  if (!active) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 overflow-hidden">
      {/* 🐭 Conecta fugindo (sai na frente) */}
      <div
        className="k2-rival-runner absolute"
        style={{
          bottom: "10px",
          width: "32px",
          height: "60px",
          animationDuration: "5.5s",
          animationDelay: "0s",
        }}
      >
        <div className="k2-rival-trip h-full w-full">
          <ConectaStick />
        </div>
        <div className="absolute -top-4 left-1/2 -translate-x-1/2 text-[9px] font-bold uppercase tracking-wide text-white bg-[hsl(270_75%_45%)] px-1.5 py-0.5 rounded shadow whitespace-nowrap">
          Conecta
        </div>
      </div>

      {/* 🐉 Dragão K2 perseguindo (sai logo atrás) */}
      <div
        className="k2-rival-runner absolute"
        style={{
          bottom: "6px",
          width: "78px",
          height: "70px",
          animationDuration: "5.5s",
          animationDelay: "0.7s",
        }}
      >
        <div className="k2-dragon-stomp h-full w-full">
          <K2Dragon />
        </div>
        <div className="absolute -top-3 left-1/2 -translate-x-1/2 text-[10px] font-bold uppercase tracking-wide text-k2-header bg-k2-lime px-1.5 py-0.5 rounded shadow whitespace-nowrap">
          K2 🔥
        </div>
      </div>
    </div>
  );
};

export default RivalsParade;
