// Guarda global para envios outbound de WhatsApp.
// Atende ao alerta de spam da Meta aplicando três checagens centralizadas:
//   1) blacklist (crm_blacklist)
//   2) opt-out explícito do cliente (crm_optout)
//   3) throttle por número (máx N envios/hora)
//
// Uso típico em qualquer função outbound:
//   const guard = await checkOutbound(admin, { phone, queueKey: 'k2cob' });
//   if (!guard.allowed) return Response com 409 { error: guard.reason }
//   ... envia mensagem ...
//   await logOutbound(admin, { phone, queueKey: 'k2cob', functionName: 'k2cob-send-message' });
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { loadBlacklist, normalizeBlacklistPhone } from "./blacklist.ts";
import { checkEnriquecerAndLog } from "./enriquecer-guard.ts";

export interface GuardInput {
  phone: string;
  clientId?: string | null;
  contractId?: string | null;
  queueKey?: string;
  functionName?: string;
  clientName?: string | null;
  // Throttle: padrão 6 envios/hora por número. 0 desativa.
  maxPerHour?: number;
}

export interface GuardResult {
  allowed: boolean;
  reason?: "blacklist" | "optout" | "throttle" | "invalid_phone" | "ixc_enriquecer";
  message?: string;
  meta?: Record<string, unknown>;
}

const DEFAULT_MAX_PER_HOUR = 6;

export async function checkOutbound(
  admin: ReturnType<typeof createClient>,
  input: GuardInput,
): Promise<GuardResult> {
  const phoneNorm = normalizeBlacklistPhone(input.phone);
  if (!phoneNorm) {
    return { allowed: false, reason: "invalid_phone", message: "Telefone inválido." };
  }

  // 1) Blacklist (cliente nunca mais)
  try {
    const bl = await loadBlacklist(admin);
    if (
      bl.has({
        phone: phoneNorm,
        clientId: input.clientId ?? null,
        contractId: input.contractId ?? null,
      })
    ) {
      return {
        allowed: false,
        reason: "blacklist",
        message: "Telefone na blacklist do CRM.",
      };
    }
  } catch (e) {
    console.warn("outbound-guard blacklist check failed:", e);
  }

  // 2) Opt-out explícito (cliente respondeu SAIR/PARAR/CANCELAR)
  try {
    const { data: opt } = await admin
      .from("crm_optout")
      .select("id")
      .eq("phone", phoneNorm)
      .maybeSingle();
    if (opt) {
      return {
        allowed: false,
        reason: "optout",
        message: "Cliente solicitou opt-out (não receber mais mensagens).",
      };
    }
  } catch (e) {
    console.warn("outbound-guard optout check failed:", e);
  }

  // 3) Throttle por número (conta apenas envios bem-sucedidos)
  const maxPerHour = input.maxPerHour ?? DEFAULT_MAX_PER_HOUR;
  if (maxPerHour > 0) {
    try {
      const sinceIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const { count } = await admin
        .from("crm_outbound_log")
        .select("id", { count: "exact", head: true })
        .eq("phone", phoneNorm)
        .eq("status", "sent")
        .gte("sent_at", sinceIso);
      if ((count ?? 0) >= maxPerHour) {
        return {
          allowed: false,
          reason: "throttle",
          message: `Limite de ${maxPerHour} envios/hora atingido para este número.`,
          meta: { count, maxPerHour },
        };
      }
    } catch (e) {
      console.warn("outbound-guard throttle check failed:", e);
    }
  }

  // 4) IXC Enriquecer — bloqueia se o telefone está na base aguardando
  // enriquecimento do cadastro. Também loga em campaign_aborted_dispatches
  // para o relatório diário.
  try {
    const enr = await checkEnriquecerAndLog(admin, {
      phone: phoneNorm,
      clientId: input.clientId ?? null,
      contractId: input.contractId ?? null,
      clientName: input.clientName ?? null,
      queueKey: input.queueKey,
      functionName: input.functionName,
    });
    if (enr.blocked) {
      return {
        allowed: false,
        reason: "ixc_enriquecer",
        message: `Cliente na base IXC Enriquecer: ${enr.reason ?? "cadastro precisa ser revisado"}.`,
        meta: { entry_id: enr.entryId },
      };
    }
  } catch (e) {
    console.warn("outbound-guard ixc_enriquecer check failed:", e);
  }

  return { allowed: true };
}

export async function logOutbound(
  admin: ReturnType<typeof createClient>,
  input: {
    phone: string;
    queueKey?: string;
    functionName?: string;
    status?: "sent" | "blocked" | "failed";
    reason?: string | null;
  },
): Promise<void> {
  const phoneNorm = normalizeBlacklistPhone(input.phone);
  if (!phoneNorm) return;
  try {
    await admin.from("crm_outbound_log").insert({
      phone: phoneNorm,
      queue_key: input.queueKey ?? null,
      function_name: input.functionName ?? null,
      status: input.status ?? "sent",
      reason: input.reason ?? null,
    });
  } catch (e) {
    console.warn("outbound-guard logOutbound failed:", e);
  }
}

// Atalho: roda checkOutbound e já loga automaticamente o bloqueio se houver.
export async function checkOutboundAndLog(
  admin: ReturnType<typeof createClient>,
  input: GuardInput & { functionName?: string },
): Promise<GuardResult> {
  const res = await checkOutbound(admin, input);
  if (!res.allowed && res.reason !== "invalid_phone") {
    await logOutbound(admin, {
      phone: input.phone,
      queueKey: input.queueKey,
      functionName: input.functionName,
      status: "blocked",
      reason: res.reason ?? null,
    });
  }
  return res;
}


// Detecta intenção de opt-out em mensagens inbound.
// Regra: só considera opt-out quando a mensagem é CURTA (≤ 4 palavras) e composta
// essencialmente pelas palavras-chave. Evita falso positivo em frases como
// "não quero mais esse boleto" ou "cancelar minha fatura de junho".
export function isOptOutMessage(text: string): boolean {
  const t = (text || "").trim().toLowerCase();
  if (!t) return false;
  const wordCount = t.split(/\s+/).filter(Boolean).length;
  if (wordCount > 4) return false;
  // Remove pontuação para casar "parar.", "sair!", "cancelar,"
  const clean = t.replace(/[.,!?;:]+$/g, "").trim();
  return /^(sair|parar|cancelar|cancela|descadastrar|descadastrar-me|remover|stop|unsubscribe|nao quero mais|não quero mais|nao quero receber mais|não quero receber mais|nao quero mais receber|não quero mais receber)$/i
    .test(clean);
}


export async function registerOptOut(
  admin: ReturnType<typeof createClient>,
  args: { phone: string; reason?: string; source?: string },
): Promise<void> {
  const phoneNorm = normalizeBlacklistPhone(args.phone);
  if (!phoneNorm) return;
  try {
    await admin
      .from("crm_optout")
      .upsert(
        {
          phone: phoneNorm,
          reason: args.reason ?? null,
          source: args.source ?? null,
        },
        { onConflict: "phone", ignoreDuplicates: true },
      );
  } catch (e) {
    console.warn("registerOptOut failed:", e);
  }
}
