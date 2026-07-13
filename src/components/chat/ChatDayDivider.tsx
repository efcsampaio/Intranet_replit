/**
 * Divisor de dia para transcrições de conversa.
 *
 * Regra global: em qualquer modal/painel que renderiza mensagens em ordem
 * cronológica, mostrar um divisor sempre que a data (no fuso America/Sao_Paulo)
 * mudar entre uma mensagem e a anterior. Rótulos: "Hoje", "Ontem" ou
 * "qua, 07/07/2026". Sem isso o cabeçalho só mostra HH:mm e não dá pra
 * distinguir uma resposta de agora de uma que caiu dias depois — típico em
 * cobrança/renovação/atendimento assíncrono.
 *
 * Uso:
 *   <ChatDayDivider currentIso={m.created_at} previousIso={prev?.created_at} />
 *
 * Renderiza `null` quando a data é a mesma da anterior (ou quando não há
 * data válida), então pode ser colocado incondicionalmente antes de cada
 * bubble sem afetar layout dos dias já em curso.
 */
import { memo } from "react";

const TZ = "America/Sao_Paulo";

function dayKey(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("pt-BR", { timeZone: TZ });
}

export function chatDayLabel(iso: string): string {
  const cur = dayKey(iso);
  if (!cur) return "";
  const today = new Date().toLocaleDateString("pt-BR", { timeZone: TZ });
  const yesterday = new Date(Date.now() - 86400000).toLocaleDateString("pt-BR", { timeZone: TZ });
  if (cur === today) return "Hoje";
  if (cur === yesterday) return "Ontem";
  return new Date(iso).toLocaleDateString("pt-BR", {
    timeZone: TZ,
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/** True se a mensagem `currentIso` inaugura um novo dia em relação a `previousIso`. */
export function isNewChatDay(currentIso: string | null | undefined, previousIso: string | null | undefined): boolean {
  const cur = dayKey(currentIso);
  if (!cur) return false;
  const prev = dayKey(previousIso);
  return prev !== cur;
}

export interface ChatDayDividerProps {
  currentIso: string | null | undefined;
  previousIso?: string | null | undefined;
  /** Variação visual leve (default = "muted"). */
  variant?: "muted" | "subtle";
  className?: string;
}

/**
 * Renderiza um separador visual de dia. Retorna null se `currentIso` cai no
 * mesmo dia (SP) que `previousIso` — colocar antes de cada bubble é seguro.
 */
export const ChatDayDivider = memo(function ChatDayDivider({
  currentIso,
  previousIso,
  variant = "muted",
  className,
}: ChatDayDividerProps) {
  if (!isNewChatDay(currentIso, previousIso)) return null;
  const label = chatDayLabel(currentIso!);
  if (!label) return null;

  const pillClass =
    variant === "subtle"
      ? "bg-slate-800/60 border border-slate-700/60 text-slate-300"
      : "bg-slate-800/60 border border-slate-700/60 text-slate-200";

  return (
    <div
      className={
        "my-3 flex items-center gap-2 text-[10px] uppercase tracking-wider text-muted-foreground " +
        (className ?? "")
      }
    >
      <div className="flex-1 border-t border-border/40" />
      <span className={`px-2 py-0.5 rounded-full font-medium ${pillClass}`}>{label}</span>
      <div className="flex-1 border-t border-border/40" />
    </div>
  );
});
