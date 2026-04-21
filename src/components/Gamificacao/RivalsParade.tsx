/**
 * 🐭🐉 Cena "gato e rato": o boneco palito roxo "Conecta" foge desesperado,
 * e o dragão verde "K2", maior e imponente, vem logo atrás cuspindo fogo.
 * Atravessam a tela em linha reta da Largada até a Lenda K2.
 */

/** Boneco palito roxo "Conecta" — pequeno, assustado, fugindo */
/** Boneco "Conecta" cartoon mais realista — atendente fugindo desesperado */
const ConectaStick = () => (
  <svg viewBox="0 0 60 110" className="h-full w-full" aria-hidden>
    <defs>
      <linearGradient id="shirtGrad" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="hsl(270 70% 60%)" />
        <stop offset="100%" stopColor="hsl(270 75% 42%)" />
      </linearGradient>
      <linearGradient id="pantsGrad" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="hsl(220 30% 28%)" />
        <stop offset="100%" stopColor="hsl(220 35% 18%)" />
      </linearGradient>
    </defs>

    {/* sombra no chão */}
    <ellipse cx="30" cy="106" rx="14" ry="2.5" fill="hsl(0 0% 0% / 0.35)" />

    {/* perna de trás (atrás do corpo) */}
    <path d="M28 70 Q22 84 14 100 L20 104 Q26 90 32 76 Z"
          fill="url(#pantsGrad)" stroke="hsl(220 40% 12%)" strokeWidth="0.8" />
    {/* sapato traseiro */}
    <ellipse cx="16" cy="103" rx="5" ry="2.2" fill="hsl(0 0% 8%)" />

    {/* corpo (camisa) */}
    <path d="M16 38 Q30 32 44 38 L46 70 Q30 74 14 70 Z"
          fill="url(#shirtGrad)" stroke="hsl(270 60% 30%)" strokeWidth="1" />
    {/* logo "C" estilizada na camisa */}
    <text x="30" y="56" textAnchor="middle" fontSize="9" fontWeight="bold" fill="hsl(48 95% 60%)" fontFamily="sans-serif">C</text>
    {/* cinto */}
    <rect x="14" y="68" width="32" height="4" fill="hsl(220 40% 12%)" />
    <rect x="28" y="68" width="4" height="4" fill="hsl(48 90% 55%)" />

    {/* calça (frente) */}
    <path d="M14 70 Q22 86 18 102 L26 104 Q30 88 30 78 L34 78 Q34 88 38 104 L46 102 Q42 86 46 70 Z"
          fill="url(#pantsGrad)" stroke="hsl(220 40% 12%)" strokeWidth="0.8" />
    {/* sapatos frontais */}
    <ellipse cx="22" cy="103" rx="5.5" ry="2.5" fill="hsl(0 0% 8%)" />
    <ellipse cx="42" cy="103" rx="5.5" ry="2.5" fill="hsl(0 0% 8%)" />

    {/* braços levantados em pânico */}
    <path d="M16 40 Q4 30 6 14" fill="none" stroke="hsl(30 50% 72%)" strokeWidth="4.2" strokeLinecap="round" />
    <path d="M44 40 Q56 30 54 14" fill="none" stroke="hsl(30 50% 72%)" strokeWidth="4.2" strokeLinecap="round" />
    {/* mãos */}
    <circle cx="6"  cy="13" r="3" fill="hsl(30 50% 72%)" stroke="hsl(30 40% 55%)" strokeWidth="0.6" />
    <circle cx="54" cy="13" r="3" fill="hsl(30 50% 72%)" stroke="hsl(30 40% 55%)" strokeWidth="0.6" />

    {/* pescoço */}
    <rect x="27" y="32" width="6" height="5" fill="hsl(30 50% 72%)" />

    {/* cabeça (oval) */}
    <ellipse cx="30" cy="22" rx="10" ry="11" fill="hsl(30 55% 78%)" stroke="hsl(30 40% 55%)" strokeWidth="0.8" />
    {/* cabelo */}
    <path d="M20 18 Q22 8 30 7 Q38 8 40 18 Q40 14 36 12 Q34 9 30 9 Q26 9 24 12 Q20 14 20 18 Z"
          fill="hsl(25 45% 22%)" />
    {/* tufo levantado de susto */}
    <path d="M28 9 Q30 3 33 9" fill="none" stroke="hsl(25 45% 22%)" strokeWidth="2" strokeLinecap="round" />

    {/* sobrancelhas erguidas */}
    <path d="M23 19 L27 17.5" stroke="hsl(25 45% 22%)" strokeWidth="1.3" strokeLinecap="round" />
    <path d="M33 17.5 L37 19" stroke="hsl(25 45% 22%)" strokeWidth="1.3" strokeLinecap="round" />

    {/* olhos arregalados */}
    <ellipse cx="26" cy="22" rx="2.2" ry="2.6" fill="white" />
    <ellipse cx="34" cy="22" rx="2.2" ry="2.6" fill="white" />
    <circle cx="26" cy="22.5" r="1.1" fill="hsl(220 60% 25%)" />
    <circle cx="34" cy="22.5" r="1.1" fill="hsl(220 60% 25%)" />
    <circle cx="26.4" cy="21.8" r="0.4" fill="white" />
    <circle cx="34.4" cy="21.8" r="0.4" fill="white" />

    {/* boca em "O" de pavor */}
    <ellipse cx="30" cy="28" rx="1.8" ry="2.4" fill="hsl(0 50% 25%)" stroke="hsl(0 50% 18%)" strokeWidth="0.5" />

    {/* gotinhas de suor */}
    <path d="M40 18 Q42 21 41 23 Q39 22 40 18 Z" fill="hsl(200 90% 70%)" opacity="0.85" />
    <path d="M19 20 Q17 23 18 25 Q20 24 19 20 Z" fill="hsl(200 90% 70%)" opacity="0.85" />
  </svg>
);

