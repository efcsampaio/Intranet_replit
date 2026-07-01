// Destinatários DEDICADOS para notificações de NAP (ocupação da agenda e
// NAPs fora). Lista fixa solicitada pela operação — não usar a lista geral
// de admins/infra para evitar ruído nos demais grupos.
//
// IMPORTANTE: o envio é via Meta Cloud, então a janela de 24h precisa estar
// aberta para cada número (cada destinatário envia uma mensagem qualquer —
// ex.: "bom dia" — para o número oficial do bot todo dia pela manhã).
import { getCloudCredentials, sendText } from "./whatsapp-cloud.ts";

export const NAP_NOTIFY_PHONES: { name: string; phone: string }[] = [
  { name: "Cleyton", phone: "5511992497924" },
  { name: "Hebert", phone: "5511961813037" },
  { name: "Klebson", phone: "5511978787813" },
  { name: "Angelica", phone: "5511961786502" },
];

export async function sendNapNotify(text: string): Promise<{ ok: boolean; results: any[] }> {
  const results: any[] = [];
  try {
    const creds = getCloudCredentials();
    if (!creds || !text) return { ok: false, results: [{ error: "meta cloud não configurada" }] };
    await Promise.all(
      NAP_NOTIFY_PHONES.map(async ({ name, phone }) => {
        try {
          const r = await sendText({ creds, phone, text });
          results.push({ name, phone, ok: true, result: r });
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          console.error("[sendNapNotify] fail", name, phone, msg);
          results.push({ name, phone, ok: false, error: msg });
        }
      }),
    );
    const ok = results.some((r) => r.ok);
    return { ok, results };
  } catch (e) {
    console.error("[sendNapNotify] error", e instanceof Error ? e.message : String(e));
    return { ok: false, results: [{ error: String(e) }] };
  }
}
