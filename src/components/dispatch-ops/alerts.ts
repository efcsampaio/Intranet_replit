import type { CampaignRow } from "@/hooks/useDispatchOps";

export type Alert = {
  severity: "red" | "orange" | "yellow";
  label: string;
  detail: string;
};

/** Regras de alerta (client-side, sem persistência no MVP). */
export function detectAlerts(c: CampaignRow): Alert[] {
  const alerts: Alert[] = [];
  const runs = c.last_runs ?? [];

  // Cron desativado
  if (c.cron_job_name && c.cron_active === false) {
    alerts.push({ severity: "red", label: "Cron desativado", detail: c.cron_job_name });
  }

  // Última run falhou
  const last = runs[0];
  if (last?.status === "failed") {
    alerts.push({ severity: "red", label: "Última execução falhou", detail: last.error_message ?? "sem detalhes" });
  }

  // Pool zerado nas últimas 2
  const last2 = runs.slice(0, 2);
  if (
    last2.length === 2 &&
    last2.every((r) => (r.sent ?? 0) === 0 && (r.pool_size ?? 0) === 0)
  ) {
    alerts.push({
      severity: "yellow",
      label: "Mailing esgotado",
      detail: "Últimas 2 execuções com pool vazio",
    });
  }

  // Gargalo: sent/limit < 10% nas últimas 3
  const last3 = runs.slice(0, 3);
  if (last3.length === 3) {
    const gargalo = last3.every((r) => {
      const lim = r.limit_configurado ?? 0;
      if (lim <= 0) return false;
      return (r.sent ?? 0) / lim < 0.1;
    });
    if (gargalo) {
      alerts.push({
        severity: "orange",
        label: "Gargalo",
        detail: "Últimas 3 execuções abaixo de 10% do limit (telefone/blacklist/optout?)",
      });
    }
  }

  return alerts;
}
