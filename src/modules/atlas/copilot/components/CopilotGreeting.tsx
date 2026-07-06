import { Sparkles } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";

function greetPrefix() {
  const h = new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hour12: false });
  const hour = parseInt(h, 10);
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

export interface Counts { critica: number; alta: number; media: number; baixa: number; }

export function CopilotGreeting({ counts }: { counts: Counts }) {
  const { user } = useAuth();
  const nome = user?.name?.split(" ")?.[0] ?? "por aqui";
  const totalAcao = counts.critica + counts.alta + counts.media;
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-white/10 bg-gradient-to-br from-[#0a1836] to-[#040c20] p-6">
      <div className="rounded-xl bg-k2-cyan/15 p-3">
        <Sparkles className="h-6 w-6 text-k2-cyan" />
      </div>
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold text-white">{greetPrefix()}, {nome}.</h1>
        <p className="mt-1 text-sm text-white/70">
          {totalAcao === 0
            ? "Nenhuma oportunidade nova no momento. O Copilot avisará quando algo relevante aparecer."
            : <>Hoje o Atlas encontrou <b className="text-white">{counts.critica}</b> oportunidades críticas, <b className="text-white">{counts.alta}</b> de alta prioridade e <b className="text-white">{counts.media}</b> médias.</>}
        </p>
      </div>
    </div>
  );
}
