// Horário comercial: segunda a sábado, 09:00 às 20:00 (America/Sao_Paulo).
// Helpers puros — sem I/O, sem dependência do Deno.

const TZ = "America/Sao_Paulo";

function partsInTZ(date: Date): { year: number; month: number; day: number; hour: number; minute: number; weekday: number } {
  // Intl.DateTimeFormat com timeZone retorna os componentes no fuso desejado.
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    weekday: "short",
  });
  const parts = fmt.formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const weekdayMap: Record<string, number> = {
    Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6,
  };
  return {
    year: parseInt(get("year"), 10),
    month: parseInt(get("month"), 10),
    day: parseInt(get("day"), 10),
    hour: parseInt(get("hour"), 10) % 24, // formatToParts pode devolver "24" para meia-noite em algumas implementações
    minute: parseInt(get("minute"), 10),
    weekday: weekdayMap[get("weekday")] ?? 0,
  };
}

/**
 * Atendimento: segunda (1) a sábado (6), 09:00 (inclusive) até 20:00 (exclusive).
 * Domingo (0) é considerado fechado.
 */
export function isWithinBusinessHours(now: Date = new Date()): boolean {
  const p = partsInTZ(now);
  if (p.weekday === 0) return false; // domingo
  if (p.hour < 9) return false;
  if (p.hour >= 20) return false;
  return true;
}

/**
 * Retorna o próximo momento dentro do horário comercial.
 * - Se já estamos dentro do horário, retorna `now`.
 * - Se hoje ainda for dia útil mas antes das 9h, agenda para hoje 9h.
 * - Caso contrário, avança para o próximo dia útil às 9h (pulando domingo).
 */
export function nextBusinessOpening(now: Date = new Date()): Date {
  if (isWithinBusinessHours(now)) return now;

  // Tenta hoje às 9h primeiro (se ainda não passou e não é domingo)
  const todayParts = partsInTZ(now);
  if (todayParts.weekday !== 0 && todayParts.hour < 9) {
    return at9amSP(todayParts.year, todayParts.month, todayParts.day);
  }

  // Avança 1 dia até cair em segunda-sábado
  let cursor = new Date(now.getTime());
  for (let i = 0; i < 8; i++) {
    cursor = new Date(cursor.getTime() + 24 * 60 * 60 * 1000);
    const p = partsInTZ(cursor);
    if (p.weekday !== 0) {
      return at9amSP(p.year, p.month, p.day);
    }
  }
  // fallback (não deveria acontecer)
  return new Date(now.getTime() + 24 * 60 * 60 * 1000);
}

/**
 * Constrói um Date UTC que corresponde a 09:00 em America/Sao_Paulo
 * para o ano/mês/dia informados (no calendário SP).
 * SP é UTC-3 (sem horário de verão desde 2019).
 */
function at9amSP(year: number, month: number, day: number): Date {
  // 09:00 SP == 12:00 UTC (offset -3)
  const iso = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T12:00:00.000Z`;
  return new Date(iso);
}

export const BUSINESS_HOURS_LABEL = "segunda a sábado, das 9h às 20h";

/**
 * Guard padrão para disparos automáticos de bot.
 * Bloqueia execução fora de seg-sáb 9h-20h (SP), a menos que o body traga
 * `force: true` (ou `force_window: true`, para compat com funções antigas).
 * Retorna uma Response 200 com `skipped: "outside_bot_window"` quando bloqueado,
 * ou null quando pode prosseguir.
 */
export function botDispatchGuard(
  body: any,
  corsHeaders: Record<string, string>,
): Response | null {
  const force = Boolean(body?.force) || Boolean(body?.force_window);
  if (force) return null;
  if (isWithinBusinessHours()) return null;
  return new Response(
    JSON.stringify({
      ok: true,
      skipped: "outside_bot_window",
      note: `Disparos automáticos de bot rodam ${BUSINESS_HOURS_LABEL} (SP). Envie force:true para execução manual.`,
    }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
}

export function offHoursReply(firstName?: string | null): string {
  const greeting = firstName ? `${firstName}, ` : "";
  return (
    `Oi ${greeting}tudo bem? 😊\n\n` +
    `Nosso atendimento funciona de ${BUSINESS_HOURS_LABEL}. ` +
    `Sua mensagem chegou fora desse horário, mas já anotei aqui — ` +
    `assim que abrirmos no próximo dia útil, retorno seu contato. ` +
    `Obrigada pela paciência! 🙏`
  );
}
