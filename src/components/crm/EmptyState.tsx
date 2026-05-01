import { LucideIcon } from "lucide-react";
import { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-10 text-center animate-fade-in",
        className,
      )}
    >
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-slate-800/80 to-slate-900/60 border border-white/10 shadow-[0_0_20px_rgba(0,217,163,0.08)]">
        <Icon className="h-7 w-7 text-k2-cyan/70" />
      </div>
      <h3 className="text-base font-semibold text-slate-100 mb-1">{title}</h3>
      {description && (
        <p className="text-sm text-slate-400 max-w-md mx-auto leading-relaxed">{description}</p>
      )}
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}
