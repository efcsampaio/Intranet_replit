// AcademyTour — Tour guiado no primeiro acesso ao Atlas.
// Modal central em 7 etapas (bem-vindo + 6 módulos). Salva flag no localStorage.
// Só dispara se isTourDone() === false. Usuário pode pular a qualquer momento.
import { useEffect, useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ArrowRight, ArrowLeft, X, Sparkles } from "lucide-react";
import { ACADEMY_MODULES, isTourDone, markTourDone, type AcademyModule } from "./content";
import { cn } from "@/lib/utils";

interface TourStep {
  emoji: string;
  titulo: string;
  frase: string;
  cor: string;
  corSuave: string;
  corBorda: string;
  mod?: AcademyModule;
}

const WELCOME: TourStep = {
  emoji: "🧭",
  titulo: "Bem-vindo ao Atlas",
  frase: "O Atlas é a inteligência comercial da K2 Network. Em 6 telas ele te mostra onde vender, com quem falar e o que fazer a seguir.",
  cor: "text-white",
  corSuave: "bg-slate-800/40",
  corBorda: "border-slate-700",
};

const FINAL: TourStep = {
  emoji: "🚀",
  titulo: "Agora você está pronto",
  frase: "Você já conhece o mapa mental do Atlas. A qualquer momento, clique em 🎓 Como funciona? no topo de cada módulo para reabrir a Academy.",
  cor: "text-emerald-300",
  corSuave: "bg-emerald-500/10",
  corBorda: "border-emerald-500/40",
};

const MODULE_LINES: Record<string, string> = {
  radar: "Aqui encontramos onde vender.",
  fila: "Aqui organizamos os clientes que valem a chamada.",
  maestro: "Aqui executamos as campanhas de WhatsApp.",
  elis: "Aqui a IA conversa e recomenda o plano certo.",
  copilot: "Aqui aprendemos com os resultados do dia.",
  aprendizados: "Aqui vemos como o Atlas evolui a cada campanha.",
};

function buildSteps(): TourStep[] {
  const modSteps: TourStep[] = ACADEMY_MODULES.map((m) => ({
    emoji: m.bannerEmoji,
    titulo: m.nome,
    frase: MODULE_LINES[m.id] ?? m.slogan,
    cor: m.cor,
    corSuave: m.corSuave,
    corBorda: m.corBorda,
    mod: m,
  }));
  return [WELCOME, ...modSteps, FINAL];
}

export function AcademyTour() {
  const [open, setOpen] = useState(false);
  const [idx, setIdx] = useState(0);
  const steps = buildSteps();

  useEffect(() => {
    if (!isTourDone()) {
      // pequeno delay para não competir com a montagem inicial
      const t = setTimeout(() => setOpen(true), 600);
      return () => clearTimeout(t);
    }
  }, []);

  const close = () => {
    markTourDone();
    setOpen(false);
  };

  const step = steps[idx];
  const isLast = idx === steps.length - 1;
  const isFirst = idx === 0;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent
        className="max-w-lg p-0 overflow-hidden bg-[#040c20] border-slate-800 text-slate-100"
        onEscapeKeyDown={close}
      >
        <button
          onClick={close}
          className="absolute top-3 right-3 z-10 h-8 w-8 rounded-full bg-slate-800/60 hover:bg-slate-700 flex items-center justify-center text-slate-300"
          aria-label="Pular tour"
        >
          <X className="h-4 w-4" />
        </button>

        <div className={cn("px-8 pt-10 pb-6 border-b border-slate-800 text-center", step.corSuave)}>
          <div className="flex items-center justify-center gap-1.5 text-xs uppercase tracking-widest text-slate-400 mb-4">
            <Sparkles className="h-3.5 w-3.5" />
            Primeiro acesso · Atlas
          </div>
          <div className={cn(
            "mx-auto h-24 w-24 rounded-3xl border flex items-center justify-center text-6xl mb-4",
            step.corBorda, step.corSuave,
          )}>
            {step.emoji}
          </div>
          <h2 className={cn("text-2xl font-semibold", step.cor)}>{step.titulo}</h2>
        </div>

        <div className="px-8 py-8">
          <p className="text-[15px] leading-relaxed text-slate-200 text-center">
            {step.frase}
          </p>
        </div>

        {/* Progress dots */}
        <div className="px-8 pb-4 flex justify-center gap-1.5">
          {steps.map((_, i) => (
            <span
              key={i}
              className={cn(
                "h-1.5 rounded-full transition-all",
                i === idx ? "w-6 bg-white" : "w-1.5 bg-slate-700",
              )}
            />
          ))}
        </div>

        <div className="px-6 py-4 border-t border-slate-800 flex items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={close}
            className="text-slate-400 hover:text-slate-200 hover:bg-slate-800"
          >
            Pular tour
          </Button>
          <div className="flex gap-2">
            {!isFirst && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIdx((i) => Math.max(0, i - 1))}
                className="border-slate-700 bg-slate-900/40 text-slate-200 hover:bg-slate-800 gap-1.5"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Voltar
              </Button>
            )}
            {isLast ? (
              <Button
                size="sm"
                onClick={close}
                className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 gap-1.5"
              >
                Começar a usar
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={() => setIdx((i) => Math.min(steps.length - 1, i + 1))}
                className="bg-white text-slate-900 hover:bg-slate-100 gap-1.5"
              >
                Próximo <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
