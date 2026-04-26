import { Sparkles } from "lucide-react";

import { cn } from "@/lib/utils";

interface ModalHintProps {
  label?: string;
  className?: string;
}

const ModalHint = ({ label = "+ informações", className }: ModalHintProps) => (
  <span
    className={cn(
      "mt-3 inline-flex items-center gap-1.5 rounded-full border border-accent/35 bg-accent/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-accent shadow-[0_0_18px_hsl(var(--accent)/0.16)] transition-colors group-hover:bg-accent/15",
      className,
    )}
  >
    <Sparkles className="h-3 w-3" />
    {label}
  </span>
);

export default ModalHint;