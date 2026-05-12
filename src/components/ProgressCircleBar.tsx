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
}

const STEPS = [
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

export function ProgressCircleBar({ currentStage }: ProgressCircleBarProps) {
  // Quando o cliente solicitou reagendamento, mostramos apenas o badge dedicado —
  // os demais passos só fazem sentido na nova data agendada.
  if (currentStage === "reschedule_requested") {
    return (
      <div className="w-full min-w-[320px]">
        <div className="flex w-full items-center justify-center rounded-full border border-red-500/40 bg-red-500/15 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-red-300 shadow-inner animate-pulse">
          ⚠ Reagendamento solicitado
        </div>
      </div>
    );
  }

  const completed = stageToCompleted(currentStage);

  return (
    <div className="w-full min-w-[320px]">
      <div className="flex w-full overflow-hidden rounded-full border border-white/10 shadow-inner">
        {STEPS.map((label, index) => {
          const stepIndex = index + 1;
          let bg = "bg-slate-800";
          let text = "text-slate-400";
          if (completed >= stepIndex) {
            bg = "bg-emerald-500";
            text = "text-white";
          } else if (completed + 1 === stepIndex) {
            bg = "bg-yellow-500";
            text = "text-slate-900";
          }
          const isFirst = index === 0;
          const isLast = index === STEPS.length - 1;
          return (
            <div
              key={label}
              className={`flex-1 px-2 py-1.5 text-center text-[10px] font-bold leading-tight transition-colors ${bg} ${text} ${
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
