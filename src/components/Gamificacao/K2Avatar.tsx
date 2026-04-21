import avatarImg from "@/assets/k2-uno-mille-avatar.png";

interface K2AvatarProps {
  size?: number;
  className?: string;
  glow?: boolean;
  /** Animação de "dirigindo" (bounce + tilt sutil) */
  driving?: boolean;
  /** Reage ao hover do mouse com leve scale */
  interactive?: boolean;
}

/**
 * Avatar do jogador: o icônico Uno Mille K2 em estilo 3D toy/chibi.
 * Animado e interativo, usado como peão no tabuleiro de progresso.
 */
const K2Avatar = ({
  size = 64,
  className = "",
  glow = true,
  driving = true,
  interactive = true,
}: K2AvatarProps) => {
  return (
    <div
      className={`group relative inline-flex items-center justify-center ${className}`}
      style={{ width: size, height: size * 0.72 }}
    >
      {/* Glow neon de fundo */}
      {glow && (
        <>
          <div
            className="absolute inset-0 rounded-full bg-gradient-to-tr from-fuchsia-500/40 via-cyan-400/40 to-purple-500/40 blur-2xl animate-pulse"
            aria-hidden
          />
          <div
            className="absolute inset-x-2 bottom-1 h-2 rounded-full bg-cyan-400/50 blur-md"
            aria-hidden
          />
        </>
      )}

      {/* Sombra "no chão" */}
      <div
        className="absolute bottom-0 left-1/2 -translate-x-1/2 h-1.5 rounded-full bg-black/40 blur-sm"
        style={{ width: size * 0.6 }}
        aria-hidden
      />

      {/* Fumaça do escapamento (sai da traseira = lado esquerdo) */}
      {driving && (
        <div
          className="absolute pointer-events-none"
          style={{ left: "6%", bottom: "18%", width: size * 0.5, height: size * 0.4 }}
          aria-hidden
        >
          <span className="k2-smoke-puff" style={{ animationDelay: "0s" }} />
          <span className="k2-smoke-puff" style={{ animationDelay: "0.45s" }} />
          <span className="k2-smoke-puff" style={{ animationDelay: "0.9s" }} />
          <span className="k2-smoke-puff" style={{ animationDelay: "1.35s" }} />
        </div>
      )}

      {/* Carro (já renderizado virado para a direita) */}
      <img
        src={avatarImg}
        alt="Avatar K2"
        draggable={false}
        className={[
          "relative z-10 w-full h-full object-contain select-none",
          "drop-shadow-[0_8px_12px_rgba(0,0,0,0.55)]",
          driving ? "animate-k2-drive" : "",
          interactive
            ? "transition-transform duration-300 group-hover:scale-110 group-hover:-translate-y-1 cursor-pointer"
            : "",
        ].join(" ")}
        style={{ transformOrigin: "50% 90%" }}
      />

      {/* Estrelas de speed (aparecem no hover) */}
      {interactive && (
        <>
          <div className="absolute top-1 right-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300 text-yellow-300 text-xs">
            ✦
          </div>
          <div className="absolute top-3 right-2 opacity-0 group-hover:opacity-100 transition-opacity duration-500 text-cyan-300 text-[10px]">
            ✦
          </div>
        </>
      )}
    </div>
  );
};

export default K2Avatar;
