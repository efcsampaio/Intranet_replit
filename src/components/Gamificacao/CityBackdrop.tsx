interface CityBackdropProps {
  /** Largura/altura do viewBox SVG (mesmas do MissionBoard) */
  width: number;
  height: number;
  /** Posições (x,y) de cada etapa na pista — postes ficam logo abaixo */
  positions: { x: number; y: number }[];
  /** Índice da etapa atual conquistada */
  currentIndex: number;
}

/**
 * Cidade cartoon ao entardecer servindo de fundo para a Trilha de Conquistas.
 * Cada etapa tem um poste de fibra que ACENDE quando o carro passa,
 * conectado por um cabo K2 (cyan/teal) que sai da pista.
 */
const CityBackdrop = ({ width, height, positions, currentIndex }: CityBackdropProps) => {
  // Silhuetas de prédios distribuídas no fundo (entardecer)
  const buildings = [
    { x: 20, w: 70, h: 110, windows: 3, hue: "hsl(var(--k2-city-building-a))" },
    { x: 110, w: 55, h: 80, windows: 2, hue: "hsl(var(--k2-city-building-b))" },
    { x: 180, w: 90, h: 140, windows: 4, hue: "hsl(var(--k2-city-building-a))" },
    { x: 290, w: 60, h: 95, windows: 2, hue: "hsl(var(--k2-city-building-b))" },
    { x: 370, w: 85, h: 125, windows: 3, hue: "hsl(var(--k2-city-building-a))" },
    { x: 475, w: 65, h: 105, windows: 3, hue: "hsl(var(--k2-city-building-b))" },
    { x: 560, w: 95, h: 150, windows: 4, hue: "hsl(var(--k2-city-building-a))" },
    { x: 675, w: 55, h: 88, windows: 2, hue: "hsl(var(--k2-city-building-b))" },
    { x: 750, w: 80, h: 120, windows: 3, hue: "hsl(var(--k2-city-building-a))" },
    { x: 850, w: 70, h: 100, windows: 3, hue: "hsl(var(--k2-city-building-b))" },
    { x: 935, w: 50, h: 78, windows: 2, hue: "hsl(var(--k2-city-building-a))" },
  ];

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="absolute inset-0 w-full h-full pointer-events-none"
      preserveAspectRatio="none"
      aria-hidden
    >
      <defs>
        {/* Céu ao entardecer: roxo profundo → laranja queimado no horizonte */}
        <linearGradient id="duskSky" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="hsl(var(--k2-city-sky-top))" />
          <stop offset="55%" stopColor="hsl(var(--k2-city-sky-mid))" />
          <stop offset="82%" stopColor="hsl(var(--k2-city-horizon))" />
          <stop offset="100%" stopColor="hsl(var(--k2-green))" stopOpacity="0.45" />
        </linearGradient>
        {/* Glow da janela acesa */}
        <radialGradient id="windowGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fde047" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#facc15" stopOpacity="0" />
        </radialGradient>
        {/* Glow do poste cabeado (verde K2) */}
        <radialGradient id="poleGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="hsl(var(--k2-cyan))" stopOpacity="0.9" />
          <stop offset="100%" stopColor="hsl(var(--k2-cyan))" stopOpacity="0" />
        </radialGradient>
        {/* Cabo K2 (verde K2 → teal) */}
        <linearGradient id="k2Cable" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="hsl(var(--k2-lime))" />
          <stop offset="45%" stopColor="hsl(var(--k2-cyan))" />
          <stop offset="100%" stopColor="hsl(var(--k2-green))" />
        </linearGradient>
      </defs>

      {/* Céu */}
      <rect x="0" y="0" width={width} height={height} fill="url(#duskSky)" />

      {/* Sol/lua no horizonte */}
      <circle cx={width * 0.78} cy={height * 0.55} r="22" fill="hsl(var(--k2-lime))" opacity="0.35" />
      <circle cx={width * 0.78} cy={height * 0.55} r="38" fill="hsl(var(--k2-cyan))" opacity="0.14" />

      {/* Estrelinhas no topo */}
      {[...Array(18)].map((_, i) => {
        const x = (i * 53) % width;
        const y = (i * 17) % (height * 0.35);
        return <circle key={`s-${i}`} cx={x} cy={y} r="0.8" fill="hsl(var(--k2-lime))" opacity={0.4 + (i % 3) * 0.12} />;
      })}

      {/* Skyline distante (silhuetas) */}
      <g opacity="0.85">
        {buildings.map((b, i) => {
          const baseY = height * 0.78;
          return (
            <g key={`b-${i}`}>
              <rect x={b.x} y={baseY - b.h} width={b.w} height={b.h} fill={b.hue} />
              {/* janelinhas — algumas acesas (douradas) outras apagadas */}
              {[...Array(b.windows)].map((_, row) =>
                [...Array(2)].map((_, col) => {
                  const wx = b.x + 8 + col * (b.w / 2 - 4);
                  const wy = baseY - b.h + 12 + row * 22;
                  const lit = (i + row + col) % 3 === 0;
                  return (
                    <rect
                      key={`w-${i}-${row}-${col}`}
                      x={wx}
                      y={wy}
                      width="10"
                      height="12"
                      fill={lit ? "hsl(var(--k2-lime))" : "hsl(var(--k2-dark))"}
                      opacity={lit ? 0.85 : 0.6}
                    />
                  );
                }),
              )}
            </g>
          );
        })}
      </g>

      {/* Chão (asfalto/calçada) */}
      <rect x="0" y={height * 0.78} width={width} height={height * 0.22} fill="hsl(var(--k2-city-ground))" opacity="0.92" />
      <line
        x1="0"
        y1={height * 0.78}
        x2={width}
        y2={height * 0.78}
        stroke="hsl(var(--k2-cyan))"
        strokeWidth="0.8"
        opacity="0.4"
      />

      {/* Postes K2 em cada etapa — acendem quando cabeados */}
      {positions.map((pos, i) => {
        const cabled = i <= currentIndex;
        // Poste fica logo abaixo do ponto da etapa, alinhado ao chão
        const groundY = height * 0.78;
        const poleX = pos.x;
        const poleTop = pos.y + 28; // logo abaixo do ícone da etapa
        const poleBottom = groundY;
        const cableLen = Math.max(1, poleTop - pos.y);

        return (
          <g key={`pole-${i}`}>
            {/* Trilho do cabo (sempre visível, tracejado cinza) */}
            <line
              x1={poleX}
              y1={pos.y}
              x2={poleX}
              y2={poleTop}
              stroke="hsl(var(--k2-city-building-a))"
              strokeWidth="1"
              strokeDasharray="3 3"
              opacity="0.4"
            />
            {/* Cabo K2 que CRESCE da pista até o poste quando cabeado */}
            <line
              x1={poleX}
              y1={pos.y}
              x2={poleX}
              y2={poleTop}
              stroke="url(#k2Cable)"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeDasharray={cableLen}
              strokeDashoffset={cabled ? 0 : cableLen}
              opacity={cabled ? 0.95 : 0}
              style={{
                transition: "stroke-dashoffset 700ms ease, opacity 300ms ease",
                filter: cabled ? "drop-shadow(0 0 3px hsl(var(--k2-cyan)))" : undefined,
              }}
            />
            {/* Faísca pulsando na ponta quando o cabo acabou de chegar */}
            {cabled && i === currentIndex && (
              <circle
                cx={poleX}
                cy={poleTop}
                r="3"
                fill="hsl(var(--k2-cyan))"
                style={{
                  animation: "k2-spark-pulse 900ms ease-out 1",
                  transformOrigin: `${poleX}px ${poleTop}px`,
                }}
              />
            )}
            {/* Mastro do poste */}
            <line
              x1={poleX}
              y1={poleTop}
              x2={poleX}
              y2={poleBottom}
              stroke={cabled ? "hsl(var(--muted-foreground))" : "hsl(var(--k2-city-building-a))"}
              strokeWidth="1.5"
            />
            {/* Braço do poste (lâmpada) */}
            <line
              x1={poleX}
              y1={poleTop + 6}
              x2={poleX + 10}
              y2={poleTop + 6}
              stroke={cabled ? "hsl(var(--muted-foreground))" : "hsl(var(--k2-city-building-a))"}
              strokeWidth="1.5"
            />
            {/* Lâmpada */}
            <circle
              cx={poleX + 10}
              cy={poleTop + 8}
              r={cabled ? 3.5 : 2.5}
              fill={cabled ? "hsl(var(--k2-lime))" : "hsl(var(--k2-city-building-a))"}
              style={{ transition: "all 600ms ease" }}
            />
            {cabled && (
              <>
                {/* Halo de luz da lâmpada */}
                <circle cx={poleX + 10} cy={poleTop + 8} r="14" fill="url(#windowGlow)" />
                {/* Halo cyan no chão (cabeado K2) */}
                <ellipse cx={poleX} cy={groundY + 2} rx="22" ry="4" fill="url(#poleGlow)" opacity="0.7" />
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
};

export default CityBackdrop;
