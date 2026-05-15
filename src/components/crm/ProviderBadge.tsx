interface ProviderBadgeProps {
  provider: string | null | undefined;
  className?: string;
}

export function ProviderBadge({ provider, className }: ProviderBadgeProps) {
  if (!provider) return null;
  return (
    <span
      title="Provedor atual informado pelo cliente"
      className={
        "inline-flex items-center gap-1 rounded-md border border-k2-cyan/50 bg-k2-cyan/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-k2-cyan " +
        (className ?? "")
      }
    >
      📡 {provider}
    </span>
  );
}

export default ProviderBadge;
