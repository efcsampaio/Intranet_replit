// Sender unificado de handoff humano via Evolution API.
// Antes usávamos WhatsApp Cloud (com template handoff_k2). Migramos para
// Evolution porque ela não exige template/janela de 24h e o usuário
// reativou a instância com o mesmo nome.

import { sanitizePhone } from "./whatsapp-cloud.ts";
import { resolveEvolutionInstance, sendEvolutionText } from "./evolution.ts";
import { notifyAdminsPush } from "./notify-admins-push.ts";

export interface HandoffSendResult {
  ok: boolean;
  status: number;
  response: any;
  messageId?: string;
  error?: string;
}

function getEvoEnv() {
  const url = Deno.env.get("EVOLUTION_API_URL") || "";
  const apiKey = Deno.env.get("EVOLUTION_API_KEY") || "";
  const hint = Deno.env.get("EVOLUTION_INSTANCE") || "";
  return { url, apiKey, hint };
}

export function evolutionConfigured(): boolean {
  const { url, apiKey } = getEvoEnv();
  return Boolean(url && apiKey);
}

/** Envia texto livre via Evolution API resolvendo a instância automaticamente. */
export async function sendHandoffText(opts: {
  phone: string;
  text: string;
}): Promise<HandoffSendResult> {
  const phone = sanitizePhone(opts.phone);
  if (!phone) return { ok: false, status: 0, response: {}, error: "phone vazio" };

  const { url, apiKey, hint } = getEvoEnv();
  if (!url || !apiKey) {
    const error = "EVOLUTION_API_URL/EVOLUTION_API_KEY ausentes";
    notifyAdminsPush({
      title: "⚠ Evolution API",
      body: "Secrets EVOLUTION_API_URL/API_KEY ausentes — envios suspensos.",
      dedupeKey: "evo-missing-secrets",
    });
    return { ok: false, status: 0, response: {}, error };
  }

  try {
    const { instance } = await resolveEvolutionInstance({ url, apiKey, hint });
    const r = await sendEvolutionText({ url, apiKey, instance, phone, text: opts.text });
    const messageId = r.response?.key?.id ?? r.response?.messageId ?? undefined;
    if (!r.ok) {
      console.error("[handoff-evolution] failed", { status: r.status, response: r.response });
      notifyAdminsPush({
        title: "⚠ Evolution API com falha",
        body: `HTTP ${r.status} ao enviar para ${phone}. Verifique a instância.`,
        dedupeKey: `evo-http-${r.status}`,
      });
    }
    return {
      ok: r.ok,
      status: r.status,
      response: r.response,
      messageId,
      error: r.ok ? undefined : `HTTP ${r.status}: ${JSON.stringify(r.response).slice(0, 400)}`,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[handoff-evolution] exception", msg);
    notifyAdminsPush({
      title: "⚠ Evolution API indisponível",
      body: `Exceção ao enviar mensagem: ${msg.slice(0, 120)}`,
      dedupeKey: "evo-exception",
    });
    return { ok: false, status: 0, response: {}, error: msg };
  }
}
