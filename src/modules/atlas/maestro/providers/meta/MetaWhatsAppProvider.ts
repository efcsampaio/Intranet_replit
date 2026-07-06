// MetaWhatsAppProvider — WhatsApp Cloud API wrapper. Nesta versão dryRun=true, NUNCA envia.
import type { WhatsAppProvider } from "../types";

export class MetaWhatsAppProvider implements WhatsAppProvider {
  readonly dryRun = true;
  async send(args: { to: string; template_id: string; variables?: Record<string, string> }) {
    // No-op: apenas devolve resposta simulada. Envios reais serão adicionados numa próxima etapa.
    return { ok: true, simulated: true, message: `dry-run to ${args.to} via ${args.template_id}` };
  }
}
