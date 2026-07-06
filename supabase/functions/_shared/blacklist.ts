// Helper compartilhado para a blacklist de win-back/outreach do CRM.
// Clientes nesta lista NÃO devem receber novas abordagens (ex.: óbito, pedido jurídico).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

export function normalizeBlacklistPhone(raw?: string | null): string {
  const d = (raw || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("55")) return d;
  if (d.length === 10 || d.length === 11) return `55${d}`;
  return d;
}

export interface BlacklistSets {
  phones: Set<string>;
  clientIds: Set<string>;
  contractIds: Set<string>;
  has: (args: { phone?: string | null; clientId?: string | null; contractId?: string | null }) => boolean;
}

// admin: cliente Supabase com service role.
export async function loadBlacklist(admin: ReturnType<typeof createClient>): Promise<BlacklistSets> {
  const phones = new Set<string>();
  const clientIds = new Set<string>();
  const contractIds = new Set<string>();

  try {
    const { data } = await admin
      .from("crm_blacklist")
      .select("phone, ixc_client_id, ixc_contract_id")
      .eq("active", true);

    for (const row of (data ?? []) as any[]) {
      const p = normalizeBlacklistPhone(row.phone);
      if (p) phones.add(p);
      if (row.ixc_client_id) clientIds.add(String(row.ixc_client_id));
      if (row.ixc_contract_id) contractIds.add(String(row.ixc_contract_id));
    }
  } catch (e) {
    console.warn("loadBlacklist failed:", e);
  }

  return {
    phones,
    clientIds,
    contractIds,
    has({ phone, clientId, contractId }) {
      const p = normalizeBlacklistPhone(phone);
      if (p && phones.has(p)) return true;
      if (clientId && clientIds.has(String(clientId))) return true;
      if (contractId && contractIds.has(String(contractId))) return true;
      return false;
    },
  };
}

// Clientes atualmente sob a esteira de "retenção final" não devem ser
// impactados pelo K2Cob (cobrança). Eles já estão sendo trabalhados por outra
// equipe/fluxo e qualquer mensagem da Isabela atrapalha a negociação de retenção.
// Status considerados "fora da esteira" (liberados para K2Cob):
//   - terminais: encerrado / cancelado / concluded
//   - encaminhado: já foi entregue ao K2Cob (handoff humano em andamento)
export async function loadRetencaoFinalProtegidos(
  admin: ReturnType<typeof createClient>,
): Promise<BlacklistSets> {
  const phones = new Set<string>();
  const clientIds = new Set<string>();
  const contractIds = new Set<string>();

  try {
    const { data } = await admin
      .from("retencao_final_alvo")
      .select("phone, ixc_client_id, ixc_contract_id, status")
      .not("status", "in", "(encerrado,cancelado,concluded,encaminhado)");

    for (const row of (data ?? []) as any[]) {
      const p = normalizeBlacklistPhone(row.phone);
      if (p) phones.add(p);
      if (row.ixc_client_id) clientIds.add(String(row.ixc_client_id));
      if (row.ixc_contract_id) contractIds.add(String(row.ixc_contract_id));
    }
  } catch (e) {
    console.warn("loadRetencaoFinalProtegidos failed:", e);
  }

  return {
    phones,
    clientIds,
    contractIds,
    has({ phone, clientId, contractId }) {
      const p = normalizeBlacklistPhone(phone);
      if (p && phones.has(p)) return true;
      if (clientId && clientIds.has(String(clientId))) return true;
      if (contractId && contractIds.has(String(contractId))) return true;
      return false;
    },
  };
}

// Carrega telefones em crm_optout (cliente pediu SAIR/PARAR/CANCELAR).
// Consulta única, cachear no chamador se rodar em loop grande.
export async function loadOptouts(admin: ReturnType<typeof createClient>): Promise<Set<string>> {
  const set = new Set<string>();
  try {
    const { data } = await admin.from("crm_optout").select("phone").limit(50000);
    for (const row of (data ?? []) as Array<{ phone?: string | null }>) {
      const p = normalizeBlacklistPhone(row.phone);
      if (p) set.add(p);
    }
  } catch (e) {
    console.warn("[loadOptouts] falhou:", e);
  }
  return set;
}

