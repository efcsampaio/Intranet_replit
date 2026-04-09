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
    bg: "bg-blue-900/90 border-b border-blue-400/40",
    icon: Info,
    iconClass: "text-blue-300",
    textClass: "text-blue-100",
    badge: "[INFO]",
    badgeClass: "text-blue-300",
  },
  medio: {
    bg: "bg-amber-700/90 border-b border-amber-400/60",
    icon: AlertTriangle,
    iconClass: "text-amber-200",
    textClass: "text-amber-50 font-semibold",
    badge: "[ATENÇÃO]",
    badgeClass: "text-amber-200",
  },
  alto: {
    bg: "bg-red-700/90 border-b border-red-400/60",
    icon: AlertOctagon,
    iconClass: "text-red-200 animate-pulse",
    textClass: "text-white font-bold",
    badge: "[URGENTE]",
    badgeClass: "text-red-200 animate-pulse",
    style: { boxShadow: "0 2px 12px rgba(220,38,38,0.4)" },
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
      className={`${positionClasses} flex items-center h-9 ${c.bg} overflow-hidden`}
      style={c.style}
    >
      <div className="flex items-center gap-2 px-3 shrink-0">
        <Icon className={`h-4 w-4 ${c.iconClass}`} />
        <span className={`text-xs font-bold ${c.badgeClass}`}>{c.badge}</span>
      </div>

      <div className="flex-1 overflow-hidden">
        <span className={`animate-marquee text-sm ${c.textClass}`}>
          {announcement.message}
        </span>
      </div>
    </div>
  );
};

export default AnnouncementTicker;
