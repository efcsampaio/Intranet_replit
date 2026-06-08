import { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

type Tone = "neutral" | "success" | "info" | "warning" | "danger" | "highlight";

const toneStyles: Record<
  Tone,
  { iconWrap: string; iconColor: string; valueColor: string; cardAccent: string }
> = {
  neutral: {
    iconWrap: "bg-slate-800/60 border-white/10",
    iconColor: "text-slate-300",
    valueColor: "text-slate-100",
    cardAccent: "hover:border-white/20",
  },
  success: {
    iconWrap: "bg-k2-cyan/10 border-k2-cyan/30 shadow-[0_0_16px_rgba(0,217,163,0.18)]",
    iconColor: "text-k2-cyan",
    valueColor: "text-k2-cyan",
    cardAccent: "hover:border-k2-cyan/30",
  },
  info: {
    iconWrap: "bg-k2-blue-accent/10 border-k2-blue-accent/30",
    iconColor: "text-k2-blue-accent",
    valueColor: "text-k2-blue-accent",
    cardAccent: "hover:border-k2-blue-accent/30",
  },
  warning: {
    iconWrap: "bg-amber-500/10 border-amber-500/30",
    iconColor: "text-amber-400",
    valueColor: "text-amber-400",
    cardAccent: "hover:border-amber-500/30",
  },
  danger: {
    iconWrap: "bg-destructive/10 border-destructive/30",
    iconColor: "text-destructive",
    valueColor: "text-destructive",
    cardAccent: "hover:border-destructive/30",
  },
  highlight: {
    iconWrap: "bg-emerald-500/10 border-emerald-500/30 shadow-[0_0_18px_rgba(16,185,129,0.18)]",
    iconColor: "text-emerald-400",
    valueColor: "text-emerald-400",
    cardAccent: "border-emerald-500/30 hover:border-emerald-400/50 bg-emerald-500/[0.03]",
  },
};

interface KpiCardProps {
  label: string;
  value: number | string;
  icon: LucideIcon;
  tone?: Tone;
  description?: string;
  extra?: string;
  delay?: number;
}

export function KpiCard({
  label,
  value,
  icon: Icon,
  tone = "neutral",
  description,
  extra,
  delay = 0,
}: KpiCardProps) {
  const s = toneStyles[tone];
  return (
    <div
      className={cn(
        "rounded-2xl bg-slate-900/60 border border-white/10 p-4 backdrop-blur transition-all duration-300 animate-fade-in hover:bg-slate-900/80",
        s.cardAccent,
      )}
      style={{ animationDelay: `${delay}s` }}
    >
      <div className="flex items-start justify-between mb-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
          {label}
        </span>
        <div
          className={cn(
            "flex h-8 w-8 items-center justify-center rounded-lg border transition-transform duration-300 hover:scale-110",
            s.iconWrap,
          )}
        >
          <Icon className={cn("h-4 w-4", s.iconColor)} />
        </div>
      </div>
      <div className={cn("text-xl md:text-2xl font-semibold leading-tight", s.valueColor)}>
        {value}
      </div>
      {extra && <div className="text-xs text-emerald-400 font-medium mt-0.5">{extra}</div>}
      {description && <p className="text-[11px] text-slate-500 mt-1">{description}</p>}
    </div>
  );
}
