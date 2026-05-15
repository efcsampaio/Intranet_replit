// Helper compartilhado para envio via WhatsApp Cloud API (Meta Graph API).
// Substitui o helper anterior baseado na Evolution API.

const GRAPH_VERSION = "v21.0";

export function sanitizePhone(raw: string): string {
  const d = (raw || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("55")) return d;
  if (d.length === 10 || d.length === 11) return `55${d}`;
  return d;
}

export interface CloudCredentials {
  token: string;
  phoneNumberId: string;
}

export function getCloudCredentials(): CloudCredentials | null {
  const token = Deno.env.get("WHATSAPP_ACCESS_TOKEN") || "";
  const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") || "";
  if (!token || !phoneNumberId) return null;
  return { token, phoneNumberId };
}

export interface SendResult {
  ok: boolean;
  status: number;
  response: any;
  messageId?: string;
  error?: string;
}

async function postGraph(
  creds: CloudCredentials,
  body: Record<string, unknown>,
): Promise<SendResult> {
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${creds.phoneNumberId}/messages`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${creds.token}`,
      },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    const messageId = json?.messages?.[0]?.id;
    if (!res.ok) {
      const err = json?.error ?? {};
      console.error("[whatsapp-cloud] send failed", {
        http_status: res.status,
        type: body?.type,
        template: (body as any)?.template?.name,
        meta_code: err?.code,
        meta_subcode: err?.error_subcode,
        meta_message: err?.message,
        meta_details: err?.error_data?.details,
        meta_type: err?.type,
      });
    }
    return {
      ok: res.ok,
      status: res.status,
      response: json,
      messageId,
      error: res.ok
        ? undefined
        : `HTTP ${res.status}: ${JSON.stringify(json).slice(0, 400)}`,
    };
  } catch (e) {
    return {
      ok: false,
      status: 0,
      response: {},
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

/** Envia template aprovado (funciona fora da janela de 24h). */
export async function sendTemplate(opts: {
  creds: CloudCredentials;
  phone: string;
  templateName: string;
  language?: string;
  variables?: Array<string | number | null | undefined>;
  namedVariables?: Record<string, string | number | null | undefined>;
  headerNamedVariables?: Record<string, string | number | null | undefined>;
}): Promise<SendResult> {
  const phone = sanitizePhone(opts.phone);
  if (!phone) return { ok: false, status: 0, response: {}, error: "phone vazio" };

  const components: Array<Record<string, unknown>> = [];

  if (opts.headerNamedVariables && Object.keys(opts.headerNamedVariables).length > 0) {
    components.push({
      type: "header",
      parameters: Object.entries(opts.headerNamedVariables).map(([name, val]) => ({
        type: "text", parameter_name: name, text: String(val ?? ""),
      })),
    });
  }

  let bodyParams: Array<Record<string, unknown>> | undefined;
  if (opts.namedVariables && Object.keys(opts.namedVariables).length > 0) {
    bodyParams = Object.entries(opts.namedVariables).map(([name, val]) => ({
      type: "text", parameter_name: name, text: String(val ?? ""),
    }));
  } else if (opts.variables && opts.variables.length > 0) {
    bodyParams = opts.variables.map((v) => ({ type: "text", text: String(v ?? "") }));
  }
  if (bodyParams) components.push({ type: "body", parameters: bodyParams });

  const body: Record<string, unknown> = {
    messaging_product: "whatsapp",
    to: phone,
    type: "template",
    template: {
      name: opts.templateName,
      language: { code: opts.language || "pt_BR" },
      ...(components.length ? { components } : {}),
    },
  };

  return await postGraph(opts.creds, body);
}

/** Envia texto livre — só funciona dentro da janela de 24h após resposta do cliente. */
export async function sendText(opts: {
  creds: CloudCredentials;
  phone: string;
  text: string;
}): Promise<SendResult> {
  const phone = sanitizePhone(opts.phone);
  if (!phone) return { ok: false, status: 0, response: {}, error: "phone vazio" };
  const body = {
    messaging_product: "whatsapp",
    to: phone,
    type: "text",
    text: { body: opts.text, preview_url: false },
  };
  return await postGraph(opts.creds, body);
}

/** Envia mídia por link público dentro da janela de conversa do WhatsApp Cloud. */
export async function sendMedia(opts: {
  creds: CloudCredentials;
  phone: string;
  kind: "image" | "document" | "video";
  mediaUrl: string;
  caption?: string;
  fileName?: string;
}): Promise<SendResult> {
  const phone = sanitizePhone(opts.phone);
  if (!phone) return { ok: false, status: 0, response: {}, error: "phone vazio" };

  const mediaPayload: Record<string, unknown> = { link: opts.mediaUrl };
  if (opts.caption && opts.kind !== "document") mediaPayload.caption = opts.caption;
  if (opts.fileName && opts.kind === "document") mediaPayload.filename = opts.fileName;

  const body: Record<string, unknown> = {
    messaging_product: "whatsapp",
    to: phone,
    type: opts.kind,
    [opts.kind]: mediaPayload,
  };

  return await postGraph(opts.creds, body);
}

export interface WhatsappTemplateConfig {
  outreach_default: string;
  outreach_speedtest: string;
  winback: string;
  winback_second: string;
  language: string;
}

export function templatesFromSettings(
  settings: any | null | undefined,
): WhatsappTemplateConfig {
  return {
    outreach_default:
      settings?.outreach_template_default || "_aqui__a_elis_da_k2_network",
    outreach_speedtest:
      settings?.outreach_template_speedtest || "vi_que_seu_teste_indicou",
    winback: settings?.winback_template || "aqui__a_elis_da_k2_network",
    winback_second:
      settings?.winback_template_second || "disparo_2_nao_interagiu",
    language: settings?.template_language || "pt_BR",
  };
}

export function firstName(full?: string | null): string {
  return (full || "").trim().split(/\s+/)[0] || "";
}

export function formatDateBR(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("pt-BR");
}

/** Reconstrói localmente o texto que será enviado (para registrar no histórico). */
export function renderTemplatePreview(
  templateName: string,
  vars: Array<string | number | null | undefined>,
): string {
  const v = vars.map((x) => String(x ?? ""));
  switch (templateName) {
    case "_aqui__a_elis_da_k2_network":
      // 0 variáveis
      return (
        `Sei que você pode estar com outro provedor agora e tudo bem!\n\n` +
        `Só queria te fazer uma pergunta rápida: você está satisfeito com o serviço que tem hoje?\n\n` +
        `Pergunto porque a gente tem uma condição especial pra quem quer experimentar algo diferente sem fidelidade e sem burocracia. 😊\n\n` +
        `*Posso te apresentar?*`
      );
    case "vi_que_seu_teste_indicou":
      // {{nome}}, {{numero_mb2}}, {{provedor}}
      return `Olá ${v[0] || ""}! Vi que seu teste indicou ${v[1] || ""} Mbps\nno provedor ${v[2] || ""}. Posso te mostrar como melhorar?`;
    case "aqui__a_elis_da_k2_network":
      // {{nome}}, {{data}}, {{plano}}
      return (
        `Oi ${v[0] || ""}! Aqui é a Elis, da K2 Network.\n\n` +
        `Faz um tempo que você saiu da nossa base foi em ${v[1] || ""}, no plano ${v[2] || ""}.\n` +
        `A gente sente falta de clientes como você, e queria entender o que poderia ter sido diferente.\n` +
        `Tem 1 minutinho pra me contar o que te fez cancelar? Sua resposta vai direto pra quem pode mudar as coisas por aqui. 🙏`
      );
    case "elis_da_k2_network":
      // {{mes_cancelamento}}, {{plano}}
      return (
        `Vi que você esteve com a gente até ${v[0] || ""} no plano ${v[1] || ""}.\n` +
        `Estamos fazendo uma pesquisa rápida com quem deixou nossa base\n` +
        `me ajuda com 2 perguntinhas? Prometo ser breve 🙏\n` +
        `Como está sendo sua experiência com o provedor atual?`
      );
    case "disparo_2_nao_interagiu":
    case "copa_mundo_segundo_disparo":
      // {{nome}}
      return (
        `Olá ${v[0] || ""}, tudo bem? 😊\n` +
        `Vi que você viu minha mensagem anterior, mas ainda não respondeu.\n\n` +
        `Estamos com a Campanha Copa do Mundo de Promoções na K2 Network! 🎉\n` +
        `Como cliente especial, você pode assinar agora e pagar o primeiro boleto só depois da Copa (ou seja, sem nenhum custo imediato).\n\n` +
        `Se quiser aproveitar, basta clicar em "quero a proposta" que eu já preparo tudo para você.\n` +
        `Caso não tenha interesse, responda "não" que eu não te incomodo mais.\n\n` +
        `Aguardo seu retorno!\n— Elis, K2 Network`
      );
    default:
      return `[template:${templateName}] ${v.join(" | ")}`;
  }
}
