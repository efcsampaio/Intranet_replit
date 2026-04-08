const MetricSkeleton = () => (
  <div className="rounded-xl bg-card border border-border p-6 shadow-md animate-pulse">
    <div className="flex items-center justify-between mb-4">
      <div className="h-4 w-24 rounded bg-muted" />
      <div className="h-10 w-10 rounded-lg bg-muted" />
    </div>
    <div className="h-8 w-16 rounded bg-muted mb-2" />
    <div className="h-3 w-20 rounded bg-muted" />
  </div>
);

const NewsSkeleton = () => (
  <div className="rounded-lg bg-card border border-border overflow-hidden animate-pulse">
    <div className="aspect-video bg-muted" />
    <div className="p-4 space-y-2">
      <div className="h-3 w-16 rounded bg-muted" />
      <div className="h-4 w-full rounded bg-muted" />
      <div className="h-3 w-3/4 rounded bg-muted" />
    </div>
  </div>
);

export { MetricSkeleton, NewsSkeleton };