/** 🐉 Dragão K2 — GRANDE e imponente, com chifres, asas, espinhos e cuspindo fogo */
const K2Dragon = () => (
  <svg viewBox="0 0 200 110" className="h-full w-full" aria-hidden>
    <defs>
      <radialGradient id="fireGrad" cx="20%" cy="50%" r="80%">
        <stop offset="0%"  stopColor="hsl(60 100% 70%)" />
        <stop offset="40%" stopColor="hsl(45 100% 55%)" />
        <stop offset="80%" stopColor="hsl(20 100% 50%)" />
        <stop offset="100%" stopColor="hsl(10 90% 45% / 0)" />
      </radialGradient>
      <linearGradient id="bodyGrad" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="hsl(var(--k2-emerald))" />
        <stop offset="100%" stopColor="hsl(var(--k2-green))" />
      </linearGradient>
    </defs>

    {/* cauda longa */}
    <path d="M5 75 Q-5 55 15 50 Q22 48 28 52" fill="none" stroke="url(#bodyGrad)" strokeWidth="8" strokeLinecap="round" />
    <polygon points="-2,55 -10,48 2,50" fill="hsl(var(--k2-lime))" stroke="hsl(var(--k2-emerald))" strokeWidth="1" />

    {/* corpo grande */}
    <ellipse cx="55" cy="65" rx="42" ry="24" fill="url(#bodyGrad)" stroke="hsl(var(--k2-emerald))" strokeWidth="2" />
    {/* barriga clara */}
    <ellipse cx="55" cy="72" rx="30" ry="13" fill="hsl(var(--k2-lime) / 0.55)" />
    {/* escamas/espinhos nas costas */}
    <polygon points="30,48 36,38 42,48" fill="hsl(var(--k2-lime))" stroke="hsl(var(--k2-emerald))" strokeWidth="1" />
    <polygon points="44,44 52,32 60,44" fill="hsl(var(--k2-lime))" stroke="hsl(var(--k2-emerald))" strokeWidth="1" />
    <polygon points="62,42 72,30 82,42" fill="hsl(var(--k2-lime))" stroke="hsl(var(--k2-emerald))" strokeWidth="1" />

    {/* asa grande aberta */}
    <path d="M50 50 Q60 12 95 22 Q90 30 80 36 Q72 42 64 46 Z"
          fill="hsl(var(--k2-cyan))" stroke="hsl(var(--k2-emerald))" strokeWidth="1.5" opacity="0.92" />
    <path d="M62 30 L66 44 M75 24 L74 40 M86 24 L82 38" stroke="hsl(var(--k2-emerald))" strokeWidth="1" fill="none" />

    {/* patas musculosas */}
    <path d="M36 86 Q34 96 30 106 L42 106 L40 92 Z" fill="url(#bodyGrad)" stroke="hsl(var(--k2-emerald))" strokeWidth="1.5" />
    <path d="M76 86 Q78 96 82 106 L70 106 L72 92 Z" fill="url(#bodyGrad)" stroke="hsl(var(--k2-emerald))" strokeWidth="1.5" />
    {/* garras */}
    <path d="M30 106 L28 110 M34 106 L34 110 M38 106 L40 110" stroke="hsl(var(--k2-header))" strokeWidth="1.5" />
    <path d="M70 106 L68 110 M74 106 L74 110 M78 106 L80 110" stroke="hsl(var(--k2-header))" strokeWidth="1.5" />

    {/* pescoço */}
    <path d="M85 50 Q98 38 110 42" fill="none" stroke="url(#bodyGrad)" strokeWidth="18" strokeLinecap="round" />

    {/* cabeça maior */}
    <ellipse cx="115" cy="42" rx="22" ry="17" fill="url(#bodyGrad)" stroke="hsl(var(--k2-emerald))" strokeWidth="2" />
    {/* chifres ameaçadores */}
    <path d="M106 28 Q100 14 96 8"  stroke="hsl(var(--k2-header))" strokeWidth="3.5" strokeLinecap="round" fill="none" />
    <path d="M118 26 Q120 12 118 4" stroke="hsl(var(--k2-header))" strokeWidth="3.5" strokeLinecap="round" fill="none" />
    {/* sobrancelha brava */}
    <path d="M108 36 L122 38" stroke="hsl(var(--k2-header))" strokeWidth="2.5" strokeLinecap="round" />
    {/* olho furioso */}
    <ellipse cx="118" cy="42" rx="3.5" ry="3" fill="white" />
    <ellipse cx="119" cy="43" rx="2" ry="2.5" fill="hsl(0 90% 45%)" />
    <circle cx="119.5" cy="43.5" r="1" fill="black" />
    {/* narina */}
    <ellipse cx="133" cy="44" rx="1.6" ry="1" fill="hsl(var(--k2-header))" />
    {/* dentes serrilhados */}
    <polygon points="128,52 131,58 134,52" fill="white" stroke="hsl(var(--k2-header))" strokeWidth="0.5" />
    <polygon points="132,51 135,57 138,51" fill="white" stroke="hsl(var(--k2-header))" strokeWidth="0.5" />

    {/* 🔥 jato de fogo GRANDE e pulsante — várias línguas */}
    <g className="k2-fire-breath">
      {/* halo externo (alaranjado, mais opaco) */}
      <path d="M138 50
               Q160 38 180 46
               Q170 50 188 56
               Q172 58 190 64
               Q170 64 184 72
               Q162 68 178 78
               Q156 72 168 82
               Q146 74 156 84
               Q138 76 144 82
               Q132 64 138 50 Z"
            fill="url(#fireGrad)" />
      {/* núcleo amarelo — segunda língua */}
      <path d="M142 54
               Q160 46 178 52
               Q168 56 184 62
               Q166 62 178 70
               Q156 66 168 76
               Q150 70 158 78
               Q140 64 142 54 Z"
            fill="hsl(48 100% 65%)" />
      {/* núcleo claro central */}
      <path d="M146 58
               Q162 52 174 58
               Q164 60 172 66
               Q156 62 164 72
               Q146 64 146 58 Z"
            fill="hsl(55 100% 78%)" />
      {/* faísca brilhante */}
      <circle cx="160" cy="62" r="3"   fill="hsl(60 100% 88%)" />
      <circle cx="172" cy="58" r="1.8" fill="hsl(55 100% 80%)" />
      <circle cx="180" cy="66" r="1.5" fill="hsl(50 100% 75%)" />
    </g>
  </svg>
);

