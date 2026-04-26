import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";

interface ModalHintProps {
  label?: string;
  expanded?: boolean;
  className?: string;
}

const ModalHint = ({ label = "Clique para ver detalhes", expanded = false, className }: ModalHintProps) => (
  <span
    className={cn(
      "mt-2 inline-flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.14em] text-accent/75 transition-colors group-hover:text-accent",
      className,
    )}
  >
    <ChevronDown className={cn("h-3 w-3 transition-transform duration-300", expanded && "rotate-180")} />
    {label}
  </span>
);

export default ModalHint;