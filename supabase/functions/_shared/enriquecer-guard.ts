// Guard: bloqueia envios outbound para números que estão na base
// public.ixc_enriquecer (aguardando enriquecimento do cadastro no IXC).
// Também loga o disparo abortado em campaign_aborted_dispatches para o
// relatório diário aos admins.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { normalizeBlacklistPhone } from "./blacklist.ts";

export interface EnriquecerCheckInput {
  phone: string;
  clientId?: string | null;
  contractId?: string | null;
  clientName?: string | null;
  queueKey?: string;
  functionName?: string;
  metadata?: Record<string, unknown>;
}

export interface EnriquecerCheckResult {
  blocked: boolean;
  entryId?: string;
  reason?: string;
}

/**
 * Retorna { blocked:true } se o telefone estiver na base IXC Enriquecer
 * (enriched_at IS NULL). Se bloquear, também insere um registro em
 * campaign_aborted_dispatches para consolidar o relatório diário.
 */
export async function checkEnriquecerAndLog(
  admin: ReturnType<typeof createClient>,
  input: EnriquecerCheckInput,
): Promise<EnriquecerCheckResult> {
  const phoneNorm = normalizeBlacklistPhone(input.phone);
  if (!phoneNorm) return { blocked: false };
  try {
    let query = admin
      .from("ixc_enriquecer")
      .select("id, phone, ixc_client_id, last_error_reason")
      .eq("phone", phoneNorm)
      .is("enriched_at", null);
    if (input.clientId) query = query.eq("ixc_client_id", String(input.clientId));
    const { data: hits } = await query.limit(2);
    // Se não achou match phone+client_id, tenta só phone (dedup por telefone
    // isolado quando o disparo não tem client_id conhecido).
    let entry = hits?.[0];
    if (!entry && !input.clientId) {
      const { data: fallback } = await admin
        .from("ixc_enriquecer")
        .select("id, phone, ixc_client_id, last_error_reason")
        .eq("phone", phoneNorm)
        .is("enriched_at", null)
        .limit(1);
      entry = fallback?.[0];
    }
    if (!entry) return { blocked: false };

    // Log — best effort, não falha o guard se der erro
    try {
      await admin.from("campaign_aborted_dispatches").insert({
        phone: phoneNorm,
        ixc_client_id: input.clientId ?? entry.ixc_client_id ?? null,
        ixc_contract_id: input.contractId ?? null,
        client_name: input.clientName ?? null,
        queue_key: input.queueKey ?? null,
        function_name: input.functionName ?? null,
        ixc_enriquecer_id: entry.id,
        metadata: input.metadata ?? {},
      });
    } catch (e) {
      console.warn("[enriquecer-guard] log insert failed:", e instanceof Error ? e.message : String(e));
    }

    return {
      blocked: true,
      entryId: entry.id,
      reason: entry.last_error_reason ?? "cliente na base IXC Enriquecer",
    };
  } catch (e) {
    console.warn("[enriquecer-guard] check failed:", e instanceof Error ? e.message : String(e));
    return { blocked: false };
  }
}
