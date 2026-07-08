import cronstrue from "cronstrue/i18n";
import { CronExpressionParser } from "cron-parser";

const SP_TZ = "America/Sao_Paulo";

export function humanCron(expr: string | null | undefined): string {
  if (!expr) return "—";
  try {
    return cronstrue.toString(expr, { locale: "pt_BR", use24HourTimeFormat: true });
  } catch {
    return expr;
  }
}

/** Próximas N execuções do cron (UTC) devolvidas como Date. */
export function nextRuns(expr: string | null | undefined, count = 5): Date[] {
  if (!expr) return [];
  try {
    const it = CronExpressionParser.parse(expr, { tz: "UTC" });
    const out: Date[] = [];
    for (let i = 0; i < count; i++) out.push(it.next().toDate());
    return out;
  } catch {
    return [];
  }
}

/** Todas as execuções cron dentro de um dia SP (00h→23h59), retornadas em UTC. */
export function runsForSpDay(expr: string | null | undefined, day: Date = new Date()): Date[] {
  if (!expr) return [];
  try {
    // início/fim do dia em SP → UTC
    const spDayStr = new Intl.DateTimeFormat("en-CA", { timeZone: SP_TZ }).format(day); // YYYY-MM-DD
    const start = new Date(`${spDayStr}T00:00:00-03:00`);
    const end = new Date(`${spDayStr}T23:59:59-03:00`);
    const it = CronExpressionParser.parse(expr, {
      tz: "UTC",
      currentDate: start,
      endDate: end,
    });
    const out: Date[] = [];
    while (true) {
      try {
        out.push(it.next().toDate());
      } catch {
        break;
      }
      if (out.length > 2000) break;
    }
    return out;
  } catch {
    return [];
  }
}

/** Converte Date → HH:mm SP. */
export function formatSpTime(d: Date): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: SP_TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

/** Retorna a hora fracionária (0..24) em SP para posicionamento no swimlane. */
export function spHourFraction(d: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: SP_TZ,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  const s = Number(parts.find((p) => p.type === "second")?.value ?? 0);
  return h + m / 60 + s / 3600;
}

/** "agora" fracionário em SP. */
export function spNowFraction(): number {
  return spHourFraction(new Date());
}
