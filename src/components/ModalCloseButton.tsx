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
      "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border/40 bg-background/20 text-muted-foreground transition-colors hover:bg-accent/10 hover:text-accent focus:outline-none focus:ring-2 focus:ring-ring/70",
      className,
    )}
  >
    <X className="h-4 w-4" />
  </button>
);

export default ModalCloseButton;