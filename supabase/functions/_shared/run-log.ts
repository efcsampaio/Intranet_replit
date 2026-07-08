// Helper compartilhado para instrumentar edge functions no painel Dispatch Ops.
// Cada função de disparo chama logRunStart() no início e logRunEnd() no final
// (idealmente em EdgeRuntime.waitUntil para não bloquear a resposta).
//
// Uso mínimo:
//   const log = await logRunStart(admin, "renovacao-bulk-pilot", { limit, plano }, poolSize, limit);
//   ...
//   await logRunEnd(admin, log, { sent, failed, blocked, no_phone, status: "ok" });

export type RunLogHandle = {
  id: string;
  campaignKey: string;
  startedAt: string;
};

export async function logRunStart(
  admin: any,
  campaignKey: string,
  payloadUsed: Record<string, unknown> | null,
  poolSize: number | null,
  limitConfigurado: number | null,
): Promise<RunLogHandle | null> {
  try {
    const { data, error } = await admin
      .from("campaign_run_log")
      .insert({
        campaign_key: campaignKey,
        started_at: new Date().toISOString(),
        pool_size: poolSize,
        limit_configurado: limitConfigurado,
        payload_used: payloadUsed ?? null,
        status: "running",
      })
      .select("id, started_at")
      .single();
    if (error) throw error;
    return { id: data.id, campaignKey, startedAt: data.started_at };
  } catch (e) {
    console.warn("[run-log] start fail:", e);
    return null;
  }
}

export async function logRunEnd(
  admin: any,
  handle: RunLogHandle | null,
  result: {
    sent?: number;
    failed?: number;
    blocked?: number;
    no_phone?: number;
    status?: "ok" | "partial" | "failed" | "empty";
    error_message?: string | null;
  },
): Promise<void> {
  if (!handle) return;
  try {
    const sent = result.sent ?? 0;
    const failed = result.failed ?? 0;
    const blocked = result.blocked ?? 0;
    const status =
      result.status ??
      (failed > 0 && sent === 0
        ? "failed"
        : sent === 0
        ? "empty"
        : failed > 0
        ? "partial"
        : "ok");
    await admin
      .from("campaign_run_log")
      .update({
        finished_at: new Date().toISOString(),
        sent,
        failed,
        blocked,
        no_phone: result.no_phone ?? 0,
        status,
        error_message: result.error_message ?? null,
      })
      .eq("id", handle.id);
  } catch (e) {
    console.warn("[run-log] end fail:", e);
  }
}