interface Props {
  active: boolean;
}

const RivalsParade = ({ active }: Props) => {
  if (!active) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32 overflow-hidden">
      {/* 🐭 Conecta fugindo (sai bem na frente, mais alto) */}
      <div
        className="k2-rival-runner absolute"
        style={{
          bottom: "44px",
          width: "32px",
          height: "60px",
          animationDuration: "8s",
          animationDelay: "0s",
          zIndex: 2,
        }}
      >
        <div className="k2-rival-trip h-full w-full">
          <ConectaStick />
        </div>
        <div className="absolute -top-4 left-1/2 -translate-x-1/2 text-[9px] font-bold uppercase tracking-wide text-white bg-[hsl(270_75%_45%)] px-1.5 py-0.5 rounded shadow whitespace-nowrap">
          Conecta
        </div>
      </div>

      {/* 🐉 Dragão K2 — sai 1.5s depois para manter ~1cm de gap atrás do Conecta */}
      <div
        className="k2-rival-runner absolute"
        style={{
          bottom: "0px",
          width: "190px",
          height: "108px",
          animationDuration: "8s",
          animationDelay: "2.2s",
          zIndex: 1,
        }}
      >
        <div className="k2-dragon-stomp h-full w-full">
          <K2Dragon />
        </div>
        <div className="absolute -top-1 left-6 text-[11px] font-extrabold uppercase tracking-wider text-k2-header bg-k2-lime px-2 py-0.5 rounded shadow-lg whitespace-nowrap">
          K2 🔥
        </div>
      </div>
    </div>
  );
};

export default RivalsParade;
