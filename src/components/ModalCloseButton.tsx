import { X } from "lucide-react";

import { cn } from "@/lib/utils";

interface ModalCloseButtonProps {
  onClick: () => void;
  className?: string;
  label?: string;
}

const ModalCloseButton = ({ onClick, className, label = "Fechar modal" }: ModalCloseButtonProps) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={label}
    title={label}
    className={cn(
      "absolute right-3 top-3 z-20 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-destructive/60 bg-destructive/15 text-destructive shadow-[0_0_18px_hsl(var(--destructive)/0.25)] transition-colors hover:bg-destructive/25 hover:text-destructive focus:outline-none focus:ring-2 focus:ring-destructive/70",
      className,
    )}
  >
    <X className="h-4 w-4" />
  </button>
);

export default ModalCloseButton;