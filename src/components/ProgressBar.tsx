export interface Step {
  label: string;
  status: "done" | "active" | "pending";
}

export function ProgressBar({ steps }: { steps: Step[] }) {
  return (
    <div className="flex items-start gap-0 w-full min-w-[260px]">
      {steps.map((step, i) => {
        const isLast = i === steps.length - 1;
        const color =
          step.status === "done"
            ? "#22c55e"
            : step.status === "active"
            ? "#eab308"
            : "#6b7280";
        const nextColor =
          !isLast
            ? steps[i + 1].status === "done"
              ? "#22c55e"
              : steps[i + 1].status === "active"
              ? "#eab308"
              : "#6b7280"
            : color;
        const badgeClass =
          step.status === "done"
            ? "bg-green-500 text-white"
            : step.status === "active"
            ? "bg-yellow-500 text-white"
            : "bg-gray-500 text-white";
        const badgeText =
          step.status === "done"
            ? "concluído"
            : step.status === "active"
            ? "em andamento"
            : "previsto";
        const lineRightStyle =
          color === nextColor
            ? { backgroundColor: color }
            : { background: `linear-gradient(to right, ${color}, ${nextColor})` };
        const prevColor =
          i > 0
            ? steps[i - 1].status === "done"
              ? "#22c55e"
              : steps[i - 1].status === "active"
              ? "#eab308"
              : "#6b7280"
            : color;
        const lineLeftStyle =
          prevColor === color
            ? { backgroundColor: color }
            : { background: `linear-gradient(to right, ${prevColor}, ${color})` };

        return (
          <div key={i} className="flex flex-col items-center flex-1">
            <span className="text-[10px] font-semibold text-center mb-1 text-slate-300 leading-tight">
              {step.label}
            </span>
            <div className="flex items-center w-full">
              {i > 0 ? (
                <div className="flex-1 h-0.5" style={lineLeftStyle} />
              ) : (
                <div className="flex-1" />
              )}
              <div
                className="w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 border-2"
                style={{ backgroundColor: color, borderColor: color }}
              >
                {step.status === "done" && (
                  <span className="text-white text-xs font-bold leading-none">✓</span>
                )}
              </div>
              {!isLast ? (
                <div className="flex-1 h-0.5" style={lineRightStyle} />
              ) : (
                <div className="flex-1" />
              )}
            </div>
            <span
              className={`mt-1 text-[10px] px-1.5 py-0.5 rounded font-semibold ${badgeClass}`}
            >
              {badgeText}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export default ProgressBar;
