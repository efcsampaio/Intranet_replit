export type StageKey =
  | "none"
  | "welcome_sent"
  | "welcome_confirmed"
  | "confirmation_sent"
  | "confirmation_confirmed"
  | "tech_sent"
  | "tech_ack"
  | "finished"
  | "reschedule_requested";

interface ProgressCircleBarProps {
  currentStage: StageKey;
  /**
   * Status da rotina de antecipação. Quando preenchido, adiciona o passo
   * "Antecipação" no início da barra. Apenas para clientes que receberam
   * o convite de antecipação.
   */
  anticipationStatus?: string | null;
}

const BASE_STEPS = [
  "Msg boas vindas",
  "Confirmação",
  "Técnico em deslocamento",
  "Finalizada",
];

function stageToCompleted(stage: StageKey): number {
  switch (stage) {
    case "welcome_sent":
    case "welcome_confirmed":
      return 1;
    case "confirmation_sent":
      return 1;
    case "confirmation_confirmed":
      return 2;
    case "tech_sent":
      return 2;
    case "tech_ack":
      return 3;
    case "finished":
      return 4;
    default:
      return 0;
  }
}

export function ProgressCircleBar({ currentStage, anticipationStatus }: ProgressCircleBarProps) {
  // Quando o cliente solicitou reagendamento, mostramos apenas o badge dedicado.
  if (currentStage === "reschedule_requested") {
    return (
      <div className="w-full min-w-[320px]">
        <div className="flex w-full items-center justify-center rounded-full border border-red-500/40 bg-red-500/15 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-red-300 shadow-inner animate-pulse">
          ⚠ Reagendamento solicitado
        </div>
      </div>
    );
  }

  const hasAntecipacao = !!anticipationStatus;
  const steps = hasAntecipacao ? ["Antecipação", ...BASE_STEPS] : BASE_STEPS;

  let completed = stageToCompleted(currentStage);
  if (hasAntecipacao) {
    // invited / wants_anticipate → passo "Antecipação" amarelo (current); demais cinzas
    // declined / anticipated → passo "Antecipação" verde (concluído); fluxo segue
    const antDone =
      anticipationStatus === "declined" || anticipationStatus === "anticipated";
    completed = antDone ? 1 + completed : 0;
  }

  return (
    <div className="w-full min-w-[320px]">
      <div className="flex w-full overflow-hidden rounded-full border border-white/10 shadow-inner">
        {steps.map((label, index) => {
          const stepIndex = index + 1;
          let bg = "bg-slate-800";
          let text = "text-slate-400";
          let extra = "";
          if (completed >= stepIndex) {
            bg = "bg-emerald-500";
            text = "text-white";
          } else if (completed + 1 === stepIndex) {
            bg = "bg-yellow-500";
            text = "text-slate-900";
            // pulsa o passo de antecipação enquanto aguarda resposta do cliente
            if (hasAntecipacao && index === 0) extra = "animate-pulse";
          }
          const isFirst = index === 0;
          const isLast = index === steps.length - 1;
          return (
            <div
              key={label}
              className={`flex-1 px-2 py-1.5 text-center text-[10px] font-bold leading-tight transition-colors ${bg} ${text} ${extra} ${
                !isFirst ? "border-l border-black/20" : ""
              } ${!isLast ? "border-r border-black/10" : ""}`}
              title={label}
            >
              <span className="block truncate">{label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default ProgressCircleBar;
