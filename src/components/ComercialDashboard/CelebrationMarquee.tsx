import { useEffect, useMemo, useState } from "react";
import { PartyPopper, Sparkles, Trophy } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

interface CelebrationMarqueeProps {
  instalacoes: number;
  threshold?: number;
  /** Período (opcional) para exibir no texto */
  periodo?: string;
}

/**
 * Marquee de celebração que aparece quando batemos a meta de instalações
 * no período (default 700). Posicionado logo abaixo do header global,
 * com confetes, brilho dourado e animações em loop.
 *
 * Usa apenas Tailwind + keyframes já existentes/inline para não depender
 * de libs extras (confetti, framer-motion etc.).
 */
const CONFETTI_COLORS = [
  "#fbbf24", // amber-400
  "#f59e0b", // amber-500
  "#34d399", // emerald-400
  "#22d3ee", // cyan-400
  "#a78bfa", // violet-400
  "#f472b6", // pink-400
  "#fb7185", // rose-400
];

const CelebrationMarquee = ({
  instalacoes,
  threshold = 700,
  periodo,
}: CelebrationMarqueeProps) => {
  // Override temporário: manter visível até 02/06/2026 (inclusive),
  // independentemente do total. Após essa data, volta a depender do threshold.
  const hojeSP = new Date(
    new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }),
  );
  const forcarAte = new Date(2026, 5, 2, 23, 59, 59); // 02/06/2026 fim do dia
  const forcado = hojeSP <= forcarAte;
  const visible = forcado || instalacoes >= threshold;
  const { user } = useAuth();
  const role = user?.role;

  // Re-trigger entry animation ao alternar visibilidade
  const [mountKey, setMountKey] = useState(0);
  useEffect(() => {
    if (visible) setMountKey((k) => k + 1);
  }, [visible]);

  // Dispara push festivo 1x por (período + threshold) — apenas admin aciona.
  useEffect(() => {
    if (!visible || role !== "admin") return;
    const key = `k2-meta-push:${threshold}:${periodo || "sem-periodo"}`;
    if (typeof window === "undefined") return;
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, String(Date.now()));
    supabase.functions
      .invoke("celebration-push", { body: { instalacoes, periodo } })
      .catch((err) => {
        console.warn("[CelebrationMarquee] push falhou", err);
        localStorage.removeItem(key);
      });
  }, [visible, role, instalacoes, threshold, periodo]);

  const confetti = useMemo(
    () =>
      Array.from({ length: 28 }).map((_, i) => ({
        left: `${(i / 28) * 100 + Math.random() * 2}%`,
        delay: `${Math.random() * 4}s`,
        duration: `${3 + Math.random() * 3}s`,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        size: 4 + Math.round(Math.random() * 4),
        rotate: `${Math.random() * 360}deg`,
      })),
    [mountKey],
  );

  if (!visible) return null;

  const mensagem =
    `🎉  META BATIDA!  ${instalacoes} instalações${periodo ? ` em ${periodo}` : ""}  •  ` +
    `Parabéns, equipe K2! 🏆  •  Vamos pra cima do próximo recorde 🚀  •  `;

  return (
    <>
      {/* keyframes locais — evita mexer no tailwind.config */}
      <style>{`
        @keyframes k2-confetti-fall {
          0%   { transform: translateY(-120%) rotate(0deg); opacity: 0; }
          10%  { opacity: 1; }
          100% { transform: translateY(420%) rotate(720deg); opacity: 0; }
        }
        @keyframes k2-celebrate-shimmer {
          0%   { background-position: 0% 50%; }
          100% { background-position: 200% 50%; }
        }
        @keyframes k2-celebrate-marquee {
          0%   { transform: translateX(0%); }
          100% { transform: translateX(-50%); }
        }
        @keyframes k2-celebrate-pop {
          0%   { transform: scale(0.6) translateY(-8px); opacity: 0; }
          60%  { transform: scale(1.05) translateY(0); opacity: 1; }
          100% { transform: scale(1) translateY(0); opacity: 1; }
        }
        @keyframes k2-celebrate-sparkle {
          0%, 100% { transform: scale(1) rotate(0deg); opacity: 0.9; }
          50%      { transform: scale(1.25) rotate(20deg); opacity: 1; }
        }
        @keyframes k2-celebrate-glow {
          0%, 100% { box-shadow: 0 0 18px rgba(251,191,36,0.45), 0 0 40px rgba(251,191,36,0.25); }
          50%      { box-shadow: 0 0 28px rgba(251,191,36,0.75), 0 0 70px rgba(251,191,36,0.45); }
        }
      `}</style>

      <div
        key={mountKey}
        className="relative overflow-hidden h-12 flex items-center"
        style={{
          background:
            "linear-gradient(90deg, #78350f 0%, #b45309 20%, #d97706 40%, #f59e0b 60%, #d97706 80%, #78350f 100%)",
          backgroundSize: "200% 100%",
          animation:
            "k2-celebrate-shimmer 6s linear infinite, k2-celebrate-glow 2.2s ease-in-out infinite",
          borderTop: "1px solid rgba(255,215,120,0.5)",
          borderBottom: "1px solid rgba(255,215,120,0.5)",
        }}
        role="status"
        aria-live="polite"
      >
        {/* Confetes */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {confetti.map((c, i) => (
            <span
              key={i}
              className="absolute top-0 block rounded-[1px]"
              style={{
                left: c.left,
                width: c.size,
                height: c.size * 1.6,
                background: c.color,
                transform: `rotate(${c.rotate})`,
                animation: `k2-confetti-fall ${c.duration} linear ${c.delay} infinite`,
                boxShadow: `0 0 6px ${c.color}`,
              }}
            />
          ))}
        </div>

        {/* Selo lateral */}
        <div
          className="relative z-10 flex items-center gap-2 px-3 shrink-0 text-amber-50"
          style={{ animation: "k2-celebrate-pop 0.6s ease-out both" }}
        >
          <Trophy
            className="h-5 w-5 text-amber-200 drop-shadow"
            style={{ animation: "k2-celebrate-sparkle 1.4s ease-in-out infinite" }}
          />
          <span className="text-xs font-extrabold tracking-wider text-amber-100 drop-shadow">
            [META 700+]
          </span>
          <Sparkles
            className="h-4 w-4 text-yellow-200"
            style={{ animation: "k2-celebrate-sparkle 1.8s ease-in-out infinite" }}
          />
        </div>

        {/* Marquee */}
        <div className="relative z-10 flex-1 overflow-hidden">
          <div
            className="flex whitespace-nowrap text-sm font-bold text-amber-50 drop-shadow"
            style={{ animation: "k2-celebrate-marquee 22s linear infinite" }}
          >
            <span className="px-6">{mensagem}</span>
            <span className="px-6">{mensagem}</span>
          </div>
          <div className="pointer-events-none absolute inset-y-0 left-0 w-16 bg-gradient-to-r from-amber-900/80 to-transparent" />
          <div className="pointer-events-none absolute inset-y-0 right-0 w-16 bg-gradient-to-l from-amber-900/80 to-transparent" />
        </div>

        <div
          className="relative z-10 flex items-center gap-2 px-3 shrink-0 text-amber-50"
          style={{ animation: "k2-celebrate-pop 0.6s ease-out 0.1s both" }}
        >
          <PartyPopper
            className="h-5 w-5 text-amber-100"
            style={{ animation: "k2-celebrate-sparkle 1.2s ease-in-out infinite" }}
          />
        </div>
      </div>
    </>
  );
};

export default CelebrationMarquee;
