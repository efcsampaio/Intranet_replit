export type StageKey =
  | "none"
  | "welcome_sent"
  | "welcome_confirmed"
  | "confirmation_sent"
  | "confirmation_confirmed"
  | "tech_sent"
  | "tech_ack"
  | "finished";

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
    case "confirmation_confirmed":
      return 2;
    case "tech_sent":
    case "tech_ack":
      return 3;
    case "finished":
      return 4;
    default:
      return 0;
  }
}

export function ProgressCircleBar({ currentStage }: ProgressCircleBarProps) {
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
