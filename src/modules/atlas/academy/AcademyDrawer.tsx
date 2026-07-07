// AcademyDrawer — Side panel do Atlas Academy.
// Estrutura fixa por módulo: O que é / Como pensa / O que devo fazer / Dica / Atenção.
// Nunca modal central — sempre drawer lateral (~35% da tela).
import { useState, useEffect } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ArrowRight, Check, CheckCheck, Lightbulb, AlertTriangle, GraduationCap } from "lucide-react";
import {
  ACADEMY_MODULES,
  ACADEMY_MODULES_BY_ID,
  isModuleCompleted,
  markModuleCompleted,
  type AcademyModuleId,
  type AcademyModule,
} from "./content";
import { cn } from "@/lib/utils";

interface AcademyDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  moduleId: AcademyModuleId;
}

export function AcademyDrawer({ open, onOpenChange, moduleId }: AcademyDrawerProps) {
  const [activeId, setActiveId] = useState<AcademyModuleId>(moduleId);
  const [completed, setCompleted] = useState<boolean>(false);
  const mod = ACADEMY_MODULES_BY_ID[activeId];

  useEffect(() => {
    if (open) {
      setActiveId(moduleId);
      setCompleted(isModuleCompleted(moduleId));
    }
  }, [open, moduleId]);

  useEffect(() => { setCompleted(isModuleCompleted(activeId)); }, [activeId]);

  const handleComplete = () => {
    markModuleCompleted(activeId);
    setCompleted(true);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-[520px] bg-[#040c20] border-slate-800 text-slate-100 p-0 overflow-hidden"
      >
        <ScrollArea className="h-full">
          <div className="flex flex-col">
            {/* Banner */}
            <div className={cn("relative px-6 pt-8 pb-6 border-b border-slate-800", mod.corSuave)}>
              <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-slate-400 mb-3">
                <GraduationCap className="h-3.5 w-3.5" />
                Atlas Academy
              </div>
              <div className="flex items-start gap-4">
                <div
                  className={cn(
                    "h-16 w-16 shrink-0 rounded-2xl border flex items-center justify-center text-4xl",
                    mod.corBorda, mod.corSuave,
                  )}
                  aria-label={mod.bannerCena}
                >
                  {mod.bannerEmoji}
                </div>
                <div className="flex-1 min-w-0">
                  <SheetHeader className="text-left space-y-1">
                    <SheetTitle className={cn("text-2xl font-semibold", mod.cor)}>
                      {mod.nome}
                    </SheetTitle>
                  </SheetHeader>
                  <p className="text-sm text-slate-300 mt-1">{mod.slogan}</p>
                </div>
                {completed && (
                  <Badge variant="outline" className="border-emerald-500/40 text-emerald-300 gap-1">
                    <CheckCheck className="h-3 w-3" /> Concluído
                  </Badge>
                )}
              </div>
            </div>

            <div className="px-6 py-6 space-y-8">
              {/* O que é */}
              <Section title="🎯 O que é este módulo?" cor={mod.cor}>
                <p className="text-[15px] leading-relaxed text-slate-200">{mod.oQueE}</p>
              </Section>

              {/* Como o Atlas pensa */}
              <Section title="🧠 Como o Atlas pensa?" cor={mod.cor}>
                <FluxoCards mod={mod} />
              </Section>

              {/* O que devo fazer */}
              <Section title="✅ O que devo fazer?" cor={mod.cor}>
                <ol className="space-y-2">
                  {mod.oQueDevoFazer.map((step, i) => (
                    <li key={i} className="flex gap-3 items-start">
                      <span className={cn(
                        "h-6 w-6 shrink-0 rounded-full border flex items-center justify-center text-xs font-semibold",
                        mod.corBorda, mod.corSuave, mod.cor,
                      )}>
                        {i + 1}
                      </span>
                      <span className="text-[15px] text-slate-200 leading-relaxed">{step}</span>
                    </li>
                  ))}
                </ol>
              </Section>

              {/* Dica */}
              <div className={cn(
                "rounded-xl border p-4 space-y-2",
                mod.corBorda, mod.corSuave,
              )}>
                <div className={cn("flex items-center gap-2 text-sm font-semibold", mod.cor)}>
                  <Lightbulb className="h-4 w-4" />
                  Dica do Atlas
                </div>
                <p className="text-sm text-slate-200 leading-relaxed">{mod.dica}</p>
              </div>

              {/* Atenção */}
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-amber-300">
                  <AlertTriangle className="h-4 w-4" />
                  Atenção
                </div>
                <p className="text-sm text-slate-200 leading-relaxed">{mod.atencao}</p>
              </div>

              {/* CTA entendi */}
              <Button
                onClick={handleComplete}
                disabled={completed}
                className={cn(
                  "w-full gap-2",
                  completed
                    ? "bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/20 border border-emerald-500/40"
                    : "bg-white text-slate-900 hover:bg-slate-100",
                )}
              >
                {completed ? (
                  <><CheckCheck className="h-4 w-4" /> Módulo concluído</>
                ) : (
                  <><Check className="h-4 w-4" /> Entendi este módulo</>
                )}
              </Button>

              {/* Navegador entre módulos */}
              <div className="pt-4 border-t border-slate-800 space-y-3">
                <div className="text-xs uppercase tracking-widest text-slate-500">
                  Outros módulos do Atlas
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {ACADEMY_MODULES.filter((m) => m.id !== activeId).map((m) => {
                    const done = isModuleCompleted(m.id);
                    return (
                      <button
                        key={m.id}
                        onClick={() => setActiveId(m.id)}
                        className={cn(
                          "text-left rounded-lg border px-3 py-2.5 transition",
                          "border-slate-800 bg-slate-900/40 hover:bg-slate-900",
                          "flex items-center gap-2",
                        )}
                      >
                        <span className="text-xl">{m.bannerEmoji}</span>
                        <span className="flex-1 min-w-0">
                          <span className={cn("block text-sm font-medium truncate", m.cor)}>
                            {m.nome}
                          </span>
                          <span className="block text-[11px] text-slate-500 truncate">
                            {done ? "✓ concluído" : m.slogan}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  );
}

function Section({ title, cor, children }: { title: string; cor: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className={cn("text-sm font-semibold uppercase tracking-wider", cor)}>{title}</h3>
      {children}
    </section>
  );
}

function FluxoCards({ mod }: { mod: AcademyModule }) {
  return (
    <div className="flex flex-col gap-2">
      {mod.fluxo.map((step, i) => (
        <div key={i} className="flex flex-col items-stretch gap-2">
          <div className={cn(
            "flex items-center gap-3 rounded-lg border px-3 py-2.5",
            mod.corBorda, mod.corSuave,
          )}>
            <span className="text-2xl">{step.emoji}</span>
            <span className="text-sm font-medium text-slate-100">{step.label}</span>
          </div>
          {i < mod.fluxo.length - 1 && (
            <div className="flex justify-center py-0.5">
              <ArrowRight className={cn("h-4 w-4 rotate-90", mod.cor)} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
