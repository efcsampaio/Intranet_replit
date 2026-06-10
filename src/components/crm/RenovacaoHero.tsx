import rocketAsset from "@/assets/renovacao-rocket.jpeg.asset.json";
import type { RenovacaoBucket, RenovacaoKpis } from "@/hooks/useRenovacaoContratos";

interface Props {
  kpis?: RenovacaoKpis;
  loading?: boolean;
  activeBucket: RenovacaoBucket | "todos";
  onSelectBucket: (b: RenovacaoBucket) => void;
}

// Posições (em % da imagem 1536x1023) onde os números originais estão.
// Sobrepomos nossos números reais por cima — mantendo o visual do foguete.
const COMPARTMENTS: Array<{
  bucket: RenovacaoBucket;
  x: number; // % horizontal (centro)
  y: number; // % vertical  (centro do número grande)
  glow: string;
}> = [
  { bucket: "vencido",   x: 25.0, y: 43.5, glow: "shadow-[0_0_30px_rgba(248,113,113,0.55)]" },
  { bucket: "vence_30d", x: 34.2, y: 43.5, glow: "shadow-[0_0_30px_rgba(251,146,60,0.55)]" },
  { bucket: "vence_60d", x: 42.4, y: 43.5, glow: "shadow-[0_0_30px_rgba(250,204,21,0.45)]" },
  { bucket: "vence_90d", x: 51.5, y: 43.5, glow: "shadow-[0_0_30px_rgba(56,189,248,0.55)]" },
  { bucket: "acima_90d", x: 60.2, y: 43.5, glow: "shadow-[0_0_30px_rgba(74,222,128,0.55)]" },
];

const COMPARTMENT_COLORS: Record<RenovacaoBucket, string> = {
  vencido: "text-red-300",
  vence_30d: "text-orange-300",
  vence_60d: "text-yellow-200",
  vence_90d: "text-sky-300",
  acima_90d: "text-emerald-300",
  sem_vencimento: "text-slate-300",
};

function fmt(n?: number): string {
  if (n == null) return "—";
  return n.toLocaleString("pt-BR");
}

export function RenovacaoHero({ kpis, loading, activeBucket, onSelectBucket }: Props) {
  const emRisco = (kpis?.vencido ?? 0) + (kpis?.vence_30d ?? 0);
  const aRenovar = kpis?.acima_90d ?? 0;
  const total = kpis?.total ?? 0;
  const progresso = total > 0 ? Math.min(100, Math.round(((total - emRisco) / total) * 100)) : 0;

  return (
    <div
      className="relative w-full overflow-hidden rounded-3xl border border-white/10 bg-[#06070d]"
      style={{ aspectRatio: "1536 / 1023" }}
    >
      {/* Imagem base do foguete */}
      <img
        src={rocketAsset.url}
        alt="Jornada da renovação"
        className="absolute inset-0 h-full w-full object-cover select-none pointer-events-none"
        draggable={false}
      />

      {/* Cobre a tag "Sync increment" do canto superior direito da imagem (visual) */}
      <div className="absolute top-[5.5%] right-[3%] h-[5%] w-[14%] rounded-xl bg-[#06070d]" aria-hidden />

      {/* Overlays clicáveis nos 5 compartimentos */}
      {COMPARTMENTS.map(({ bucket, x, y, glow }) => {
        const count = kpis?.[bucket] ?? 0;
        const isActive = activeBucket === bucket;
        return (
          <button
            key={bucket}
            onClick={() => onSelectBucket(bucket)}
            aria-label={`Filtrar por ${bucket}`}
            className={`group absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center justify-center
              rounded-xl px-3 py-2 transition-all duration-300
              ${isActive ? "ring-2 ring-k2-cyan/70 bg-black/40 backdrop-blur-sm scale-105" : "hover:scale-110 hover:bg-black/30 hover:backdrop-blur-sm"}
            `}
            style={{ left: `${x}%`, top: `${y}%`, minWidth: "8.5%" }}
          >
            <span
              className={`font-display font-bold tabular-nums leading-none ${COMPARTMENT_COLORS[bucket]} ${glow} drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)]`}
              style={{ fontSize: "clamp(14px, 2.2vw, 38px)" }}
            >
              {loading ? "…" : fmt(count)}
            </span>
          </button>
        );
      })}

      {/* Cobre os números originais da barra inferior */}
      {/* "Em risco" valor */}
      <div
        className="absolute -translate-x-1/2 -translate-y-1/2 flex items-baseline justify-center rounded-md bg-[#0c1419] px-2"
        style={{ left: "49.8%", top: "87.2%", minWidth: "9%" }}
      >
        <span
          className="font-display font-bold tabular-nums text-red-300 drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]"
          style={{ fontSize: "clamp(14px, 1.9vw, 30px)" }}
        >
          {loading ? "…" : fmt(emRisco)}
        </span>
      </div>

      {/* "A renovar" valor */}
      <div
        className="absolute -translate-x-1/2 -translate-y-1/2 flex items-baseline justify-center rounded-md bg-[#0c1419] px-2"
        style={{ left: "84.6%", top: "87.2%", minWidth: "5%" }}
      >
        <span
          className="font-display font-bold tabular-nums text-emerald-300 drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]"
          style={{ fontSize: "clamp(14px, 1.9vw, 30px)" }}
        >
          {loading ? "…" : fmt(total - emRisco)}
        </span>
      </div>

      {/* Barra de progresso por cima da barra estática (mostra avanço real) */}
      <div
        className="absolute h-[1%] rounded-full bg-emerald-400/80 shadow-[0_0_12px_rgba(74,222,128,0.7)] transition-all duration-700"
        style={{
          left: "55%",
          top: "88.3%",
          width: `${Math.max(2, (progresso / 100) * 24)}%`,
        }}
        aria-hidden
      />
    </div>
  );
}
