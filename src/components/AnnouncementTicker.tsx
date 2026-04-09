import { Info, AlertTriangle, AlertOctagon } from "lucide-react";
import type { LucideIcon } from "lucide-react";

interface Announcement {
  message: string;
  level: "baixo" | "medio" | "alto";
  active: boolean;
}

interface AnnouncementTickerProps {
  announcement: Announcement | null;
  /** When true, renders inline (relative) instead of fixed for previews */
  preview?: boolean;
}

const levelConfig: Record<
  Announcement["level"],
  {
    bg: string;
    icon: LucideIcon;
    iconClass: string;
    textClass: string;
    badge: string;
    badgeClass: string;
    style?: React.CSSProperties;
  }
> = {
  baixo: {
    bg: "bg-gradient-to-r from-blue-950/95 via-blue-900/90 to-blue-950/95 border-b border-blue-400/40",
    icon: Info,
    iconClass: "text-blue-300",
    textClass: "text-blue-100",
    badge: "[INFO]",
    badgeClass: "text-blue-300",
  },
  medio: {
    bg: "bg-gradient-to-r from-amber-900/95 via-amber-800/90 to-amber-900/95 border-b border-amber-400/60",
    icon: AlertTriangle,
    iconClass: "text-amber-200",
    textClass: "text-amber-50 font-semibold",
    badge: "[ATENÇÃO]",
    badgeClass: "text-amber-200",
  },
  alto: {
    bg: "bg-gradient-to-r from-red-900/95 via-red-800/90 to-red-900/95 border-b border-red-400/60",
    icon: AlertOctagon,
    iconClass: "text-red-200 animate-pulse",
    textClass: "text-white font-bold",
    badge: "[URGENTE]",
    badgeClass: "text-red-200 animate-pulse",
    style: { boxShadow: "0 2px 18px rgba(220,38,38,0.55)" },
  },
};

const AnnouncementTicker = ({ announcement, preview }: AnnouncementTickerProps) => {
  if (!announcement || !announcement.active) return null;

  const c = levelConfig[announcement.level];
  const Icon = c.icon;

  const positionClasses = preview
    ? "relative"
    : "fixed top-16 left-0 right-0 z-[39]";

  return (
    <div
      className={`${positionClasses} flex items-center h-10 px-1 ${c.bg} overflow-hidden`}
      style={c.style}
    >
      <div className="flex items-center gap-2 px-3 shrink-0">
        <Icon className={`h-4 w-4 ${c.iconClass}`} />
        <span className={`text-xs font-bold ${c.badgeClass}`}>{c.badge}</span>
      </div>

      <div className="relative flex-1 overflow-hidden">
        <span className={`animate-marquee text-sm ${c.textClass}`}>
          {announcement.message}
        </span>
        <div className="pointer-events-none absolute inset-y-0 left-0 w-12 bg-gradient-to-r from-black/40 to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-black/40 to-transparent" />
      </div>
    </div>
  );
};

export default AnnouncementTicker;
