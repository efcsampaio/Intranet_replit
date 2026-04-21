import avatarImg from "@/assets/k2-uno-mille-avatar.jpeg";

interface K2AvatarProps {
  size?: number;
  className?: string;
  glow?: boolean;
}

/**
 * Avatar do jogador: o icônico Uno Mille K2 com escada e bagageiro.
 * Usado como peão no tabuleiro de progresso.
 */
const K2Avatar = ({ size = 56, className = "", glow = true }: K2AvatarProps) => {
  return (
    <div
      className={`relative inline-flex items-center justify-center ${className}`}
      style={{ width: size, height: size }}
    >
      {glow && (
        <div
          className="absolute inset-0 rounded-full bg-cyan-400/40 blur-xl animate-pulse"
          aria-hidden
        />
      )}
      <img
        src={avatarImg}
        alt="Avatar K2"
        className="relative z-10 w-full h-full object-contain drop-shadow-[0_4px_8px_rgba(0,0,0,0.5)]"
        style={{ mixBlendMode: "normal" }}
      />
    </div>
  );
};

export default K2Avatar;
