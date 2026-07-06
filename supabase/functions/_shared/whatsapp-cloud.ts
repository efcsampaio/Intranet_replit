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
  flavor?: "default" | "lembrete";
}

export function getCloudCredentials(): CloudCredentials | null {
  const token = Deno.env.get("WHATSAPP_ACCESS_TOKEN") || "";
  const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") || "";
  if (!token || !phoneNumberId) return null;
  return { token, phoneNumberId, flavor: "default" };
}

/**
 * Credenciais do 2º número (Lembrete D-1). Compartilha o mesmo token da WABA
 * K2 Network, apenas troca o phone_number_id para o novo número exclusivo de
 * cobrança preventiva.
 */
export function getLembreteCredentials(): CloudCredentials | null {
  // Nova WABA dedicada tem token próprio (WHATSAPP_LEMBRETE_ACCESS_TOKEN).
  // Fallback: token principal da WABA K2 Network.
  const token =
    Deno.env.get("WHATSAPP_LEMBRETE_ACCESS_TOKEN") ||
    Deno.env.get("WHATSAPP_ACCESS_TOKEN") ||
    "";
  const phoneNumberId = Deno.env.get("WHATSAPP_LEMBRETE_PHONE_ID") || "";
  if (!token || !phoneNumberId) return null;
  return { token, phoneNumberId, flavor: "lembrete" };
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
  // Timeout defensivo: Meta às vezes pendura conexão. Sem isso, o botão de
  // enviar do operador fica girando até ~150s (timeout do edge runtime).
  const ctrl = new AbortController();
  const timeoutId = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${creds.token}`,
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    clearTimeout(timeoutId);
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
    clearTimeout(timeoutId);
    const aborted = (e as any)?.name === "AbortError";
    return {
      ok: false,
      status: 0,
      response: aborted ? { timeout: true } : {},
      error: aborted
        ? "meta_graph_timeout_20s"
        : e instanceof Error ? e.message : String(e),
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
  previewUrl?: boolean;
}): Promise<SendResult> {
  const phone = sanitizePhone(opts.phone);
  if (!phone) return { ok: false, status: 0, response: {}, error: "phone vazio" };
  // Default: gerar preview de URL quando o texto contiver um link — deixa o
  // link visivelmente clicável (com card) no WhatsApp.
  const hasUrl = /https?:\/\//i.test(opts.text);
  const preview = opts.previewUrl ?? hasUrl;
  const body = {
    messaging_product: "whatsapp",
    to: phone,
    type: "text",
    text: { body: opts.text, preview_url: preview },
  };
  return await postGraph(opts.creds, body);
}

/** Envia mídia por link público dentro da janela de conversa do WhatsApp Cloud. */
export async function sendMedia(opts: {
  creds: CloudCredentials;
  phone: string;
  kind: "image" | "document" | "video" | "audio";
  mediaUrl: string;
  caption?: string;
  fileName?: string;
}): Promise<SendResult> {
  const phone = sanitizePhone(opts.phone);
  if (!phone) return { ok: false, status: 0, response: {}, error: "phone vazio" };

  const mediaPayload: Record<string, unknown> = { link: opts.mediaUrl };
  // audio não aceita caption nem filename no Cloud API
  if (opts.caption && opts.kind !== "document" && opts.kind !== "audio") {
    mediaPayload.caption = opts.caption;
  }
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
    case "k2cob_lembrete_suave_d2":
      // Persona Isabela (K2Cob) — lembrete leve D+2 do vencimento.
      // {{1}}=nome, {{2}}=valor (ex: "129,90"), {{3}}=vencimento (ex: "10/06")
      return (
        `Oi, ${v[0] || ""}! Aqui é a Isabela, da K2 Network 💙\n\n` +
        `Passando rapidinho porque vi que o boleto de R$${v[1] || ""} (venc. ${v[2] || ""}) ainda está em aberto — e a gente sabe que, na correria do dia a dia, é super comum uma conta escapar.\n\n` +
        `Sua internet segue 100% liberada, viu? Só queria te lembrar com carinho. Se já pagou, é só desconsiderar 🙏\n\n` +
        `Posso te mandar o PIX aqui mesmo pra facilitar?\n` +
        `K2 Network · Mensagem automática`
      );
    case "k2cob_aviso_corte_d6":
      // Persona Isabela (K2Cob) — aviso sutil de corte no dia seguinte (D+6 de atraso).
      // {{1}}=nome, {{2}}=valor (ex: "129,90"), {{3}}=vencimento (ex: "10/06")
      return (
        `Oi, ${v[0] || ""}! É a Isabela de novo, da K2 Network 💙\n\n` +
        `Voltei aqui só pra te avisar com transparência: o boleto de R$${v[1] || ""} (venc. ${v[2] || ""}) segue em aberto e, se não for quitado até amanhã, sua conexão precisará ser pausada automaticamente pelo sistema.\n\n` +
        `A gente sabe que ninguém quer ficar sem internet, então quero muito evitar isso com você. Se precisar, posso te enviar o PIX ou a 2ª via agora mesmo — é rapidinho, ou se preferir, posso te transferir para um atendente. 🙏\n\n` +
        `K2 Network · Mensagem automática`
      );
    case "k2cob_corte_d7":
      // Persona Isabela (K2Cob) — notificação de corte D+7 com desbloqueio de confiança.
      // {{1}}=nome, {{2}}=valor (ex: "129,90"), {{3}}=vencimento (ex: "10/06")
      return (
        `Oi, ${v[0] || ""}! Aqui é a Isabela, da K2 Network 💙\n\n` +
        `Infelizmente, como o boleto de R$${v[1] || ""} (venc. ${v[2] || ""}) ainda não foi identificado, sua conexão foi suspensa automaticamente hoje. Sei que ninguém quer ficar sem internet 😔\n\n` +
        `A boa notícia é que temos a possibilidade do *desbloqueio de confiança*: se você regularizar o pagamento nas próximas horas, podemos reativar sua conexão sem burocracia! 🙏\n\n` +
        `Posso te ajudar com isso agora mesmo?\n` +
        `K2 Network · Mensagem automática`
      );
    case "k2cob_reengajamento_d11":
      // Persona Isabela (K2Cob) — reengajamento D+11 pós-desbloqueio de confiança.
      // {{1}}=nome, {{2}}=valor, {{3}}=vencimento
      return (
        `Oi, ${v[0] || ""}! Aqui é a Isabela, da K2 Network 💙\n\n` +
        `Infelizmente, o prazo do nosso desbloqueio de confiança encerrou e ainda não identificamos a regularização do boleto de R$${v[1] || ""} (venc. ${v[2] || ""}).\n\n` +
        `Quero que saiba que você é muito importante para nós e não queremos deixar de atender você e sua família. Estamos dispostos a fazer de tudo para resolvermos isso juntos 🤝\n\n` +
        `Por isso, conseguimos uma condição especial para você: se regularizar agora, *isentamos multas e taxas* e religamos sua conexão *imediatamente por mais 48h* para que você não fique sem internet enquanto o pagamento compensa.\n\n` +
        `Posso te enviar o PIX com essa condição especial agora mesmo?\n` +
        `K2 Network · Mensagem automática`
      );
    case "k2cob_retencao_d21":
      // Persona Isabela (K2Cob) — retenção D+21 com parcelamento 4x.
      // {{1}}=nome, {{2}}=valor, {{3}}=vencimento
      return (
        `Oi, ${v[0] || ""}! Aqui é a Isabela, da K2 Network 💙\n\n` +
        `Mesmo depois de todos os nossos contatos, o boleto de R$${v[1] || ""} (venc. ${v[2] || ""}) segue em aberto — e antes de qualquer outra medida, preciso te dizer uma coisa.\n\n` +
        `Nós somos o maior provedor da região não só pelo produto que entregamos, mas porque sabemos o quanto cada cliente importa. E aqui na K2 a gente entende que uma questão financeira pontual não pode ser o motivo de encerrar um vínculo com você e sua família 🤝\n\n` +
        `Por isso liberei uma condição especial de retenção pra você: *parcelamento do débito em até 4x*, com a *1ª parcela paga no ato* (e seu acesso religado imediatamente) e as demais somadas aos seus próximos boletos.\n\n` +
        `Posso te enviar agora o PIX da 1ª parcela e já organizar o parcelamento do restante?\n` +
        `K2 Network · Mensagem automática`
      );
    case "k2cob_retencao_d31_novo":
      // Persona Isabela — D+31 para cliente NOVO (<=12 meses de casa).
      // {{1}}=nome, {{2}}=valor, {{3}}=vencimento
      return (
        `Oi, ${v[0] || ""}! Aqui é a Isabela, da K2 Network 💙\n\n` +
        `Sei que você está com a gente há pouco tempo e justamente por isso eu não quero te deixar partir assim. O boleto de R$${v[1] || ""} (venc. ${v[2] || ""}) segue em aberto há mais de um mês, e antes que o contrato seja encerrado, quero muito te dar uma última chance de continuar conosco 🤝\n\n` +
        `Liberei pra você uma *condição especial de retenção*: posso *parcelar o débito em até 4x*, com a *1ª parcela paga no ato* (e seu acesso religado imediatamente) e o restante somado aos seus próximos boletos.\n\n` +
        `Posso te enviar o PIX da 1ª parcela agora?\n` +
        `K2 Network · Mensagem automática`
      );
    case "k2cob_perdao_d31_fiel":
      // Persona Isabela — D+31 para cliente FIEL (>12 meses de casa).
      // {{1}}=nome, {{2}}=valor, {{3}}=vencimento
      return (
        `Oi, ${v[0] || ""}! Aqui é a Isabela, da K2 Network 💙\n\n` +
        `Você é cliente de casa e a gente reconhece isso de verdade. Por todo esse tempo de parceria, vou ser bem direta: o boleto de R$${v[1] || ""} (venc. ${v[2] || ""}) está em aberto há mais de um mês e isso me preocupa, porque não quero perder você.\n\n` +
        `Como reconhecimento da sua fidelidade, posso te oferecer uma *condição especial de perdão*: *isenção de multas e juros* e *parcelamento facilitado* do valor original, com religamento imediato após o pagamento da 1ª parcela.\n\n` +
        `Posso preparar o PIX agora pra gente resolver isso juntos?\n` +
        `K2 Network · Mensagem automática`
      );
    case "k2cob_retencao_d61_novo":
      // Persona Isabela — D+61 para cliente NOVO (<=12 meses de casa).
      // {{1}}=nome, {{2}}=valor, {{3}}=vencimento
      return (
        `Oi, ${v[0] || ""}! Aqui é a Isabela, da K2 Network 💙\n\n` +
        `Faz mais de 2 meses que o boleto de R$${v[1] || ""} (venc. ${v[2] || ""}) está em aberto. Como você é cliente novo, antes do contrato ir definitivamente para cancelamento e o débito ser encaminhado para protesto, quero te oferecer uma *última condição de retenção* 🙏\n\n` +
        `Posso *parcelar o débito em até 4x*, com a *1ª parcela paga no ato*, religar sua conexão na hora e ainda manter o seu plano atual sem reajuste.\n\n` +
        `Me confirma aqui e eu já te envio o PIX da 1ª parcela.\n` +
        `K2 Network · Mensagem automática`
      );
    case "k2cob_perdao_d61_fiel":
      // Persona Isabela — 61+ dias, cliente FIEL (>12 meses de casa).
      // Oferta: paga o título mais antigo (R$${v[1]}, venc. ${v[2]}) e a
      // K2 perdoa integralmente o(s) restante(s). {{1}}=nome {{2}}=valor do
      // título mais antigo {{3}}=vencimento mais antigo.
      return (
        `Oi, ${v[0] || ""}! Aqui é a Isabela, da K2 Network 💙\n\n` +
        `Você está com a gente há bastante tempo e essa parceria pesa muito por aqui. Já são mais de 2 meses com boleto em aberto e, antes do encaminhamento para protesto, quero te oferecer uma *condição exclusiva pra clientes fiéis*:\n\n` +
        `👉 Você paga *apenas o título mais antigo* — R$${v[1] || ""} (venc. ${v[2] || ""}) — e a K2 *perdoa integralmente o restante em aberto*. Religamento imediato após o pagamento, sem multas, sem juros, sem parcelamento, sem burocracia.\n\n` +
        `Posso te enviar o PIX desse único título agora pra encerrarmos isso hoje?\n` +
        `K2 Network · Mensagem automática`
      );
    case "retencaofinalespecial1":
      return (
        `*Temos uma condição especial para você!*\n\n` +
        `Olá ${v[0] || ""},\n` +
        `✅ Até 80% de desconto nos débitos em aberto\n` +
        `✅ Reativação do seu plano de internet sem burocracia\n\n` +
        `Fale com a gente agora para receber uma proposta personalizada para você.`
      );
    case "retencaofinalespecial3":
      return (
        `*Olá, ${v[0] || ""}*\n\n` +
        `Sentimos sua falta e queremos ajudar você a voltar a navegar com a gente.\n\n` +
        `Preparamos condições especiais para sua reativação:\n\n` +
        `✔️ Até 80% de desconto para regularização dos débitos\n` +
        `✔️ Reativação do plano de internet\n` +
        `✔️ Bônus de TV grátis com mais de 40 canais\n\n` +
        `_Fale conosco e descubra a melhor condição disponível._`
      );

    case "retencaofinalespecial22":
      return (
        `*Oi, ${v[0] || ""}, sua internet pode voltar hoje!*\n\n` +
        `Preparamos uma oferta exclusiva para você:\n\n` +
        `💰 Até 50% de desconto nas faturas em atraso\n` +
        `📺 Plano de TV GRATUITO com mais de 40 canais\n` +
        `🌐 Reativação rápida do seu plano de internet\n\n` +
        `_Condição por tempo limitado._`
      );
    default:
      return `[template:${templateName}] ${v.join(" | ")}`;
  }

}

// =====================================================================
// Janela de 24h + handoff (comercial / financeiro)
// Regra Meta: dentro da janela de 24h da última mensagem inbound do número,
// podemos enviar texto livre. Fora da janela, somente template aprovado.
// =====================================================================

export type HandoffChannel = "comercial" | "financeiro" | "retencao";

/** Mapeia o canal interno para um contexto curto exibido ao cliente. */
function channelToContext(channel: HandoffChannel): string {
  if (channel === "comercial") return "o seu retorno como cliente";
  if (channel === "retencao") return "a proposta de retenção aceita";
  return "a regularização da sua conta";
}

/**
 * Retorna true se houve mensagem INBOUND (role='user') desse telefone
 * nas últimas 24h em qualquer conversation. Usa whatsapp_conversations
 * (que guarda o phone) join com whatsapp_messages.
 */
export async function isInside24hWindow(
  admin: any,
  phone: string,
): Promise<boolean> {
  try {
    const sanitized = sanitizePhone(phone);
    if (!sanitized) return false;
    const { data: convs } = await admin
      .from("whatsapp_conversations")
      .select("id")
      .eq("phone", sanitized);
    const ids = (convs ?? []).map((c: any) => c.id);
    if (ids.length === 0) return false;
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: msgs } = await admin
      .from("whatsapp_messages")
      .select("created_at")
      .in("conversation_id", ids)
      .eq("role", "user")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(1);
    return Array.isArray(msgs) && msgs.length > 0;
  } catch (e) {
    console.warn("[isInside24hWindow] error:", e);
    return false;
  }
}

/**
 * Envia mensagem de handoff humano.
 *
 * Migrado para Evolution API: ignora janela de 24h da Meta e templates.
 * Mantém a assinatura antiga para compatibilidade com call sites.
 */
export async function sendHandoffMessage(opts: {
  admin: any;
  creds: CloudCredentials; // ignorado — mantido para compat
  phone: string;
  channel: HandoffChannel;
  customerName?: string;
  briefing?: string;
  contexto?: string;
}): Promise<SendResult & { mode: "freeform" | "template" }> {
  const { phone, channel, customerName, briefing, contexto } = opts;
  const ctx = contexto || channelToContext(channel);
  const nome = firstName(customerName) || customerName || "";

  const textComercial = `Olá ${nome}, aqui é o time comercial da K2 Network.\nVi que você demonstrou interesse em ${ctx}.\nPodemos continuar seu atendimento por aqui?`;
  const textFinanceiro = `Olá ${nome}, aqui é o time financeiro da K2 Network.\nVi que você pediu ajuda com ${ctx}.\nPodemos continuar seu atendimento por aqui?`;
  const textRetencao = `Olá ${nome}, aqui é o time de retenção da K2 Network.\nVi que a Cecília fechou uma proposta de ${ctx} com você.\nVou cuidar pra tudo dar certo. Pode me confirmar os detalhes?`;

  const text =
    briefing && briefing.trim().length > 0
      ? briefing
      : channel === "comercial"
        ? textComercial
        : channel === "retencao"
          ? textRetencao
          : textFinanceiro;

  const { sendHandoffText } = await import("./handoff-sender.ts");
  const r = await sendHandoffText({ phone, text });
  console.log("[handoff/evolution] sendHandoffMessage", {
    phone, channel, ok: r.ok, status: r.status, error: r.error,
  });
  return { ...r, mode: "freeform" };
}

/**
 * Antes enviava template `handoff_k2` via Meta. Agora envia o mesmo
 * conteúdo do template como texto livre via Evolution API.
 *   {{1}} = nome / {{2}} = contexto / {{3}} = marca
 */
export async function sendHandoffTemplate(opts: {
  creds: CloudCredentials; // ignorado
  phone: string;
  customerName: string;
  contexto: string;
}): Promise<SendResult> {
  const brand = Deno.env.get("HANDOFF_TEMPLATE_BRAND") || "K2 Network";
  const nome = firstName(opts.customerName) || opts.customerName || "Cliente";
  const ctx = opts.contexto || "o atendimento";

  const text =
    `Olá ${nome}, aqui é a equipe da ${brand}.\n` +
    `Estou assumindo seu atendimento para te ajudar com ${ctx}.\n` +
    `Pode me explicar em poucas palavras o que você precisa neste momento?`;

  const { sendHandoffText } = await import("./handoff-sender.ts");
  return await sendHandoffText({ phone: opts.phone, text });
}

/**
 * Busca um installation_contact, dispara handoff via Evolution para o
 * telefone do cliente e registra no whatsapp_messages.
 */
export async function sendHandoffByContact(opts: {
  admin: any;
  creds: CloudCredentials; // ignorado
  installationContactId: string;
  contexto: string;
}): Promise<SendResult & { mode: "template"; contact_id: string }> {
  const { admin, installationContactId, contexto } = opts;
  const { data: contact, error } = await admin
    .from("installation_contacts")
    .select("id, client_name, phone")
    .eq("id", installationContactId)
    .maybeSingle();
  if (error || !contact) {
    return {
      ok: false, status: 0, response: {},
      error: error?.message || "installation_contact não encontrado",
      mode: "template", contact_id: installationContactId,
    };
  }

  const r = await sendHandoffTemplate({
    creds: opts.creds,
    phone: contact.phone,
    customerName: contact.client_name || "",
    contexto,
  });

  try {
    const sanitized = sanitizePhone(contact.phone);
    const { data: conv } = await admin
      .from("whatsapp_conversations")
      .select("id")
      .eq("phone", sanitized)
      .order("last_message_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (conv?.id) {
      const previewText =
        `Olá ${firstName(contact.client_name)}, tudo bem? Aqui é do time da K2 Network.\n` +
        `Estou assumindo seu atendimento para te ajudar com ${contexto}.\n` +
        `Pode me explicar em poucas palavras o que você precisa neste momento?`;
      await admin.from("whatsapp_messages").insert({
        conversation_id: conv.id,
        role: "assistant",
        content: previewText,
        wa_message_id: r.messageId ?? null,
        metadata: {
          kind: "handoff_evolution",
          contexto,
          send_ok: r.ok,
          installation_contact_id: contact.id,
        },
      });
    }
  } catch (e) {
    console.warn("[sendHandoffByContact] log whatsapp_messages falhou:", e);
  }

  console.log("[handoff/evolution] sent", {
    contact_id: contact.id,
    phone: contact.phone,
    contexto,
    ok: r.ok,
    status: r.status,
    error: r.error,
  });

  return { ...r, mode: "template", contact_id: contact.id };
}

