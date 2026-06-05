import { Check, CheckCheck, AlertTriangle, Clock } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface Props {
  status: string | null | undefined;
  deliveredAt?: string | null;
  readAt?: string | null;
  sentAt?: string | null;
  failedReason?: string | null;
  className?: string;
}

const fmt = (iso?: string | null) => {
  if (!iso) return null;
  try {
    return new Date(iso).toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return null;
  }
};

export function WhatsAppStatusTicks({
  status,
  deliveredAt,
  readAt,
  sentAt,
  failedReason,
  className,
}: Props) {
  if (!status) return null;

  const s = status.toLowerCase();
  let icon: JSX.Element;
  let label: string;

  if (s === "failed" || s === "error") {
    icon = <AlertTriangle className={cn("h-3.5 w-3.5 text-destructive", className)} />;
    label = failedReason ? `Falha: ${failedReason}` : "Falha ao enviar";
  } else if (s === "read") {
    icon = <CheckCheck className={cn("h-3.5 w-3.5 text-sky-400", className)} />;
    label = `Lida${readAt ? ` em ${fmt(readAt)}` : ""}`;
  } else if (s === "delivered") {
    icon = <CheckCheck className={cn("h-3.5 w-3.5 text-muted-foreground", className)} />;
    label = `Entregue${deliveredAt ? ` em ${fmt(deliveredAt)}` : ""}`;
  } else if (s === "sent") {
    icon = <Check className={cn("h-3.5 w-3.5 text-muted-foreground", className)} />;
    label = `Enviada${sentAt ? ` em ${fmt(sentAt)}` : ""}`;
  } else {
    icon = <Clock className={cn("h-3.5 w-3.5 text-muted-foreground", className)} />;
    label = `Pendente (${status})`;
  }

  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex items-center" aria-label={label}>
            {icon}
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" className="text-xs">
          {label}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
