// AcademyButton — botão discreto "🎓 Como funciona?" no topo direito de cada módulo.
// Ao clicar, abre o AcademyDrawer para o módulo atual.
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { GraduationCap } from "lucide-react";
import { AcademyDrawer } from "./AcademyDrawer";
import type { AcademyModuleId } from "./content";
import { cn } from "@/lib/utils";

interface AcademyButtonProps {
  moduleId: AcademyModuleId;
  className?: string;
  variant?: "solid" | "ghost";
}

export function AcademyButton({ moduleId, className, variant = "ghost" }: AcademyButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => setOpen(true)}
        className={cn(
          "gap-1.5 h-8 text-xs font-medium border",
          variant === "ghost"
            ? "border-slate-700 bg-slate-900/40 text-slate-200 hover:bg-slate-800 hover:text-white"
            : "border-white/30 bg-white/10 text-white hover:bg-white/20",
          className,
        )}
      >
        <GraduationCap className="h-3.5 w-3.5" />
        Como funciona?
      </Button>
      <AcademyDrawer open={open} onOpenChange={setOpen} moduleId={moduleId} />
    </>
  );
}
