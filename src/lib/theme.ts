/** Shared dark-glass design tokens used across all pages */

export const cardClass =
  "rounded-2xl bg-slate-900/60 border border-white/10 p-5 md:p-6 backdrop-blur transition-all duration-300 hover:border-cyan-400/20 hover:bg-slate-900/80";

export const glassCardClass =
  "rounded-2xl bg-white/[0.03] border border-white/10 px-6 py-5 backdrop-blur-md shadow-[0_8px_32px_rgba(0,0,0,0.35)] transition-all duration-300 hover:border-cyan-400/20 hover:bg-white/[0.05]";

export const filterInputClass =
  "rounded-lg bg-slate-900/60 border border-white/10 px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-cyan-400 transition-shadow";

export const inputDateClass =
  "rounded-lg bg-slate-900/60 border border-white/10 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-cyan-400 transition-shadow";

export const pillButtonClass =
  "rounded-full bg-cyan-500 hover:bg-cyan-400 text-slate-900 font-medium transition-all duration-200 hover:scale-105 active:scale-95 disabled:opacity-50";

export const primaryButtonClass =
  "rounded-lg bg-gradient-to-r from-cyan-500 to-cyan-600 px-4 py-2 text-sm font-medium text-slate-900 shadow-[0_0_20px_rgba(6,182,212,0.25)] transition-all duration-200 hover:from-cyan-400 hover:to-cyan-500 hover:scale-[1.02] active:scale-95 disabled:opacity-50";

export const secondaryButtonClass =
  "rounded-lg border border-white/10 bg-white/5 px-4 py-2 text-sm text-slate-300 transition-all duration-200 hover:bg-white/10 active:scale-95";

export const destructiveButtonClass =
  "rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-2 text-sm font-medium text-red-300 transition-all duration-200 hover:bg-red-500/20 active:scale-95";

export const progressTrackClass =
  "relative h-2 w-full overflow-hidden rounded-full bg-slate-800/80";

export const progressFillClass =
  "h-full rounded-full bg-gradient-to-r transition-all duration-700 ease-out shadow-[0_0_12px_currentColor]";

export const modalPanelClass =
  "w-full rounded-2xl bg-slate-950/95 border border-cyan-500/20 p-6 shadow-[0_24px_80px_rgba(0,0,0,0.65)] backdrop-blur-xl animate-scale-in";

export const modalBackdropClass =
  "fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-md animate-fade-in";

export const emptyStateClass =
  "rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-8 text-center text-slate-400";

export const tooltipStyle = {
  contentStyle: {
    backgroundColor: "rgba(15, 23, 42, 0.98)",
    border: "1px solid rgba(6, 182, 212, 0.3)",
    borderRadius: "12px",
    fontSize: "12px",
    color: "#e2e8f0",
    padding: "12px",
    boxShadow: "0 8px 32px rgba(0,0,0,0.5)",
  },
  labelStyle: { color: "#06b6d4", fontWeight: 600, marginBottom: "8px" },
  itemStyle: { color: "#e2e8f0", padding: "4px 0" },
  cursor: { fill: "rgba(6, 182, 212, 0.05)" },
};

export const pageBgClass = "min-h-screen bg-[#050916] text-slate-50";

export const sectionTitleClass = "text-sm font-semibold text-slate-200";

export const cardLabelClass = "text-xs font-medium uppercase tracking-[0.14em] text-slate-400";

export const cardValueClass = "text-2xl md:text-3xl font-semibold leading-tight";

export const cardDescClass = "text-xs text-slate-400 mt-1";
