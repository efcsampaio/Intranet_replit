const MetricSkeleton = () => (
  <div className="skeleton-shimmer rounded-2xl bg-white/[0.03] border border-white/10 p-6 shadow-[0_8px_32px_rgba(0,0,0,0.35)] animate-pulse">
    <div className="flex items-center justify-between mb-4">
      <div className="h-4 w-24 rounded bg-slate-800/80" />
      <div className="h-10 w-10 rounded-lg bg-slate-800/80" />
    </div>
    <div className="h-8 w-16 rounded bg-slate-800/80 mb-2" />
    <div className="h-3 w-20 rounded bg-slate-800/80" />
  </div>
);

const NewsSkeleton = () => (
  <div className="skeleton-shimmer rounded-2xl bg-white/[0.03] border border-white/10 overflow-hidden animate-pulse">
    <div className="aspect-video bg-slate-800/80" />
    <div className="p-4 space-y-2">
      <div className="h-3 w-16 rounded bg-slate-800/80" />
      <div className="h-4 w-full rounded bg-slate-800/80" />
      <div className="h-3 w-3/4 rounded bg-slate-800/80" />
    </div>
  </div>
);

export { MetricSkeleton, NewsSkeleton };
