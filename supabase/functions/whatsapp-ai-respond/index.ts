// Gera resposta usando Lovable AI Gateway (Gemini 2.5 Flash) + RAG + Tools (IXC) e envia via Evolution API.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { buildChurnContext, buildRetencaoFinalContext, buildIsabelaContext, ISABELA_BASE_PROMPT } from "./persona.ts";
import { isWithinBusinessHours, nextBusinessOpening, offHoursReply } from "./business-hours.ts";
import { type CloudCredentials, getCloudCredentials, getLembreteCredentials, sendMedia as sendCloudMedia, sendText as sendCloudText, sendHandoffMessage } from "../_shared/whatsapp-cloud.ts";
import { routeConversationToComercialQueue } from "../_shared/route-to-comercial-queue.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

interface Payload {
  conversation_id: string;
  phone: string;
}

// ============ DETECÇÃO DE PROMESSA DE RETORNO ============
// Quando o cliente diz "te respondo segunda", "te ligo amanhã", "depois te dou retorno",
// usa Lovable AI para extrair a data/hora prometida e enfileira um followup.
async function detectCallbackPromise(
  lastUser: string,
  assistantReply: string,
  apiKey: string,
): Promise<{ scheduled_for: string; reason: string } | null> {
  try {
    const sysPrompt =
      "Você analisa uma troca curta de WhatsApp entre cliente e atendente. " +
      "Sua tarefa: detectar se o CLIENTE prometeu dar uma resposta/retorno em momento futuro " +
      '(ex: "te respondo segunda", "amanhã eu vejo", "te ligo dia 15", "semana que vem te falo"). ' +
      "Hoje é " + new Date().toISOString() + " (UTC). Fuso do cliente: America/Sao_Paulo. " +
      "Se houver promessa, retorne JSON com scheduled_for (ISO 8601 UTC, no horário comercial 09:00-12:00 BRT do dia prometido) e reason (frase curta citando o que ele disse). " +
      "Se NÃO houver promessa clara de retorno futuro, retorne {\"scheduled_for\": null}. " +
      "Responda SOMENTE JSON, sem markdown.";
    const userPrompt =
      `Cliente disse: "${lastUser.slice(0, 400)}"\nAtendente respondeu: "${assistantReply.slice(0, 400)}"`;
    const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash-lite",
        messages: [
          { role: "system", content: sysPrompt },
          { role: "user", content: userPrompt },
        ],
        response_format: { type: "json_object" },
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const raw = data?.choices?.[0]?.message?.content ?? "{}";
    const parsed = JSON.parse(raw);
    if (!parsed?.scheduled_for) return null;
    const dt = new Date(parsed.scheduled_for);
    if (isNaN(dt.getTime())) return null;
    if (dt.getTime() < Date.now() + 30 * 60 * 1000) return null; // futuro mínimo 30min
    return { scheduled_for: dt.toISOString(), reason: String(parsed.reason ?? "").slice(0, 200) };
  } catch (e) {
    console.warn("[detectCallbackPromise] error:", e);
    return null;
  }
}


// ============ TOOLS (IXC) ============
const IXC_TOOLS = [
  {
    type: "function",
    function: {
      name: "ixc_find_client",
      description:
        "Busca um cliente no ERP IXC pelo WhatsApp do usuário (já tentado automaticamente) ou pelo CPF. Retorna dados básicos e o client_id necessário para outras consultas. Use quando o usuário se identificar como cliente, pedir 2ª via, falar de cancelamento, suporte, plano atual, fatura, ou quando quiser confirmar se é cliente.",
      parameters: {
        type: "object",
        properties: {
          cpf: {
            type: "string",
            description: "CPF do cliente (apenas números ou formatado). Use quando o usuário informar.",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "ixc_get_contracts",
      description:
        "Retorna contratos do cliente (status, plano, data ativação/cancelamento, motivo do cancelamento). Use após ixc_find_client para responder sobre situação atual, plano, motivo de cancelamento.",
      parameters: {
        type: "object",
        properties: {
          client_id: { type: "string", description: "ID do cliente retornado por ixc_find_client" },
        },
        required: ["client_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "ixc_get_tickets",
      description:
        "Retorna últimos chamados/OS do cliente (assunto, status, datas). Use para entender histórico de problemas, reclamações recorrentes ou status de chamado em aberto.",
      parameters: {
        type: "object",
        properties: {
          client_id: { type: "string", description: "ID do cliente retornado por ixc_find_client" },
          limit: { type: "number", description: "Quantos chamados retornar (padrão 5, máx 20)" },
        },
        required: ["client_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "ixc_list_coverage",
      description:
        "Lista as cidades/regiões onde a K2 Network tem cobertura (atende com internet). Use quando o usuário perguntar 'vocês atendem em X?', 'tem cobertura na minha cidade?', 'qual região vocês atuam?'.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "handoff_commercial",
      description:
        "WIN-BACK ONLY — USE COM PARCIMÔNIA. Só chame quando UMA das condições abaixo for INEQUÍVOCA na ÚLTIMA mensagem do cliente: (a) FECHAMENTO EXPLÍCITO de um plano específico já apresentado por você ('fechado, pode instalar', 'topo esse plano X, manda a proposta formal', 'pode agendar instalação'); OU (b) o cliente pediu EXPRESSAMENTE para falar com um vendedor humano DEPOIS de você já ter oferecido planos/condições e ele insistir ('só quero falar com vendedor', 'me liga um humano'); OU (c) você identificou DÚVIDA TÉCNICA/COMERCIAL específica que NÃO está na base de conhecimento e que só um humano resolve (ex.: condição customizada, projeto especial, viabilidade fora de cobertura padrão). NÃO chame em: cliente apenas conversando, perguntando sobre planos pela primeira vez (responda você com KB/send_marketing_material), pedindo informação genérica, dizendo 'vou pensar', 'depois te falo', 'pode mandar mais detalhes', ou autorizando contato sem ter visto/aceitado oferta. Conduza a conversa, apresente planos e ofertas você mesma — handoff é o ÚLTIMO passo, não o primeiro. NUNCA mais de uma vez por conversa.",
      parameters: {
        type: "object",
        properties: {
          suggested_plan: {
            type: "string",
            description: "Plano da KB que foi apresentado ao cliente. Ex.: 'Fibra 600 Mega R$ 99,90'. Se não chegou a oferecer, use 'a definir'.",
          },
          offer_used: {
            type: "string",
            enum: ["instalacao_gratis", "desconto_50_3meses_instalacao_gratis", "nenhuma"],
            description: "Qual condição comercial foi acionada na conversa.",
          },
          interest_level: {
            type: "string",
            enum: ["alto", "medio", "baixo"],
            description: "Quão pronto pra fechar o cliente está.",
          },
          summary: {
            type: "string",
            description: "Briefing de 2-4 frases em português, neutro, sem emojis, sem saudação. Conta: motivo real do cancelamento apurado na conversa, principais dores, oferta apresentada, sinal de fechamento. Para o vendedor humano dar continuidade.",
          },
        },
        required: ["suggested_plan", "offer_used", "interest_level", "summary"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "handoff_retencao",
      description:
        "RETENÇÃO FINAL: Use quando o cliente ACEITAR uma proposta de retenção (ex.: 'topo', 'fechado', 'vamos nessa', 'aceito o desconto', 'quero ficar', 'fecha o acordo'). Encaminha IMEDIATAMENTE para o time de retenção humano com briefing completo. NUNCA use em win-back — só em retenção final.",
      parameters: {
        type: "object",
        properties: {
          summary: {
            type: "string",
            description: "Briefing de 2-4 frases em português, neutro, sem emojis. Conta: motivo do cancelamento, oferta aceita, condições combinadas, próximo passo. Para o time de retenção dar continuidade.",
          },
        },
        required: ["summary"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "handoff_financeiro",
      description:
        "Use quando o cliente pedir algo CLARAMENTE FINANCEIRO: verificar débitos/boletos/faturas, 2ª via, negociar dívida, parcelar, acordo, quitar conta em aberto. NÃO é lead comercial — não chame handoff_commercial nesses casos. Apenas registra a pendência para o time financeiro retornar.",
      parameters: {
        type: "object",
        properties: {
          subject: {
            type: "string",
            description: "Assunto curto (ex.: 'Verificar débitos', '2ª via de fatura', 'Negociação de dívida').",
          },
          summary: {
            type: "string",
            description: "Resumo de 1-3 frases em português, neutro, sem emojis. Conta o que o cliente pediu para o financeiro verificar/resolver.",
          },
        },
        required: ["subject", "summary"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "handoff_atlas_comercial",
      description:
        "ATLAS PILOTO — USE APENAS quando você (Elis) já qualificou o lead comercial e ele demonstrou interesse real em fechar (aceitou apresentação do plano, pediu para agendar visita/instalação, confirmou endereço + plano, ou pediu 'quero fechar'/'pode ativar'/'topo'). Encaminha a conversa para a fila Comercial do K2Talks: a equipe humana assume o atendimento a partir daqui e apenas fecha a venda. NUNCA use em conversas de win-back/K2Cob/retenção/lembrete — para o Atlas Piloto, esta é a ÚNICA tool de handoff permitida.",
      parameters: {
        type: "object",
        properties: {
          suggested_plan: {
            type: "string",
            description: "Plano que a Elis apresentou/qualificou. Ex.: 'Fibra 600 Mega R$ 99,90'.",
          },
          intent: {
            type: "string",
            description: "Intenção detectada (ex.: 'Nova instalação', 'Troca de operadora', 'Upgrade de plano').",
          },
          interest_level: {
            type: "string",
            enum: ["alto", "medio", "baixo"],
            description: "Quão pronto pra fechar o lead está.",
          },
          summary: {
            type: "string",
            description: "Briefing de 2-4 frases em português, neutro, sem emojis, sem saudação. Conta: dor/motivo do interesse, plano apresentado, condição usada, sinal de fechamento. Para o vendedor humano dar continuidade.",
          },
        },
        required: ["suggested_plan", "intent", "interest_level", "summary"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "enrich_lead_atlas",
      description:
        "ATLAS PILOTO — USE quando o lead demonstrar interesse parcial/futuro mas NÃO estiver pronto para fechar agora ('vou pensar', 'agora não posso', 'me chama depois', 'preciso avaliar', 'meu contrato ainda tá em vigor', 'daqui uns dias', etc.). Ao invés de perder o lead, você coleta dados sobre provedor atual, queixas, situação do contrato e melhor janela de retorno. Isso reposiciona o lead para uma segunda abordagem personalizada mais adiante. NÃO use se o cliente já aceitou fechar (use handoff_atlas_comercial) nem se pediu opt-out explícito. Pode ser chamada em paralelo — o cliente NÃO precisa fornecer todos os campos, preencha só o que já ficou claro na conversa.",
      parameters: {
        type: "object",
        properties: {
          current_provider: {
            type: "string",
            description: "Provedor atual do cliente (Vivo, Claro, Oi, Tim, NET, Sky, Outro, Não sabe). Se não sabe, use 'Não sabe'.",
          },
          main_complaints: {
            type: "string",
            description: "Principais queixas (velocidade, atendimento, preço, cobertura/instabilidade, contrato/multa, ou combinação). Ex.: 'velocidade e preço'.",
          },
          contract_status: {
            type: "string",
            enum: ["Ativo", "Vencido", "Sem contrato", "Não sabe"],
            description: "Situação do contrato atual do cliente.",
          },
          willingness_to_change: {
            type: "string",
            enum: ["Alto", "Médio", "Baixo"],
            description: "Alto=quer trocar agora mas tem bloqueio; Médio=avalia mudança em semanas; Baixo=só quer info, sem intenção próxima.",
          },
          best_contact_window: {
            type: "string",
            enum: ["Imediatamente", "7 dias", "14 dias", "30 dias", "Após análise"],
            description: "Quando reabordar. 'Imediatamente' força handoff. 'Após análise' = 30 dias.",
          },
          summary: {
            type: "string",
            description: "Resumo 2-4 frases neutras em pt-BR para o próximo contato/agente: contexto, bloqueio atual, gancho para a próxima abordagem.",
          },
        },
        required: ["summary"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "send_marketing_material",
      description:
        "Envia um material oficial de marketing (folder de planos, tabela de preços, PDF, imagem promocional) para o cliente via WhatsApp. USE quando o cliente pedir 'manda os planos', 'tem tabela?', 'quais os valores atualizados?', 'me envia o folder', 'quero ver os preços', 'quanto custa?'. Para o folder padrão de planos, use kind='planos_default'. Para outro material, use kind='by_id' + material_id. SEMPRE também responda com uma frase curta no texto (ex.: 'Olha aqui nossos planos 👇').",
      parameters: {
        type: "object",
        properties: {
          kind: {
            type: "string",
            enum: ["planos_default", "by_id"],
            description: "'planos_default' = material marcado como padrão de planos no CRM. 'by_id' = usa material_id.",
          },
          material_id: {
            type: "string",
            description: "ID do material (obrigatório se kind='by_id').",
          },
        },
        required: ["kind"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "k2cob_desbloqueio_confianca",
      description:
        "ISABELA / K2Cob APENAS. Executa o **Desbloqueio de Confiança** (válido por 3 dias) no IXC para o contrato do cliente atual da carteira K2Cob. USE quando: (a) cliente está com internet BLOQUEADA por inadimplência (status CA), (b) você já apresentou a régua de pagamento (PIX), (c) o cliente aceitou receber o desbloqueio provisório para pagar em até 3 dias. NÃO use se o cliente já apresentou comprovante de pagamento — nesse caso é o mesmo fluxo, mas você ainda usa confiança se ele NÃO tiver usado no ciclo atual (é 'mais barato' que o especial). Se o IXC devolver erro indicando que já foi usado no ciclo, o resultado vai vir com `already_used=true` — nesse caso, se o cliente enviou comprovante, tente **k2cob_desbloqueio_especial_24h**. Depois de executar com sucesso, avise o cliente e PERGUNTE em seguida se a conexão voltou a navegar.",
      parameters: {
        type: "object",
        properties: {
          motivo: {
            type: "string",
            description: "1 frase curta explicando por que está desbloqueando (para log). Ex.: 'cliente pediu 3 dias pra pagar', 'cliente aguardando salário sexta'.",
          },
        },
        required: ["motivo"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "k2cob_desbloqueio_especial_24h",
      description:
        "ISABELA / K2Cob APENAS. Executa o **Desbloqueio Especial de 24h** (grava campo 'não bloquear até D+1' + libera acesso) no IXC. USE APENAS se TODAS estas condições forem verdadeiras: (1) cliente já usou o Desbloqueio de Confiança neste ciclo (a tentativa anterior de `k2cob_desbloqueio_confianca` devolveu already_used, OU o histórico deixa claro), (2) cliente enviou COMPROVANTE de pagamento (imagem/PDF ou texto detalhado com valor, data e hora e banco pagador), (3) você validou por texto/contexto que o valor bate com o que consta em aberto (com juros/mora) e que a data/hora do comprovante é recente e coerente. Se tiver QUALQUER dúvida sobre o comprovante (valor divergente, data suspeita, print sem detalhes, cliente evasivo), NÃO chame esta tool — chame **handoff_humano** com o motivo. Depois de executar com sucesso, avise o cliente e PERGUNTE em seguida se a conexão voltou a navegar.",
      parameters: {
        type: "object",
        properties: {
          comprovante_resumo: {
            type: "string",
            description: "Resumo do comprovante que o cliente enviou (valor, data/hora, banco pagador, forma). Ex.: 'PIX R$ 142,30 hoje 14:32 Banco do Brasil'.",
          },
          motivo: {
            type: "string",
            description: "1 frase curta para log. Ex.: 'cliente pagou hoje e envia comprovante; já usou confiança na semana passada'.",
          },
        },
        required: ["comprovante_resumo", "motivo"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "handoff_humano",
      description:
        "ISABELA / K2Cob. Encaminha a conversa para um atendente humano da fila K2Cob quando a IA já esgotou o que pode resolver sozinha (ex.: comprovante suspeito, contestação de dívida, parcelamento fora da régua, falha técnica no IXC, cliente irritado exigindo pessoa). ⚠️ USE POR ÚLTIMO — antes de escalar, TENTE resolver: oferecer PIX, desbloqueio de confiança, desbloqueio especial (se aplicável), tirar dúvida de valor. Só chame handoff quando não houver saída pela IA.",
      parameters: {
        type: "object",
        properties: {
          subject: {
            type: "string",
            description: "Assunto curto (ex.: 'Comprovante suspeito', 'Contestação de valor', 'Parcelamento fora da régua').",
          },
          summary: {
            type: "string",
            description: "Resumo neutro de 2-4 frases: o que o cliente pediu, o que você já tentou, o que falta.",
          },
        },
        required: ["subject", "summary"],
      },
    },
  },
];

let coverageCache: { data: any; expires: number } | null = null;

async function callIxcTool(
  toolName: string,
  args: Record<string, any>,
  whatsapp: string,
  supabaseUrl: string,
  serviceRole: string,
): Promise<any> {
  const url = `${supabaseUrl}/functions/v1/ixc-query`;
  let body: Record<string, any> = {};

  switch (toolName) {
    case "ixc_find_client":
      body = args.cpf
        ? { action: "find_client", cpf: args.cpf }
        : { action: "find_client", whatsapp };
      break;
    case "ixc_get_contracts":
      body = { action: "get_contracts", client_id: args.client_id };
      break;
    case "ixc_get_tickets":
      body = { action: "get_tickets", client_id: args.client_id, limit: args.limit ?? 5 };
      break;
    case "ixc_list_coverage":
      if (coverageCache && coverageCache.expires > Date.now()) {
        return coverageCache.data;
      }
      body = { action: "list_coverage" };
      break;
    default:
      return { ok: false, error: `tool desconhecida: ${toolName}` };
  }

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${serviceRole}`,
    },
    body: JSON.stringify(body),
  });
  const json = await res.json();

  if (toolName === "ixc_list_coverage" && json?.ok) {
    coverageCache = { data: json, expires: Date.now() + 300_000 }; // 5min
  }
  return json;
}

// ============ HANDOFF COMERCIAL ============
const OFFER_LABELS: Record<string, string> = {
  instalacao_gratis: "Instalação grátis",
  desconto_50_3meses_instalacao_gratis: "50% off nas 3 primeiras + Instalação grátis",
  nenhuma: "Sem oferta promocional aplicada",
};

// ⚠️ Lista DELIBERADAMENTE CURTA — só fechamento inequívoco.
// Qualquer outro sinal ("pode me ligar", "manda proposta", "quero voltar") deve ser
// conduzido pela IA primeiro (apresentar planos, condições, KB) — o LLM decide se
// chama a tool ao final. Auto-nudge agressivo gerava 99% de handoff sem qualificação.
const COMMERCIAL_HANDOFF_KEYWORDS = [
  "fechado pode instalar",
  "fechado, pode instalar",
  "pode agendar a instalação",
  "pode agendar instalação",
  "pode agendar a instalacao",
  "quero fechar agora",
  "topo fechar agora",
  "aceito o plano",
  "aceito esse plano",
  "fecha esse plano",
  "fecha o plano",
  "fechar contrato",
];

function detectsCommercialHandoff(text: string): boolean {
  const t = text.toLowerCase();
  if (detectsFinancialIntent(t)) return false;
  return COMMERCIAL_HANDOFF_KEYWORDS.some((kw) => t.includes(kw));
}

const FINANCIAL_KEYWORDS = [
  "débito", "debito", "debitos", "débitos",
  "boleto", "boletos",
  "fatura", "faturas",
  "2a via", "2ª via", "segunda via", "2 via",
  "negociar dívida", "negociar divida", "negociação", "negociacao",
  "acordo", "parcelar", "parcelamento",
  "conta em aberto", "em atraso", "atrasado",
  "quitar", "pagar dívida", "pagar divida",
  "linha digitável", "linha digitavel", "código de barras", "codigo de barras",
];

function detectsFinancialIntent(text: string): boolean {
  const t = (text || "").toLowerCase();
  return FINANCIAL_KEYWORDS.some((kw) => t.includes(kw));
}

async function executeHandoffFinanceiro(opts: {
  admin: any;
  campaign: any;
  phone: string;
  args: { summary?: string; subject?: string };
  cloudCreds: CloudCredentials | null;
  handoffNumber: string | null;
}): Promise<{ ok: boolean; reason?: string }> {
  const { admin, campaign, phone, args, cloudCreds, handoffNumber } = opts;
  if (!campaign) return { ok: false, reason: "no_campaign" };

  const briefing =
    `💰 *PENDÊNCIA FINANCEIRA — verificar e retornar*\n\n` +
    `👤 *${campaign.client_name}*\n` +
    `📱 wa.me/${phone}\n` +
    `📍 ${campaign.city ?? "—"}\n` +
    (campaign.ixc_contract_id ? `🧾 Contrato IXC: ${campaign.ixc_contract_id}\n` : "") +
    `\n*Assunto:* ${args.subject ?? "Verificação financeira"}\n\n` +
    `📝 *Resumo da conversa:*\n${args.summary ?? "Cliente solicitou verificação financeira."}\n\n` +
    `_Necessário que o time financeiro verifique e retorne para a cliente._`;

  const { error: updErr } = await admin
    .from("churn_campaigns")
    .update({
      status_winback: "pendencia_financeira",
      handoff_briefing: briefing,
      responded_at: campaign.responded_at ?? new Date().toISOString(),
    })
    .eq("id", campaign.id);
  if (updErr) {
    console.error("[handoff-financeiro] update error", updErr.message);
    return { ok: false, reason: updErr.message };
  }
  console.log("[handoff-financeiro] campaign marked as pendencia_financeira", campaign.id);

  // Roteia a conversa para a fila K2Talks "comercial" para que a equipe
  // assuma o atendimento (mesmo padrão do handoff_commercial). Sem isso a
  // conversa fica órfã, sem queue_key, e ninguém vê o pedido financeiro.
  try {
    const routed = await routeConversationToComercialQueue({
      admin,
      conversationId: campaign.conversation_id ?? null,
      phone,
      leadId: null,
    });
    if (!routed.ok) {
      console.error("[handoff-financeiro] roteamento p/ fila K2Talks comercial falhou", { error: routed.error });
    } else {
      console.log("[handoff-financeiro] roteado p/ fila K2Talks comercial", { conv: routed.conversation_id });
    }
  } catch (err) {
    console.error("[handoff-financeiro] erro no roteamento p/ comercial", {
      message: err instanceof Error ? err.message : String(err),
    });
  }

  // Notifica equipe via WhatsApp respeitando janela de 24h (free vs template)
  if (cloudCreds && handoffNumber) {
    const r = await sendHandoffMessage({
      admin,
      creds: cloudCreds,
      phone: handoffNumber,
      channel: "financeiro",
      customerName: campaign.client_name,
      briefing,
    });
    console.log("[handoff-financeiro] notify", { mode: r.mode, ok: r.ok, status: r.status });
  } else {
    console.warn("[handoff-financeiro] cloud creds ou número de handoff ausente — apenas registrado no DB");
  }
  return { ok: true, reason: "saved" };
}

async function executeHandoffRetencao(opts: {
  admin: any;
  retencao: any;
  phone: string;
  args: { summary?: string };
  cloudCreds: CloudCredentials | null;
  retencaoNumber: string | null;
}): Promise<{ ok: boolean; reason?: string }> {
  const { admin, retencao, phone, args, cloudCreds, retencaoNumber } = opts;
  if (!retencao) return { ok: false, reason: "no_retencao" };
  if (retencao.handoff_sent_at) {
    console.log("[handoff-retencao] already sent for", retencao.id);
    return { ok: true, reason: "already_sent" };
  }

  const tenureMonths = retencao.tenure_days ? Math.round(retencao.tenure_days / 30) : null;
  const briefing =
    `🛟 *RETENÇÃO FINAL — CLIENTE ACEITOU PROPOSTA*\n\n` +
    `👤 *${retencao.client_name}*\n` +
    `📱 wa.me/${phone}\n` +
    `📍 ${retencao.city ?? "—"}\n` +
    `🧾 Plano: ${retencao.plano ?? "—"}${retencao.plano_valor ? ` (R$ ${Number(retencao.plano_valor).toFixed(2)}/mês)` : ""}\n` +
    `🏠 Tempo de casa: ${tenureMonths ? `${tenureMonths} meses` : "—"}\n` +
    `📂 Motivo: ${retencao.motivo_categoria ?? "—"}\n\n` +
    `📝 *Resumo da conversa:*\n${args.summary ?? "—"}\n\n` +
    `_Cecília fechou a proposta. Cliente aguardando execução pelo time de Retenção (K2Cob)._`;

  // ===== Roteia para a fila do K2Cob =====
  // Upsert da conversa K2Cob (uma conversa "aberta" por telefone — ver índice
  // único parcial idx_k2cob_conv_open_phone WHERE status<>'encerrada').
  let k2cobConvId: string | null = null;
  try {
    const { data: existingK } = await admin
      .from("k2cob_conversations")
      .select("id, status")
      .eq("phone", phone)
      .neq("status", "encerrada")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingK?.id) {
      k2cobConvId = existingK.id;
      // Marca origem mesmo em conversa pré-existente
      await admin
        .from("k2cob_conversations")
        .update({
          origem: "retencao_final",
          client_name: retencao.client_name,
          ixc_client_id: retencao.ixc_client_id ?? null,
          ixc_contract_id: retencao.ixc_contract_id ?? null,
          last_message_at: new Date().toISOString(),
        })
        .eq("id", existingK.id);
    } else {
      const { data: newK, error: newKErr } = await admin
        .from("k2cob_conversations")
        .insert({
          phone,
          client_name: retencao.client_name,
          ixc_client_id: retencao.ixc_client_id ?? null,
          ixc_contract_id: retencao.ixc_contract_id ?? null,
          status: "aguardando",
          origem: "retencao_final",
          last_message_at: new Date().toISOString(),
        })
        .select("id")
        .single();
      if (newKErr) {
        console.error("[handoff-retencao] k2cob insert error", newKErr.message);
      } else {
        k2cobConvId = newK?.id ?? null;
      }
    }

    if (k2cobConvId) {
      await admin.from("k2cob_conversation_events").insert({
        conversation_id: k2cobConvId,
        event_type: "origem_retencao_final",
        note: briefing,
        metadata: {
          source: "retencao_final",
          retencao_alvo_id: retencao.id,
          motivo: retencao.motivo_categoria,
        },
      });

      // Importa histórico (últimos 7 dias) da conversa Cecília → K2Cob (idempotente)
      try {
        const { data: imported, error: impErr } = await admin.rpc("k2cob_import_history", {
          _conversation_id: k2cobConvId,
          _phone: phone,
          _origin: "retencao_final",
          _days: 7,
        });
        if (impErr) console.warn("[handoff-retencao] import history error:", impErr.message);
        else console.log("[handoff-retencao] imported messages:", imported);
      } catch (e) {
        console.warn("[handoff-retencao] import history failed:", e);
      }
    }

  } catch (err) {
    console.error("[handoff-retencao] erro ao rotear para K2Cob", err instanceof Error ? err.message : String(err));
  }

  const { error: updErr } = await admin
    .from("retencao_final_alvo")
    .update({
      status: "encaminhado",
      handoff_briefing: briefing,
      handoff_sent_at: new Date().toISOString(),
      outcome: "handoff_k2cob",
      outcome_note: args.summary ?? null,
    })
    .eq("id", retencao.id);
  if (updErr) {
    console.error("[handoff-retencao] update error", updErr.message);
  } else {
    console.log("[handoff-retencao] retencao_final_alvo → encaminhado; encaminhado para K2Cob", { id: retencao.id, k2cob_conv: k2cobConvId });
  }

  // Notifica master
  try {
    const sbUrl = Deno.env.get("SUPABASE_URL")!;
    const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const masterMsg =
      `🚨 *Cecília encaminhou cliente para o K2Cob (Retenção Final)*\n\n` +
      `👤 ${retencao.client_name} (${phone})\n` +
      `🛟 Motivo: ${retencao.motivo_categoria ?? "—"}\n\n` +
      `📝 ${(args.summary ?? "").slice(0, 300)}`;
    fetch(`${sbUrl}/functions/v1/notify-master`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${svc}` },
      body: JSON.stringify({
        kind: "ai_help",
        message: masterMsg,
        conversation_id: retencao.conversation_id,
        phone,
        client_name: retencao.client_name,
        meta: { event: "handoff_retencao_k2cob", k2cob_conversation_id: k2cobConvId },
      }),
    }).catch((e) => console.warn("notify-master handoff retencao failed:", e));
  } catch (e) {
    console.warn("post-handoff-retencao notify error:", e);
  }

  return { ok: true, reason: k2cobConvId ? "routed_k2cob" : "saved_only" };
}

async function executeHandoffCommercial(opts: {
  admin: any;
  evoUrl: string;
  evoKey: string;
  evoInstance: string;
  campaign: any;
  phone: string;
  args: {
    suggested_plan?: string;
    offer_used?: string;
    interest_level?: string;
    summary?: string;
  };
  commercialNumber: string | null;
  cloudCreds: CloudCredentials | null;
}): Promise<{ ok: boolean; reason?: string }> {
  const { admin, campaign, phone, args, commercialNumber, cloudCreds } = opts;

  console.log("[handoff-comercial] iniciando", {
    campaignId: campaign?.id ?? null,
    conversationId: campaign?.conversation_id ?? null,
    contactId: campaign?.id ?? null,
    phone: commercialNumber,
    hasNumber: !!commercialNumber,
  });

  if (!campaign) {
    console.error("[handoff-comercial] no campaign in context");
    return { ok: false, reason: "no_campaign" };
  }
  if (campaign.handoff_sent_at) {
    console.log("[handoff-comercial] already sent for", campaign.id);
    return { ok: true, reason: "already_sent" };
  }

  const offerLabel = OFFER_LABELS[args.offer_used ?? "nenhuma"] ?? args.offer_used ?? "—";
  const tenureMonths = campaign.tenure_days ? Math.round(campaign.tenure_days / 30) : null;
  const pp: any = campaign.detected_pain_points ?? null;
  const ticketCount = Array.isArray(pp?.technical_tickets_12m) ? pp.technical_tickets_12m.length : 0;

  const briefing =
    `🎯 *LEAD WIN-BACK PRONTO PRA FECHAR*\n\n` +
    `👤 *${campaign.client_name}*\n` +
    `📱 wa.me/${phone}\n` +
    `📍 ${campaign.city ?? "—"}\n\n` +
    `*Plano antigo:* ${campaign.old_plan_name ?? "—"}` +
    `${campaign.old_plan_value ? ` (R$ ${Number(campaign.old_plan_value).toFixed(2)}/mês)` : ""}\n` +
    `*Tempo de casa:* ${tenureMonths ? `${tenureMonths} meses` : "—"}\n` +
    `*Cancelou em:* ${campaign.cancellation_date}\n` +
    `*Perfil:* ${campaign.detected_sentiment ?? "não classificado"}\n` +
    `*Chamados técnicos (12m):* ${ticketCount}\n\n` +
    `*Plano sugerido pela Elis:* ${args.suggested_plan ?? "a definir"}\n` +
    `*Condição oferecida:* ${offerLabel}\n` +
    `*Interesse:* ${args.interest_level ?? "—"}\n\n` +
    `📝 *Resumo da conversa:*\n${args.summary ?? "—"}\n\n` +
    `_Continue o atendimento direto com o cliente._`;

  // Roteamento interno: em vez de enviar o briefing para o WhatsApp do
  // vendedor externo (COMMERCIAL_HANDOFF_NUMBER), marcamos a própria
  // conversa do cliente com queue_key='comercial' + human_handoff. Assim
  // ela aparece no workspace K2Talks > Comercial para a equipe assumir.
  let sendOk = false;
  let sendMode: "freeform" | "template" | "skipped" | "queue" = "skipped";
  try {
    const routed = await routeConversationToComercialQueue({
      admin,
      conversationId: campaign.conversation_id ?? null,
      phone,
      leadId: null,
    });
    sendOk = routed.ok;
    sendMode = "queue";
    if (!routed.ok) {
      console.error("[handoff-comercial] roteamento p/ fila K2Talks falhou", { error: routed.error });
    } else {
      console.log("[handoff-comercial] roteado p/ fila K2Talks comercial", { conv: routed.conversation_id });
    }
  } catch (err) {
    console.error("[handoff-comercial] erro no roteamento", {
      message: err instanceof Error ? err.message : String(err),
    });
  }
  // commercialNumber e cloudCreds permanecem disponíveis para futuro fallback,
  // mas não são mais usados aqui — o handoff vai 100% para a fila K2Talks.
  void commercialNumber; void cloudCreds;

  const { error: updErr } = await admin
    .from("churn_campaigns")
    .update({
      status: "ready_for_sales",
      handoff_briefing: briefing,
      handoff_sent_at: new Date().toISOString(),
      suggested_plan: args.suggested_plan ?? null,
      offer_used: args.offer_used ?? null,
      responded_at: campaign.responded_at ?? new Date().toISOString(),
      // Funil de winback: handoff p/ comercial = demonstrou interesse claro
      status_winback: "interesse",
    })
    .eq("id", campaign.id);
  if (updErr) {
    console.error("[handoff] failed to update churn_campaigns → interesse", {
      error: updErr.message,
      campaignId: campaign.id,
    });
  } else {
    console.log("[handoff] churn_campaigns updated → interesse", { campaignId: campaign.id });
  }

  // Fire-and-forget: gera log estruturado de acionamento p/ remarketing
  try {
    const sbUrl = Deno.env.get("SUPABASE_URL")!;
    const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    fetch(`${sbUrl}/functions/v1/outreach-log-generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${svc}` },
      body: JSON.stringify({ conversation_id: campaign.conversation_id }),
    }).catch((e) => console.warn("outreach-log-generate dispatch failed:", e));

    // Notifica master que a IA passou o lead pra humano
    const masterMsg =
      `🚨 *Elis passou lead pro comercial*\n\n` +
      `👤 ${campaign.client_name} (${phone})\n` +
      `🎯 Plano sugerido: ${args.suggested_plan ?? "—"}\n` +
      `🔥 Interesse: ${args.interest_level ?? "—"}\n` +
      `🎁 Oferta: ${OFFER_LABELS[args.offer_used ?? "nenhuma"] ?? "—"}\n\n` +
      `📝 ${(args.summary ?? "").slice(0, 300)}`;
    fetch(`${sbUrl}/functions/v1/notify-master`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${svc}` },
      body: JSON.stringify({
        kind: "ai_help",
        message: masterMsg,
        conversation_id: campaign.conversation_id,
        phone,
        client_name: campaign.client_name,
        meta: { event: "handoff_commercial" },
      }),
    }).catch((e) => console.warn("notify-master handoff failed:", e));
  } catch (e) {
    console.warn("post-handoff notify error:", e);
  }

  return { ok: true, reason: sendOk ? `sent_${sendMode}` : "saved_only" };
}

// ============ HANDOFF ATLAS PILOTO → K2Talks fila Comercial ============
async function executeHandoffAtlas(opts: {
  admin: any;
  opportunity: any;
  atlasLead: any;
  conversationId: string;
  phone: string;
  args: {
    suggested_plan?: string;
    intent?: string;
    interest_level?: string;
    summary?: string;
  };
}): Promise<{ ok: boolean; reason?: string }> {
  const { admin, opportunity, atlasLead, conversationId, phone, args } = opts;

  console.log("[handoff-atlas] iniciando", {
    opportunity_id: opportunity?.id ?? null,
    conversation_id: conversationId,
    campaign_lead_id: atlasLead?.id ?? null,
    phone,
  });

  if (!opportunity?.id) {
    console.error("[handoff-atlas] sem opportunity em contexto");
    return { ok: false, reason: "no_opportunity" };
  }
  if (opportunity.handoff_at || opportunity.handoff_conversation_id) {
    console.log("[handoff-atlas] já encaminhado", { id: opportunity.id });
    return { ok: true, reason: "already_sent" };
  }

  const enderecoParts = [opportunity.logradouro, opportunity.numero, opportunity.bairro, opportunity.cidade].filter(Boolean);
  const endereco = enderecoParts.length ? enderecoParts.join(", ") : "—";

  const briefing =
    `🎯 *LEAD ATLAS QUALIFICADO — PRONTO PRA FECHAR*\n\n` +
    `👤 *${opportunity.nome ?? "Cliente"}*\n` +
    `📱 wa.me/${phone}\n` +
    `📍 ${endereco}\n` +
    `📮 CEP: ${opportunity.cep ?? "—"}   • NAP: ${opportunity.nap_id ?? "—"}\n\n` +
    `*Plano sugerido pela Elis:* ${args.suggested_plan ?? "a definir"}\n` +
    `*Intenção:* ${args.intent ?? "—"}\n` +
    `*Interesse:* ${args.interest_level ?? "—"}\n` +
    `*Score Atlas:* ${opportunity.score ?? "—"}   • Intent: ${opportunity.intent_score ?? "—"}\n\n` +
    `📝 *Resumo da conversa:*\n${args.summary ?? "—"}\n\n` +
    `_A Elis já qualificou. Continue direto com o cliente para confirmar dados e fechar._`;

  // 1) Roteia conversa para fila K2Talks Comercial
  let routed: { ok: boolean; conversation_id?: string; error?: string } = { ok: false };
  try {
    routed = await routeConversationToComercialQueue({
      admin,
      conversationId,
      phone,
      leadId: null,
    });
    if (!routed.ok) {
      console.error("[handoff-atlas] roteamento p/ fila K2Talks falhou", { error: routed.error });
    } else {
      console.log("[handoff-atlas] roteado p/ K2Talks comercial", { conv: routed.conversation_id });
    }
  } catch (err) {
    console.error("[handoff-atlas] erro no roteamento", {
      message: err instanceof Error ? err.message : String(err),
    });
  }

  // 2) Atualiza atlas_opportunities
  const { error: updErr } = await admin
    .from("atlas_opportunities")
    .update({
      status: "QUALIFICADO_PARA_HANDOFF",
      handoff_at: new Date().toISOString(),
      handoff_conversation_id: routed.conversation_id ?? conversationId,
      handoff_briefing: briefing,
      handoff_summary: args.summary ?? null,
      handoff_intent: args.intent ?? null,
      handoff_suggested_plan: args.suggested_plan ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", opportunity.id);
  if (updErr) {
    console.error("[handoff-atlas] update atlas_opportunities falhou", updErr.message);
  } else {
    console.log("[handoff-atlas] atlas_opportunities → QUALIFICADO_PARA_HANDOFF", { id: opportunity.id });
  }

  // 3) Timeline
  try {
    await admin.from("atlas_timeline_events").insert({
      opportunity_id: opportunity.id,
      event_type: "handoff_qualificado",
      payload: {
        conversation_id: routed.conversation_id ?? conversationId,
        suggested_plan: args.suggested_plan,
        intent: args.intent,
        interest_level: args.interest_level,
      },
      created_at: new Date().toISOString(),
    });
  } catch (e) {
    console.warn("[handoff-atlas] timeline insert falhou", (e as any)?.message);
}

// ============ ENRIQUECIMENTO ATLAS PILOTO ============
const CONTACT_WINDOW_DAYS: Record<string, number> = {
  "Imediatamente": 0,
  "7 dias": 7,
  "14 dias": 14,
  "30 dias": 30,
  "Após análise": 30,
};

async function executeEnrichLeadAtlas(opts: {
  admin: any;
  opportunity: any;
  atlasLead: any;
  conversationId: string;
  phone: string;
  args: {
    current_provider?: string;
    main_complaints?: string;
    contract_status?: string;
    willingness_to_change?: string;
    best_contact_window?: string;
    summary?: string;
  };
}): Promise<{ ok: boolean; reason?: string; reposition_at?: string | null; status?: string }> {
  const { admin, opportunity, args } = opts;
  if (!opportunity?.id) return { ok: false, reason: "no_opportunity" };

  const fields = [
    args.current_provider, args.main_complaints, args.contract_status,
    args.willingness_to_change, args.best_contact_window, args.summary,
  ];
  const filled = fields.filter((v) => typeof v === "string" && v.trim().length > 0).length;
  const enrichment_score = Number(((filled / fields.length) * 1.0).toFixed(2));

  const willingness = String(args.willingness_to_change ?? "").trim();
  const window = String(args.best_contact_window ?? "").trim();
  const days = CONTACT_WINDOW_DAYS[window] ?? (willingness === "Baixo" ? 30 : 14);

  const nowIso = new Date().toISOString();
  let repositionAt: string | null = null;
  let newStatus = opportunity.status ?? "EM_QUALIFICACAO_ELIS";

  // Willingness Alto + janela imediata → deixa fluxo de handoff normal seguir.
  // Nos demais casos, agenda reposicionamento.
  if (willingness === "Baixo" || willingness === "Médio" || (willingness === "Alto" && days > 0)) {
    repositionAt = new Date(Date.now() + Math.max(1, days) * 24 * 3600 * 1000).toISOString();
    newStatus = "ENRIQUECIDO_AGUARDANDO_REPOSICIONAMENTO";
  }

  const patch: Record<string, unknown> = {
    current_provider: args.current_provider ?? null,
    main_complaints: args.main_complaints ?? null,
    contract_status: args.contract_status ?? null,
    willingness_to_change: args.willingness_to_change ?? null,
    best_contact_window: args.best_contact_window ?? null,
    enrichment_score,
    enriched_at: nowIso,
    reposition_scheduled_at: repositionAt,
    reposition_reason: repositionAt ? "Lead enriquecido, aguardando melhor momento" : null,
    status: newStatus,
    last_contact_at: nowIso,
    updated_at: nowIso,
  };

  const { error: updErr } = await admin
    .from("atlas_opportunities").update(patch).eq("id", opportunity.id);
  if (updErr) {
    console.error("[enrich-atlas] update falhou:", updErr.message);
    return { ok: false, reason: "update_failed" };
  }

  try {
    await admin.from("atlas_timeline_events").insert({
      opportunity_id: opportunity.id,
      event_type: "lead_enriquecido",
      payload: {
        enrichment_score,
        current_provider: args.current_provider,
        willingness_to_change: args.willingness_to_change,
        best_contact_window: args.best_contact_window,
        reposition_scheduled_at: repositionAt,
      },
      created_at: nowIso,
    });
  } catch (e) {
    console.warn("[enrich-atlas] timeline insert falhou:", (e as any)?.message);
  }

  console.log("[enrich-atlas] ok", { id: opportunity.id, score: enrichment_score, status: newStatus, reposition_at: repositionAt });
  return { ok: true, reposition_at: repositionAt, status: newStatus };
}




  // 4) Grava briefing como mensagem de sistema no chat p/ agente ver
  try {
    await admin.from("whatsapp_messages").insert({
      conversation_id: routed.conversation_id ?? conversationId,
      role: "system",
      content: briefing,
      created_at: new Date().toISOString(),
    });
  } catch (e) {
    console.warn("[handoff-atlas] system message insert falhou", (e as any)?.message);
  }

  // 5) Notifica master
  try {
    const sbUrl = Deno.env.get("SUPABASE_URL")!;
    const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const masterMsg =
      `🎯 *Elis (Atlas) qualificou lead*\n\n` +
      `👤 ${opportunity.nome ?? "Cliente"} (${phone})\n` +
      `📍 ${endereco}\n` +
      `🎯 Plano: ${args.suggested_plan ?? "—"}\n` +
      `🔥 Interesse: ${args.interest_level ?? "—"}\n` +
      `💡 Intenção: ${args.intent ?? "—"}\n\n` +
      `📝 ${(args.summary ?? "").slice(0, 300)}`;
    fetch(`${sbUrl}/functions/v1/notify-master`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${svc}` },
      body: JSON.stringify({
        kind: "ai_help",
        message: masterMsg,
        conversation_id: routed.conversation_id ?? conversationId,
        phone,
        client_name: opportunity.nome ?? null,
        meta: { event: "handoff_atlas_comercial", opportunity_id: opportunity.id },
      }),
    }).catch((e) => console.warn("notify-master handoff atlas failed:", e));
  } catch (e) {
    console.warn("post-handoff-atlas notify error:", e);
  }

  return { ok: routed.ok, reason: routed.ok ? "sent_queue" : "saved_only" };
}


// Busca KB por keyword
async function searchKnowledge(
  admin: any,
  query: string,
  topK: number,
): Promise<Array<{ title: string | null; category: string | null; content: string }>> {
  const words = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3)
    .slice(0, 6);
  if (!words.length) return [];
  const orFilter = words.map((w) => `content.ilike.%${w}%,title.ilike.%${w}%`).join(",");
  const { data, error } = await admin
    .from("whatsapp_knowledge_base")
    .select("title, category, content")
    .eq("active", true)
    .or(orFilter)
    .limit(topK);
  if (error) {
    console.error("searchKnowledge error:", error);
    return [];
  }
  return data ?? [];
}

function evoBaseUrl(evoUrl: string): string {
  const base = /^https?:\/\//i.test(evoUrl) ? evoUrl : `https://${evoUrl}`;
  return base.replace(/\/$/, "");
}

async function resolveInstanceName(
  evoUrl: string,
  evoKey: string,
  candidate: string,
): Promise<string | null> {
  const base = evoBaseUrl(evoUrl);
  try {
    const r = await fetch(`${base}/instance/connectionState/${candidate}`, {
      headers: { apikey: evoKey },
    });
    if (r.ok) return candidate;
  } catch (e) {
    console.warn("connectionState exception:", e);
  }
  try {
    const r = await fetch(`${base}/instance/fetchInstances`, {
      headers: { apikey: evoKey },
    });
    if (!r.ok) return null;
    const list = await r.json();
    const arr = Array.isArray(list) ? list : list?.instances ?? [];
    const open = arr.find(
      (i: any) =>
        (i.connectionStatus ?? i.instance?.state ?? i.state) === "open",
    );
    const pick = open ?? arr[0];
    return pick?.name ?? pick?.instance?.instanceName ?? pick?.instanceName ?? null;
  } catch (e) {
    console.error("fetchInstances exception:", e);
    return null;
  }
}

async function sendWhatsApp(
  evoUrl: string,
  evoKey: string,
  evoInstance: string,
  phone: string,
  text: string,
): Promise<{ ok: boolean; status: number; response: any }> {
  const url = `${evoBaseUrl(evoUrl)}/message/sendText/${evoInstance}`;
  const body = JSON.stringify({ number: phone, text });
  console.log("evolution sendText →", url, "phone:", phone, "len:", text.length);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: evoKey },
      body,
    });
    const raw = await res.text();
    let json: any = {};
    try { json = JSON.parse(raw); } catch { json = { raw }; }
    return { ok: res.ok, status: res.status, response: json };
  } catch (e) {
    console.error("evolution sendText EXCEPTION", e);
    return { ok: false, status: 0, response: { error: String(e) } };
  }
}

// Envia mídia (imagem/PDF/vídeo) via Evolution API
async function sendWhatsAppMedia(
  evoUrl: string,
  evoKey: string,
  evoInstance: string,
  phone: string,
  opts: { mediaUrl: string; kind: "image" | "document" | "video"; mimeType?: string; fileName?: string; caption?: string },
): Promise<{ ok: boolean; status: number; response: any }> {
  const url = `${evoBaseUrl(evoUrl)}/message/sendMedia/${evoInstance}`;
  const body = JSON.stringify({
    number: phone,
    mediatype: opts.kind,
    media: opts.mediaUrl,
    mimetype: opts.mimeType,
    fileName: opts.fileName ?? "arquivo",
    caption: opts.caption ?? "",
  });
  console.log("evolution sendMedia →", url, "phone:", phone, "kind:", opts.kind);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: evoKey },
      body,
    });
    const raw = await res.text();
    let json: any = {};
    try { json = JSON.parse(raw); } catch { json = { raw }; }
    return { ok: res.ok, status: res.status, response: json };
  } catch (e) {
    console.error("evolution sendMedia EXCEPTION", e);
    return { ok: false, status: 0, response: { error: String(e) } };
  }
}

// Executor da tool send_marketing_material
async function executeSendMarketingMaterial(args: {
  admin: any;
  evoUrl: string;
  evoKey: string;
  evoInstance: string;
  cloudCreds: CloudCredentials | null;
  phone: string;
  toolArgs: { kind: "planos_default" | "by_id"; material_id?: string };
}): Promise<{ ok: boolean; reason?: string; material?: any }> {
  const { admin, evoUrl, evoKey, evoInstance, cloudCreds, phone, toolArgs } = args;
  let query = admin.from("bot_marketing_materials").select("*").eq("active", true);
  if (toolArgs.kind === "planos_default") {
    query = query.eq("is_default_for_plans", true);
  } else if (toolArgs.material_id) {
    query = query.eq("id", toolArgs.material_id);
  } else {
    return { ok: false, reason: "material_id obrigatório quando kind=by_id" };
  }
  const { data: mat, error } = await query.maybeSingle();
  if (error || !mat) return { ok: false, reason: "material não encontrado" };

  const kindMap: Record<string, "image" | "document" | "video"> = {
    image: "image", pdf: "document", document: "document", video: "video",
  };
  const mediaKind = kindMap[mat.kind] ?? "document";
  const ext = (mat.mime_type ?? "").split("/")[1] ?? "bin";
  const fileName = `${(mat.title ?? "material").replace(/[^a-z0-9]+/gi, "_").toLowerCase()}.${ext}`;

  // Bucket bot-marketing é privado: gerar signed URL de 7 dias antes de enviar à Meta/Evolution.
  // Aceita tanto file_url completo (formato legado público) quanto apenas o path.
  const storagePath = mat.file_url.includes("/bot-marketing/")
    ? mat.file_url.split("/bot-marketing/")[1].split("?")[0]
    : mat.file_url.replace(/^\/+/, "");
  const { data: signed, error: signErr } = await admin.storage
    .from("bot-marketing")
    .createSignedUrl(storagePath, 60 * 60 * 24 * 7);
  if (signErr || !signed?.signedUrl) {
    return { ok: false, reason: `falha ao gerar signed URL: ${signErr?.message ?? "desconhecido"}` };
  }
  const mediaUrl = signed.signedUrl;

  if (cloudCreds) {
    const sent = await sendCloudMedia({
      creds: cloudCreds,
      phone,
      mediaUrl,
      kind: mediaKind,
      fileName,
      caption: mat.caption ?? "",
    });
    return { ok: sent.ok, reason: sent.ok ? undefined : `cloud status ${sent.status}: ${sent.error ?? "erro"}`, material: { id: mat.id, title: mat.title } };
  }

  const instanceName = (await resolveInstanceName(evoUrl, evoKey, evoInstance)) ?? evoInstance;
  const sent = await sendWhatsAppMedia(evoUrl, evoKey, instanceName, phone, {
    mediaUrl,
    kind: mediaKind,
    mimeType: mat.mime_type,
    fileName,
    caption: mat.caption ?? "",
  });
  return { ok: sent.ok, reason: sent.ok ? undefined : `evolution status ${sent.status}`, material: { id: mat.id, title: mat.title } };
}

// ============ TTS via ElevenLabs (voz Roberta — PT-BR conversacional) ============
const ELEVENLABS_VOICE_ID_ROBERTA = "RGymW84CSmfVugnA5tvA";

// Limpa o texto pra ficar falável e natural na voz:
// remove markdown, emoji, URLs, bullets, e adiciona pausas naturais.
function sanitizeForTts(raw: string): string {
  let t = raw;
  // remove URLs
  t = t.replace(/https?:\/\/\S+/gi, "");
  // remove markdown de negrito/itálico/inline-code
  t = t.replace(/\*\*(.+?)\*\*/g, "$1").replace(/\*(.+?)\*/g, "$1").replace(/`(.+?)`/g, "$1");
  // remove headings markdown
  t = t.replace(/^#{1,6}\s+/gm, "");
  // remove bullets de lista no começo da linha
  t = t.replace(/^\s*[-•*]\s+/gm, "");
  t = t.replace(/^\s*\d+\.\s+/gm, "");
  // remove emojis (faixa unicode comum) — TTS lê "carinha sorrindo" etc.
  t = t.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}]/gu, "");
  // colapsa espaços e quebras — quebras de linha viram pausa CURTA (vírgula),
  // não pausa longa (ponto), pra evitar a entonação "fim de frase" robótica.
  t = t.replace(/\n{2,}/g, ", ").replace(/\n/g, ", ").replace(/\s{2,}/g, " ").trim();
  // suaviza reticências longas (4+) pra evitar pausa exagerada do TTS
  t = t.replace(/\.{4,}/g, "...");
  // travessão e hífen entre palavras viram vírgula (pausa natural curta)
  t = t.replace(/\s[—–-]\s/g, ", ");
  // ponto-e-vírgula e dois-pontos viram vírgula (pausa mais curta e fluida)
  t = t.replace(/[;:]/g, ",");
  // colapsa vírgulas duplicadas que podem ter surgido das substituições acima
  t = t.replace(/,\s*,/g, ",").replace(/\s+,/g, ",").replace(/,(?=\S)/g, ", ");
  // ponto final seguido de espaço + minúscula é provavelmente abreviação ou
  // continuação — vira vírgula pra fluir melhor
  t = t.replace(/\.\s+([a-záéíóúâêôãõç])/g, ", $1");
  // garante pontuação final pra evitar corte seco, mas evita ponto duro:
  // prefere "..." que sinaliza encerramento mais natural na voz
  if (t && !/[.!?…]$/.test(t)) t += ".";
  return t;
}

interface TtsConfig {
  voice_id: string;
  model_id: string;
  stability: number;
  similarity_boost: number;
  style: number;
  use_speaker_boost: boolean;
  speed: number;
  ambient_enabled?: boolean;
  ambient_url?: string | null;
  ambient_volume?: number;
}

const TTS_SAMPLE_RATE = 44100;

function uint8ToBase64(buf: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) {
    binary += String.fromCharCode(...buf.subarray(i, i + chunk));
  }
  return btoa(binary);
}

// Mixa o ambiente (PCM 16-bit mono 44.1kHz) por baixo da voz (também PCM16 mono 44.1kHz),
// fazendo loop e fade in/out de 200ms para não estourar.
function mixAmbientIntoVoice(
  voicePcm: Uint8Array,
  ambientPcm: Uint8Array,
  ambientGain: number,
): Uint8Array {
  const voiceView = new DataView(voicePcm.buffer, voicePcm.byteOffset, voicePcm.byteLength);
  const ambView = new DataView(ambientPcm.buffer, ambientPcm.byteOffset, ambientPcm.byteLength);
  const voiceSamples = Math.floor(voicePcm.length / 2);
  const ambSamples = Math.floor(ambientPcm.length / 2);
  if (ambSamples === 0) return voicePcm;

  const out = new Uint8Array(voicePcm.length);
  const outView = new DataView(out.buffer);

  const fadeSamples = Math.min(Math.floor(0.2 * TTS_SAMPLE_RATE), Math.floor(voiceSamples / 4));

  // offset aleatório no ambiente pra não começar sempre igual
  const ambOffset = Math.floor(Math.random() * ambSamples);

  for (let i = 0; i < voiceSamples; i++) {
    const v = voiceView.getInt16(i * 2, true);
    const a = ambView.getInt16(((i + ambOffset) % ambSamples) * 2, true);

    let envelope = 1;
    if (i < fadeSamples) envelope = i / fadeSamples;
    else if (i > voiceSamples - fadeSamples) envelope = (voiceSamples - i) / fadeSamples;

    const mixed = v + Math.round(a * ambientGain * envelope);
    const clamped = Math.max(-32768, Math.min(32767, mixed));
    outView.setInt16(i * 2, clamped, true);
  }
  return out;
}

async function fetchAmbientPcm(url: string): Promise<Uint8Array | null> {
  try {
    const r = await fetch(url);
    if (!r.ok) {
      console.warn("[ambient] fetch fail:", r.status);
      return null;
    }
    return new Uint8Array(await r.arrayBuffer());
  } catch (e) {
    console.warn("[ambient] fetch exception:", e);
    return null;
  }
}

async function pcmToMp3Base64(pcm: Uint8Array): Promise<string> {
  // @ts-ignore - import dinâmico de lib JS
  const lamejsMod: any = await import("https://esm.sh/@breezystack/lamejs@1.2.7");
  const lamejs = lamejsMod.default ?? lamejsMod;
  const encoder = new lamejs.Mp3Encoder(1, TTS_SAMPLE_RATE, 128);

  const samples = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.byteLength / 2));
  const blockSize = 1152;
  const mp3Chunks: Uint8Array[] = [];
  for (let i = 0; i < samples.length; i += blockSize) {
    const chunk = samples.subarray(i, i + blockSize);
    const mp3buf = encoder.encodeBuffer(chunk);
    if (mp3buf.length > 0) mp3Chunks.push(new Uint8Array(mp3buf));
  }
  const tail = encoder.flush();
  if (tail.length > 0) mp3Chunks.push(new Uint8Array(tail));

  const total = mp3Chunks.reduce((s, c) => s + c.length, 0);
  const merged = new Uint8Array(total);
  let off = 0;
  for (const c of mp3Chunks) { merged.set(c, off); off += c.length; }
  return uint8ToBase64(merged);
}

async function generateTtsBase64(
  _apiKey: string, // legado
  text: string,
  ttsCfg: TtsConfig,
): Promise<{ base64: string; mimetype: string } | null> {
  const elevenKey = Deno.env.get("ELEVENLABS_API_KEY");
  if (!elevenKey) {
    console.error("tts: ELEVENLABS_API_KEY não configurada");
    return null;
  }
  const cleanText = sanitizeForTts(text);
  if (!cleanText) {
    console.error("tts: texto vazio após sanitização");
    return null;
  }

  const wantsAmbient = !!ttsCfg.ambient_enabled && !!ttsCfg.ambient_url;
  // Se quer ambiente, pede TTS em PCM pra mixar; senão, MP3 direto (caminho rápido).
  const outputFormat = wantsAmbient ? "pcm_44100" : "mp3_44100_128";

  try {
    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${ttsCfg.voice_id}?output_format=${outputFormat}`,
      {
        method: "POST",
        headers: {
          "xi-api-key": elevenKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          text: cleanText,
          model_id: ttsCfg.model_id,
          language_code: "pt",
          voice_settings: {
            stability: ttsCfg.stability,
            similarity_boost: ttsCfg.similarity_boost,
            style: ttsCfg.style,
            use_speaker_boost: ttsCfg.use_speaker_boost,
            speed: ttsCfg.speed,
          },
          apply_text_normalization: "auto",
        }),
      },
    );
    if (!res.ok) {
      console.error("tts fail:", res.status, (await res.text()).slice(0, 300));
      return null;
    }
    const audioBuf = new Uint8Array(await res.arrayBuffer());

    if (!wantsAmbient) {
      return { base64: uint8ToBase64(audioBuf), mimetype: "audio/mpeg" };
    }

    // Mixa ambiente
    console.log("[ambient] mixando — voz:", audioBuf.length, "bytes");
    const ambient = await fetchAmbientPcm(ttsCfg.ambient_url!);
    if (!ambient) {
      console.warn("[ambient] indisponível, encodando voz pura");
      const mp3Only = await pcmToMp3Base64(audioBuf);
      return { base64: mp3Only, mimetype: "audio/mpeg" };
    }
    const gain = Math.max(0, Math.min(0.6, Number(ttsCfg.ambient_volume ?? 0.15)));
    const mixed = mixAmbientIntoVoice(audioBuf, ambient, gain);
    const mp3Base64 = await pcmToMp3Base64(mixed);
    return { base64: mp3Base64, mimetype: "audio/mpeg" };
  } catch (e) {
    console.error("tts exception:", e);
    return null;
  }
}

async function sendWhatsAppAudio(
  evoUrl: string,
  evoKey: string,
  evoInstance: string,
  phone: string,
  base64: string,
): Promise<{ ok: boolean; status: number; response: any }> {
  const url = `${evoBaseUrl(evoUrl)}/message/sendWhatsAppAudio/${evoInstance}`;
  const body = JSON.stringify({ number: phone, audio: base64, encoding: true });
  console.log("evolution sendAudio →", url, "phone:", phone, "len:", base64.length);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: evoKey },
      body,
    });
    const raw = await res.text();
    let json: any = {};
    try { json = JSON.parse(raw); } catch { json = { raw }; }
    return { ok: res.ok, status: res.status, response: json };
  } catch (e) {
    console.error("evolution sendAudio EXCEPTION", e);
    return { ok: false, status: 0, response: { error: String(e) } };
  }
}

type TtsTrigger = "cliente_pediu" | "cliente_mandou_audio" | "ambos" | "nunca";

function shouldRespondWithAudio(
  messages: any[],
  trigger: TtsTrigger = "ambos",
): boolean {
  if (trigger === "nunca") return false;
  // Pega última mensagem do usuário
  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  if (!lastUser) return false;
  const text = (lastUser.content || "").toLowerCase();

  // Triggers explícitos (pedido textual)
  const audioRequests = [
    "manda em áudio", "manda em audio", "manda audio", "manda áudio",
    "responde em áudio", "responde em audio", "responde por audio", "responde por áudio",
    "manda por áudio", "manda por audio", "envia em áudio", "envia em audio",
    "prefiro áudio", "prefiro audio", "pode mandar áudio", "pode mandar audio",
  ];
  const askedForAudio = audioRequests.some((p) => text.includes(p));
  if (askedForAudio && (trigger === "cliente_pediu" || trigger === "ambos")) return true;

  // Auto-detect: cliente mandou áudio (transcrito)
  const md = lastUser.metadata as { audio_transcribed?: boolean } | null;
  const sentAudio = md?.audio_transcribed === true;
  if (sentAudio && (trigger === "cliente_mandou_audio" || trigger === "ambos")) return true;

  return false;
}

function matchesHandoffKeyword(message: string, keyword: string): boolean {
  const text = message.toLowerCase();
  const kw = keyword.trim().toLowerCase();
  if (!kw) return false;
  if (kw.includes(" ")) return text.includes(kw);
  return new RegExp(`(^|[^\\p{L}\\p{N}])${kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "u").test(text);
}

// Detecta quando a IA verbalmente PROMETE encaminhar/transferir para humano
// mas não chamou a tool handoff_commercial — evita conversas órfãs.
const ASSISTANT_HANDOFF_PROMISE_PATTERNS: RegExp[] = [
  /\bvou\s+(?:te\s+)?(?:transferir|encaminhar|passar)\b/i,
  /\bj[aá]\s+(?:vou\s+)?(?:te\s+)?(?:passar|passei|encaminhar|encaminhei)\s+(?:seu\s+contato|pra\s+(?:equipe|time)\s+comercial|pro\s+comercial)/i,
  /\b(?:passar|passei|passando)\s+seu\s+contato\b/i,
  /\b(?:vou|j[aá])\s+pedir\s+(?:pra|para)\s+(?:um\s+)?(?:atendente|algu[eé]m|humano|consultor|vendedor|equipe)\b/i,
  /\bem\s+(?:instantes|breve)\s+algu[eé]m\s+(?:te\s+)?(?:vai\s+)?(?:chamar|responder|ligar|atender)\b/i,
  /\b(?:atendente|consultor|vendedor)\s+humano\b/i,
];

function detectsAssistantHandoffPromise(text: string): boolean {
  if (!text) return false;
  return ASSISTANT_HANDOFF_PROMISE_PATTERNS.some((re) => re.test(text));
}


// ==================== K2COB — Desbloqueio (Confiança / Especial 24h) ====================
async function executeK2CobDesbloqueio(opts: {
  admin: any;
  supabaseUrl: string;
  serviceRole: string;
  kind: "confianca" | "especial";
  contratoId: string | null;
  conversationId: string | null;
  clientName: string | null;
  phone: string;
  args: Record<string, any>;
}) {
  const { admin, supabaseUrl, serviceRole, kind, contratoId, conversationId, clientName, phone, args } = opts;

  if (!contratoId) {
    return { ok: false, error: "sem_contrato_ixc_associado", need_handoff: true };
  }

  const fnName = kind === "confianca" ? "ixc-desbloqueio-confianca" : "ixc-desbloqueio-especial";
  const body: Record<string, any> = { ixc_contrato_id: contratoId };
  if (kind === "especial") body.dias = 1;

  let ixcResult: any = null;
  let ok = false;
  let alreadyUsed = false;
  let transientError = false;
  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/${fnName}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceRole}` },
      body: JSON.stringify(body),
    });
    ixcResult = await res.json().catch(() => ({}));
    const rawText = JSON.stringify(ixcResult).toLowerCase();
    alreadyUsed =
      /desbloqueio.*confian[cç]a.*(j[aá] (foi )?utilizad|us[aá]d|n[aã]o est[aá] dispon[íi]vel)/i.test(JSON.stringify(ixcResult)) ||
      /already|j[aá]_us|used_in_cycle|contrato_j[aá]_desbloqueado/i.test(rawText);
    // Erros transientes de infraestrutura IXC (sessão expirou, timeout, 5xx,
    // "reload_page", "efetuar login novamente") — não são "não pode desbloquear",
    // são "falhou no meio do caminho". A IA precisa saber que deve pedir 1
    // minutinho ao cliente e chamar a tool DE NOVO antes de derivar para humano.
    transientError =
      /sess[ãa]o (foi )?finalizada|efetuar login novamente|reload_page|timeout|econnreset|fetch failed|503|502|504/i.test(rawText);
    // ok final:
    //  - respeita o `ok` do subfunction
    //  - MAS força false se detectamos alreadyUsed (protege contra o
    //    false-positive do regex do sub-endpoint, que já foi corrigido, mas
    //    aqui é defesa em profundidade).
    ok = !!ixcResult?.ok && !alreadyUsed;
  } catch (e) {
    ixcResult = { error: (e as any)?.message ?? String(e) };
    transientError = true;
  }

  // Log unificado (para relatório 30 em 30 min)
  try {
    await admin.from("k2cob_unlock_events").insert({
      conversation_id: conversationId,
      ixc_contrato_id: contratoId,
      client_name: clientName,
      phone,
      unlock_kind: kind,
      success: ok,
      already_used_in_cycle: alreadyUsed,
      motivo: args?.motivo ?? null,
      comprovante_resumo: args?.comprovante_resumo ?? null,
      ixc_response: ixcResult,
    });
  } catch (e) {
    console.warn("[k2cob-unlock] log insert failed:", (e as any)?.message);
  }

  // Timeline da conversa K2Cob
  if (conversationId) {
    try {
      await admin.from("k2cob_conversation_events").insert({
        conversation_id: conversationId,
        event_type: ok ? `desbloqueio_${kind}_sucesso` : `desbloqueio_${kind}_falha`,
        note: ok
          ? `Isabela executou desbloqueio ${kind}. Motivo: ${args?.motivo ?? "—"}`
          : `Tentativa de desbloqueio ${kind} falhou${alreadyUsed ? " (já usado no ciclo)" : transientError ? " (erro transiente IXC)" : ""}.`,
        metadata: { ixc: ixcResult, args, alreadyUsed, transientError },
      });
    } catch (e) {
      console.warn("[k2cob-unlock] event insert failed:", (e as any)?.message);
    }
  }

  if (ok) {
    return {
      ok: true,
      kind,
      valid_for: kind === "confianca" ? "3 dias" : "24h (até compensação)",
      confirm_navigation:
        "IMPORTANTE: pergunte agora ao cliente se a conexão voltou a navegar; se não voltar em ~5min, tente a tool de novo antes de handoff.",
    };
  }

  // Falha transiente: NÃO derive ainda. Peça 1 minutinho e tente de novo.
  // Mesma filosofia do PIX: o cliente não pode ficar esperando horas por causa
  // de um erro pontual de sessão/rede.
  if (transientError) {
    return {
      ok: false,
      kind,
      transient: true,
      hint:
        "Erro TRANSIENTE no IXC (sessão expirou / rede). NÃO chame handoff_humano ainda. " +
        "Responda ao cliente algo curto e humano tipo: \"Só um minutinho, {nome}, deixa eu tentar liberar aqui do meu lado 🙏\". " +
        "Em seguida, na PRÓXIMA rodada de tools, chame a MESMA tool novamente (é seguro, é idempotente). " +
        "Só chame handoff_humano se falhar de novo na segunda tentativa.",
      raw: ixcResult,
    };
  }

  return {
    ok: false,
    kind,
    already_used_in_cycle: alreadyUsed,
    hint: alreadyUsed && kind === "confianca"
      ? "Cliente já usou o desbloqueio de confiança neste ciclo. Se tiver comprovante de pagamento validado, tente k2cob_desbloqueio_especial_24h. Caso contrário, oriente o pagamento."
      : "Falha ao executar no IXC (não é transiente). Chame handoff_humano com o resumo do que foi tentado.",
    raw: ixcResult,
  };
}


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    const EVO_URL = Deno.env.get("EVOLUTION_API_URL");
    const EVO_KEY = Deno.env.get("EVOLUTION_API_KEY");
    const EVO_INSTANCE = Deno.env.get("EVOLUTION_INSTANCE");
    const COMMERCIAL_NUMBER = Deno.env.get("COMMERCIAL_HANDOFF_NUMBER") ?? null;
    const RETENCAO_NUMBER = Deno.env.get("RETENCAO_HANDOFF_NUMBER") ?? COMMERCIAL_NUMBER;
    let cloudCreds = getCloudCredentials();

    if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY not set");
    if (!cloudCreds && (!EVO_URL || !EVO_KEY || !EVO_INSTANCE)) throw new Error("WhatsApp sender not configured");

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const { conversation_id, phone } = (await req.json()) as Payload;

    const { data: cfg } = await admin
      .from("whatsapp_ai_config")
      .select("*")
      .limit(1)
      .maybeSingle();
    if (!cfg || !cfg.enabled) {
      return new Response(JSON.stringify({ skipped: "ai_disabled" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: history } = await admin
      .from("whatsapp_messages")
      .select("role, content, created_at, metadata")
      .eq("conversation_id", conversation_id)
      .order("created_at", { ascending: false })
      .limit(cfg.max_messages_per_conversation);

    const messages = (history ?? []).reverse();
    if (!messages.length) {
      return new Response(JSON.stringify({ error: "no messages" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const lastUserMsg = [...messages].reverse().find((m) => m.role === "user");
    if (!lastUserMsg) {
      return new Response(JSON.stringify({ skipped: "no user message" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }


    // ============ HORÁRIO COMERCIAL ============
    // Atendimento: seg-sáb 09h-20h (America/Sao_Paulo). Fora desse horário,
    // o bot envia uma mensagem educada, registra a conversa na fila de
    // follow-up e o cron `business-hours-followup` retorna no próximo dia útil.
    if (!isWithinBusinessHours()) {
      // Tenta buscar primeiro nome (de churn ou da conversa) para personalizar
      let firstName: string | null = null;
      try {
        const { data: convForName } = await admin
          .from("whatsapp_conversations")
          .select("id, lead_id")
          .eq("id", conversation_id)
          .maybeSingle();
        const { data: churnForName } = await admin
          .from("churn_campaigns")
          .select("client_name")
          .eq("conversation_id", conversation_id)
          .maybeSingle();
        const fullName = churnForName?.client_name ?? null;
        if (fullName) firstName = String(fullName).trim().split(/\s+/)[0];
        void convForName;
      } catch (_) { /* nome é opcional */ }

      const offHoursMsg = offHoursReply(firstName);
      const sent = cloudCreds
        ? await sendCloudText({ creds: cloudCreds, phone, text: offHoursMsg })
        : await sendWhatsApp(EVO_URL!, EVO_KEY!, (await resolveInstanceName(EVO_URL!, EVO_KEY!, EVO_INSTANCE!)) ?? EVO_INSTANCE!, phone, offHoursMsg);

      await admin.from("whatsapp_messages").insert({
        conversation_id,
        role: "assistant",
        content: offHoursMsg,
        wa_message_id: (sent as any)?.messageId ?? null,
        status: sent.ok ? "sent" : "failed",
        metadata: { off_hours: true, evolution_ok: sent.ok },
      });

      // Registra na fila apenas se ainda não houver pendência aberta
      const { data: existing } = await admin
        .from("whatsapp_pending_followups")
        .select("id")
        .eq("conversation_id", conversation_id)
        .eq("status", "pending")
        .maybeSingle();

      if (!existing) {
        const scheduledFor = nextBusinessOpening();
        await admin.from("whatsapp_pending_followups").insert({
          conversation_id,
          phone,
          scheduled_for: scheduledFor.toISOString(),
          kind: "out_of_hours",
        });
      }

      return new Response(JSON.stringify({ off_hours: true, queued: !existing }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Handoff
    const handoffHit = (cfg.handoff_keywords as string[] | null)?.some((kw) =>
      matchesHandoffKeyword(lastUserMsg.content, kw),
    );
    if (handoffHit) {
      await admin
        .from("whatsapp_conversations")
        .update({ human_handoff: true, status: "handoff" })
        .eq("id", conversation_id);
      const handoffMsg =
        "Claro! 🙋 Vou te transferir para um atendente humano. Em instantes alguém vai te responder por aqui.";
      const sent = cloudCreds
        ? await sendCloudText({ creds: cloudCreds, phone, text: handoffMsg })
        : await sendWhatsApp(EVO_URL!, EVO_KEY!, (await resolveInstanceName(EVO_URL!, EVO_KEY!, EVO_INSTANCE!)) ?? EVO_INSTANCE!, phone, handoffMsg);
      await admin.from("whatsapp_messages").insert({
        conversation_id,
        role: "assistant",
        content: handoffMsg,
        wa_message_id: (sent as any)?.messageId ?? null,
        status: sent.ok ? "sent" : "failed",
        metadata: { handoff: true, evolution_ok: sent.ok },
      });
      return new Response(JSON.stringify({ handoff: true }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // RAG keyword
    let ragContext = "";
    const matches = await searchKnowledge(admin, lastUserMsg.content, cfg.rag_top_k);
    if (matches.length) {
      ragContext =
        "\n\n## Base de conhecimento (use APENAS se relevante):\n" +
        matches
          .map((m, i) => `[${i + 1}] ${m.title ?? m.category ?? "info"}: ${m.content}`)
          .join("\n\n");
    }

    // Lead context
    const { data: conv } = await admin
      .from("whatsapp_conversations")
      .select("lead_id, human_handoff, status, assigned_to, queue_key")
      .eq("id", conversation_id)
      .maybeSingle();

    // ============ ATLAS PILOT CONTEXT ============
    // Atlas pode usar o mesmo número/WABA do Lembrete D-1. Quando a conversa
    // estiver marcada como atlas_pilot, a Elis deve ignorar qualquer histórico
    // de cobrança/Sorte em Dia/K2Cob para não misturar personas.
    let atlasLead: any | null = null;
    let atlasOpportunity: any | null = null;
    let atlasContext = "";
    if ((conv as any)?.queue_key === "atlas_pilot") {
      try {
        cloudCreds = getLembreteCredentials() ?? cloudCreds;
        const phoneDigits = String(phone).replace(/\D/g, "");
        const phoneVariants = Array.from(new Set([
          phoneDigits,
          phoneDigits.replace(/^55/, ""),
          phoneDigits.startsWith("55") ? phoneDigits : `55${phoneDigits}`,
        ].filter(Boolean)));
        const { data: leadRows } = await admin
          .from("atlas_campaign_leads")
          .select("id, campaign_id, phone, whatsapp, current_stage, status, last_interaction_at, lead_ref")
          .or(phoneVariants.map((p) => `phone.eq.${p}`).concat(phoneVariants.map((p) => `whatsapp.eq.${p}`)).join(","))
          .in("status", ["active", "pending"])
          .order("last_interaction_at", { ascending: false, nullsFirst: false })
          .limit(1);
        atlasLead = leadRows?.[0] ?? null;

        const leadRef: any = atlasLead?.lead_ref ?? {};
        const cpf = String(leadRef.cpf ?? "").replace(/\D+/g, "");
        if (atlasLead?.campaign_id && cpf.length === 11) {
          const { data: opp } = await admin
            .from("atlas_opportunities")
            .select("id, nome, whatsapp, logradouro, numero, bairro, cidade, cep, nap_id, status, score, intent_score, current_provider, main_complaints, contract_status, willingness_to_change, best_contact_window, enrichment_score, enriched_at, reposition_count, handoff_at, handoff_conversation_id")
            .eq("campaign_id", atlasLead.campaign_id)
            .eq("cpf", cpf)
            .order("updated_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          atlasOpportunity = opp ?? null;
        }

        let sentTemplate = "";
        if (atlasLead?.campaign_id) {
          const { data: campaign } = await admin
            .from("atlas_campaigns")
            .select("id, template_id, name, source_nap_id")
            .eq("id", atlasLead.campaign_id)
            .maybeSingle();
          if (campaign?.template_id) {
            const { data: tpl } = await admin
              .from("atlas_wa_templates")
              .select("meta_name, body_preview")
              .eq("id", campaign.template_id)
              .maybeSingle();
            const nome = String(atlasOpportunity?.nome ?? leadRef.nome ?? leadRef.name ?? "Fernando");
            sentTemplate = String(tpl?.body_preview ?? "")
              .replace(/\{\{\s*1\s*\}\}/g, nome)
              .trim();
          }
        }

        const nome = atlasOpportunity?.nome ?? leadRef.nome ?? "cliente";
        const endereco = [atlasOpportunity?.logradouro, atlasOpportunity?.numero, atlasOpportunity?.bairro, atlasOpportunity?.cidade]
          .filter(Boolean)
          .join(", ");
        atlasContext = `\n\n## CONTEXTO ATLAS PILOTO — PRIORIDADE MÁXIMA\n` +
          `Esta conversa pertence ao piloto comercial Atlas. Persona correta: Elis, da K2 Network.\n` +
          `NÃO use persona Isabela, K2Cob, boleto, PIX, cobrança, Sorte em Dia ou dados de outro cliente, mesmo que apareçam no histórico anterior deste telefone.\n` +
          `Se houver mensagens anteriores de boleto/Sorte em Dia, trate como erro já reconhecido e retome o Atlas sem insistir no assunto.\n\n` +
          `Lead Atlas:\n` +
          `- Nome: ${nome}\n` +
          `- WhatsApp: ${phone}\n` +
          `- Endereço/região: ${endereco || "Vila União"}\n` +
          `- NAP: ${atlasOpportunity?.nap_id ?? "—"}\n` +
          `- Status: ${atlasOpportunity?.status ?? atlasLead?.current_stage ?? "EM_QUALIFICACAO_ELIS"}\n\n` +
          `Template comercial enviado ao cliente:\n${sentTemplate || "Olá! Analisei a cobertura da sua região e encontrei uma condição especial disponível. Posso explicar?"}\n\n` +
          `Objetivo da Elis:\n` +
          `1. Responder perguntas simples confirmando que é a K2 Network, empresa de internet.\n` +
          `2. Explicar que o contato é sobre condição/viabilidade de internet na região do endereço, não cobrança.\n` +
          `3. Pedir permissão para apresentar planos/valores ou validar interesse.\n` +
          `4. Se o cliente demonstrar interesse real, seguir qualificação comercial curta.\n` +
          `Resposta ideal para pergunta tipo "é empresa de internet?": confirmar, pedir desculpas pela confusão anterior se necessário, e retomar a oferta Atlas em 2-3 frases.\n\n` +
          `## HANDOFF ATLAS → K2Talks Comercial (REGRA CRÍTICA)\n` +
          `- No piloto Atlas, a ÚNICA tool de handoff permitida é **handoff_atlas_comercial**. NÃO chame handoff_commercial, handoff_retencao, handoff_financeiro ou handoff_humano nesta conversa.\n` +
          `- Chame handoff_atlas_comercial APENAS quando houver sinal INEQUÍVOCO de fechamento: cliente aceitou o plano específico apresentado, pediu para agendar visita/instalação, disse 'pode ativar / topo / fecha / quero contratar', ou explicitamente pediu falar com vendedor humano DEPOIS de ver planos.\n` +
          `- NÃO chame em: 'vou pensar', 'depois te falo', 'manda mais detalhes', 'quanto custa?' (primeira vez), 'me passa o link'. Nesses casos, continue conduzindo você mesma.\n` +
          `- Antes de chamar, você DEVE ter apresentado plano + condição comercial e recebido aceite claro. Preencha suggested_plan, intent, interest_level e um summary de 2-4 frases neutro.\n` +
          `- Depois do handoff, encerre com uma frase curta tipo: "Perfeito, ${nome.split(/\s+/)[0]}! Já passei seus dados pro nosso time comercial e um consultor vai te chamar aqui pra confirmar tudo e agendar. 🙌"\n\n` +
          `## ENRIQUECIMENTO DE LEAD (tool enrich_lead_atlas)\n` +
          `- SEMPRE que o cliente demonstrar interesse parcial/futuro mas NÃO for fechar agora ('vou pensar', 'meu contrato ainda tá em vigor', 'me chama mês que vem', 'preciso avaliar', 'agora não posso pagar'), chame **enrich_lead_atlas** com o que já ficou claro na conversa (não precisa perguntar tudo se o cliente já falou).\n` +
          `- Objetivo: coletar provedor atual, principais queixas, situação do contrato, disposição pra trocar, melhor janela pra retorno. Não é obrigatório perguntar cada campo — preencha só o que a conversa revelou; o resto pode ficar em branco.\n` +
          `- Se disposição=Baixo/Médio → agende reposicionamento (7/14/30 dias) e ENCERRE com frase curta: "Perfeito ${nome.split(/\s+/)[0]}, entendi! Vou te chamar de novo em [janela] com uma condição mais alinhada, tudo bem? 🙌".\n` +
          `- Se disposição=Alto mas há bloqueio (contrato ativo, ex.): enriquece E ainda tenta apresentar plano para handoff.\n` +
          `- NÃO chame se o cliente pediu opt-out ("não quero", "pare de mandar mensagens", "descadastra") — nesses casos apenas confirme o descadastro sem chamar tool.\n` +
          (atlasOpportunity?.enriched_at ? (
            `\n## LEAD JÁ ENRIQUECIDO EM CONTATO ANTERIOR — 2ª RODADA (personalize!)\n` +
            `- Provedor atual: ${atlasOpportunity.current_provider ?? "—"}\n` +
            `- Queixas conhecidas: ${atlasOpportunity.main_complaints ?? "—"}\n` +
            `- Situação do contrato: ${atlasOpportunity.contract_status ?? "—"}\n` +
            `- Disposição p/ trocar: ${atlasOpportunity.willingness_to_change ?? "—"}\n` +
            `- Janela combinada: ${atlasOpportunity.best_contact_window ?? "—"}\n` +
            `- Rodadas de reposicionamento anteriores: ${atlasOpportunity.reposition_count ?? 0}\n` +
            `INSTRUÇÕES: comece a conversa reconhecendo o histórico — ex.: "Oi ${nome.split(/\s+/)[0]}! Você me falou que tá com [provedor] e reclamava de [queixa]. Como tá agora? Consegui fechar uma condição melhor pra você." — foque nas objeções conhecidas. Se willingness=Alto, vá direto para plano+fechamento. Se Médio, explore mais antes de qualificar. Se Baixo, apenas valide timing e, se não avançar, chame enrich_lead_atlas novamente com nova janela.`
          ) : "");
        console.log("[persona] ATLAS_PILOT ativada", { conversation_id, campaign_lead_id: atlasLead?.id, campaign_id: atlasLead?.campaign_id });
      } catch (e) {
        console.warn("[persona] atlas pilot detect failed:", (e as any)?.message);
      }
    }

    // Guard: se um agente humano já assumiu (assigned_to setado), a IA NÃO
    // deve responder em paralelo. Evita bot + agente falando ao mesmo tempo.
    if (conv && (conv as any).assigned_to) {
      console.log("[whatsapp-ai-respond] skip — atendente humano já assumiu", {
        conversation_id, assigned_to: (conv as any).assigned_to, queue_key: (conv as any).queue_key,
      });
      return new Response(
        JSON.stringify({ ok: true, skipped: "human_assigned", assigned_to: (conv as any).assigned_to }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (conv?.human_handoff === true) {
      const { data: latestAssistant } = await admin
        .from("whatsapp_messages")
        .select("metadata")
        .eq("conversation_id", conversation_id)
        .eq("role", "assistant")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const meta = latestAssistant?.metadata as { handoff?: boolean; evolution_ok?: boolean } | null;
      if (meta?.handoff === true && meta?.evolution_ok !== true) {
        console.warn("clearing stale handoff before AI response", conversation_id);
        await admin
          .from("whatsapp_conversations")
          .update({ human_handoff: false, status: "open" })
          .eq("id", conversation_id);
      }
    }


    let leadContext = "";
    if (conv?.lead_id) {
      const { data: lead } = await admin
        .from("leads")
        .select("name, provider, plan, price, download, upload, ping, city, region")
        .eq("id", conv.lead_id)
        .maybeSingle();
      if (lead) {
        leadContext = `\n\n## Contexto do lead (já testou a internet conosco):
- Nome: ${lead.name ?? "—"}
- Provedor atual: ${lead.provider ?? "—"} (plano: ${lead.plan ?? "—"}, R$ ${lead.price ?? "—"}/mês)
- Resultado do teste: ${lead.download ?? "—"} Mbps download, ${lead.upload ?? "—"} Mbps upload, ${lead.ping ?? "—"}ms ping
- Localização: ${lead.city ?? "—"}/${lead.region ?? "—"}`;
      }
    }

    // ============ CHURN CAMPAIGN CONTEXT ============
    // Pode haver múltiplas linhas em churn_campaigns para a mesma conversation_id
    // (um cliente com vários contratos). maybeSingle() retorna null quando há >1 linha,
    // o que fazia a persona Elis nunca ser ativada. Pegamos a mais recente.
    let churnContext = "";
    const { data: churnRows } = await admin
      .from("churn_campaigns")
      .select("*")
      .eq("conversation_id", conversation_id)
      .order("cancellation_date", { ascending: false })
      .limit(1);
    const churn = churnRows?.[0] ?? null;

    // ============ RETENÇÃO FINAL CONTEXT ============
    const { data: retencaoRows } = await admin
      .from("retencao_final_alvo")
      .select("id, client_name, motivo_categoria, motivo_raw, city, plano, plano_valor, valor_em_aberto, tenure_days, conversation_id, handoff_sent_at, handoff_briefing, ixc_client_id, ixc_contract_id, phone")
      .eq("conversation_id", conversation_id)
      .order("created_at", { ascending: false })
      .limit(1);
    const retencao = retencaoRows?.[0] ?? null;

    churnContext = buildChurnContext(churn as any) + buildRetencaoFinalContext(retencao as any);
    console.log(`[persona] conversation_id=${conversation_id} churn=${churn ? "YES" : "NO"} retencao=${retencao ? "YES" : "NO"}`);

    // ============ ISABELA · K2COB CONTEXT ============
    // Ativa a persona Isabela quando o telefone pertence à carteira de cobrança
    // K2Cob (carteira atual OU outreach recente OU conversa K2Cob aberta).
    // Win-back (Elis) e Retenção Final (Cecilia retenção) têm prioridade — se já
    // forem detectados acima, NÃO sobrescrevemos.
    let isabelaContext = "";
    let isK2CobConversation = false;
    let isabelaContractId: string | null = null;
    let isabelaK2CobConvId: string | null = null;
    let isabelaClientName: string | null = null;
    // Detecção real:
    if (!atlasLead && !churn && !retencao) {
      try {
        const phoneDigits = String(phone).replace(/\D/g, "");
        const phoneVariants = Array.from(new Set([
          phoneDigits,
          phoneDigits.replace(/^55/, ""),
          phoneDigits.startsWith("55") ? phoneDigits : `55${phoneDigits}`,
        ]));
        const last8 = phoneDigits.slice(-8);

        // 1) Cliente está na carteira K2Cob? (snapshot mais recente)
        const { data: alvoRows } = await admin
          .from("k2cob_contratos_alvo")
          .select("client_name, ixc_contract_id, ixc_client_id, city, plano, plano_valor, status_internet, status_label, dias_atraso, valor_em_aberto, titulos_em_aberto, vencimento_mais_antigo, pix_valor, pix_vencimento, pix_cached_at, pix_last_error")
          .or(phoneVariants.map((p) => `phone.eq.${p}`).concat([`phone.ilike.%${last8}`]).join(","))
          .order("snapshot_em", { ascending: false, nullsFirst: false })
          .limit(1);
        const alvo = alvoRows?.[0] ?? null;

        // 2) Conversa K2Cob aberta deste telefone?
        const { data: openConv } = await admin
          .from("k2cob_conversations")
          .select("id, status, ixc_contract_id")
          .eq("phone", phoneDigits)
          .neq("status", "encerrada")
          .order("last_message_at", { ascending: false, nullsFirst: false })
          .limit(1)
          .maybeSingle();

        const ixcContractId = alvo?.ixc_contract_id ?? openConv?.ixc_contract_id ?? null;

        // 3) Outreach recente (14 dias) — via ixc_contract_id
        let outreach: any[] = [];
        if (ixcContractId) {
          const since14d = new Date(Date.now() - 14 * 86400000).toISOString();
          const { data: outRows } = await admin
            .from("k2cob_outreach")
            .select("bucket_key, status_label_at_send, dias_atraso_at_send, sent_at, delivered_at, read_at, replied_at")
            .eq("ixc_contract_id", ixcContractId)
            .gte("sent_at", since14d)
            .order("sent_at", { ascending: false })
            .limit(5);
          outreach = outRows ?? [];
        }

        // 4) Últimas conversas K2Cob encerradas (90 dias)
        const since90d = new Date(Date.now() - 90 * 86400000).toISOString();
        const { data: pastConvs } = await admin
          .from("k2cob_conversations")
          .select("closed_at, outcome, closing_note, last_inbound_at")
          .eq("phone", phoneDigits)
          .eq("status", "encerrada")
          .gte("closed_at", since90d)
          .order("closed_at", { ascending: false })
          .limit(3);

        // 5) Eventos recentes da conversa atual (se houver)
        let events: any[] = [];
        if (openConv?.id) {
          const { data: evRows } = await admin
            .from("k2cob_conversation_events")
            .select("event_type, note, created_at")
            .eq("conversation_id", openConv.id)
            .order("created_at", { ascending: false })
            .limit(5);
          events = evRows ?? [];
        }

        const hasK2CobSignal = !!alvo || !!openConv || outreach.length > 0 || (pastConvs && pastConvs.length > 0);
        if (hasK2CobSignal) {
          isK2CobConversation = true;
          isabelaContractId = ixcContractId ? String(ixcContractId) : null;
          isabelaK2CobConvId = openConv?.id ?? null;
          isabelaClientName = alvo?.client_name ?? null;
          isabelaContext = buildIsabelaContext({
            alvo: alvo as any,
            outreach,
            pastConversations: pastConvs ?? [],
            events,
            phone: phoneDigits,
          });
          console.log(`[persona] ISABELA ativada — alvo=${!!alvo} openConv=${!!openConv} outreach=${outreach.length} past=${pastConvs?.length ?? 0}`);
        }
      } catch (e) {
        console.warn("[persona] isabela detect failed:", (e as any)?.message);
      }
    }

    const ixcInstructions = `\n\n## Ferramentas IXC (ERP K2 Network)
Você tem acesso ao ERP da K2 Network via tools. Use-as quando o usuário:
- Falar como cliente atual (suporte, fatura, plano, cancelamento, problema)
- Perguntar se atendemos uma cidade/região (use **ixc_list_coverage** — lista de cidades com clientes ATIVOS no nosso banco; é a fonte da verdade)

⚠️ COBERTURA — REGRAS CRÍTICAS:
- NUNCA negue cobertura sem antes chamar **ixc_list_coverage**.
- Se o cliente afirmar que JÁ é ou JÁ FOI cliente da K2 em determinada cidade (ou que o vizinho/prédio é cliente), considere cobertura CONFIRMADA naquela cidade — não conteste, mesmo se a tool não retornar a cidade. Em caso de divergência, peça desculpas e siga assumindo que atendemos.
- Compare nomes ignorando acentos e maiúsculas (ex.: "São Bernardo do Campo" = "sao bernardo do campo" = "SBC" = "São Bernardo"). Use match parcial.
- Nunca diga "não chega aí" / "não atendemos" baseado apenas em uma busca que não retornou — diga que vai confirmar com o time se houver dúvida.
- ⛔ COBERTURA PONTUAL (CEP / endereço específico): aparecer a CIDADE em ixc_list_coverage NÃO garante que aquele CEP/rua/bairro tenha rede instalada — atendemos só PARTE de cada cidade. NUNCA prometa "atendemos sim", "podemos transferir", "fazemos a mudança" só porque a cidade está na lista. Quando o cliente pedir mudança de endereço, transferência, ou perguntar se atendemos um CEP/rua/bairro/condomínio específico, sua resposta DEVE ser cautelosa: diga que precisa CONFIRMAR a viabilidade técnica daquele endereço com o time (ex.: "Deixa eu checar a viabilidade nesse endereço com o time técnico e já te confirmo, tá? Sem promessa antes da checagem."). Em seguida, chame **handoff_humano** (ou handoff_retencao se já houver acordo de retenção) com o endereço/CEP no summary para que um humano valide a cobertura real. ÚNICA exceção: o cliente afirmar que vizinho/prédio/parente já é cliente K2 naquele mesmo endereço — aí pode considerar viável.
- Mencionar cancelamento ou histórico de chamados/OS (use **ixc_get_tickets**)


⚠️ PLANOS E PREÇOS: NUNCA use ferramenta para buscar valores de planos. Os preços, velocidades e condições comerciais oficiais estão SEMPRE na Base de Conhecimento (seção acima). Se a KB não tiver a informação, diga que vai confirmar com o time comercial — NUNCA invente preços.

Fluxo recomendado:
1. Ao primeiro indício de "sou cliente" ou pedido de suporte, chame **ixc_find_client** SEM CPF — o sistema busca automaticamente pelo WhatsApp dele (${phone}).
2. Se não encontrar, peça o CPF de forma educada: "Pra eu te localizar no sistema, me passa seu CPF? 🙏"
3. Quando o usuário responder com CPF, chame **ixc_find_client** com o CPF.
4. Com o client_id em mãos, use **ixc_get_contracts** ou **ixc_get_tickets** conforme a dúvida.
5. NÃO invente dados — se o IXC não retornar, diga que vai transferir para um humano.

IMPORTANTE: nunca exponha IDs internos, motivo de cancelamento detalhado ou dados de outro cliente. Resuma com empatia.`;

    // Fallback: se a mensagem do usuário contém frases típicas de autorização e a campanha
    // de win-back ainda não fez handoff, instruímos a IA explicitamente a chamar a tool agora.
    let handoffNudge = "";
    if (churn && !(churn as any).handoff_sent_at) {
      if (detectsFinancialIntent(lastUserMsg.content)) {
        handoffNudge =
          `\n\n## ⚠️ INTENÇÃO FINANCEIRA DETECTADA\nO cliente está pedindo algo financeiro (débitos, boletos, 2ª via, negociação). ` +
          `Você DEVE chamar a tool **handoff_financeiro** AGORA, com subject e summary, e NÃO chame handoff_commercial. ` +
          `Depois responda gentilmente avisando que o time financeiro vai verificar e retornar.`;
      } else if (detectsCommercialHandoff(lastUserMsg.content)) {
        handoffNudge =
          `\n\n## 🔎 POSSÍVEL SINAL DE FECHAMENTO\nO cliente usou uma expressão que pode indicar fechamento. ANTES de chamar handoff_commercial, confirme: você já apresentou um plano específico? Ele aceitou esse plano de forma clara? Se SIM nas duas, chame **handoff_commercial** com suggested_plan, offer_used, interest_level e summary. Se NÃO, conduza você mesma: apresente plano/condição, tire dúvida, e SÓ encaminhe quando houver aceite real.`;
      }
    }

    const financialPolicyNote = `\n\n[POLÍTICA — ROTEAMENTO DE HANDOFF — LEIA COM ATENÇÃO]\nVocê é a interface principal. O handoff humano é EXCEÇÃO, não regra.\n\nANTES de chamar qualquer tool de handoff comercial, você DEVE:\n1. Ter apresentado plano(s) e/ou condição comercial ao cliente (use **send_marketing_material** se ele quer ver opções).\n2. Ter tirado dúvidas dele com base na KB / contexto da conversa.\n3. Ter recebido um sinal INEQUÍVOCO de fechamento ou pedido explícito por humano DEPOIS desse processo.\n\nQuando chamar cada tool:\n- **handoff_commercial** (win-back): SÓ se o cliente (a) aceitou um plano específico que você já apresentou e quer formalizar/instalar, OU (b) explicitamente pediu vendedor humano DEPOIS de você já ter conduzido a oferta, OU (c) tem uma demanda comercial fora do seu alcance (condição customizada, viabilidade especial). Frases como "vou pensar", "depois te falo", "manda mais detalhes", "tô analisando" NÃO são fechamento — continue conduzindo você mesma.\n- **handoff_financeiro**: cliente pede débito, boleto, 2ª via, negociação, parcelamento, acordo. Use subject e summary.\n- **handoff_retencao**: cliente em campanha de retenção final que aceitou proposta.\n\nVocê NÃO precisa se preocupar com template/janela de 24h — o backend decide automaticamente como entregar a mensagem ao time. Apenas escolha a tool correta NO MOMENTO CORRETO. Em dúvida, NÃO chame handoff — pergunte mais ou responda com o que você sabe. É melhor uma conversa a mais com você do que despejar lead frio na fila do comercial.`;

    // 🎭 SEPARAÇÃO DE PERSONAS:
    // - Se a conversa pertence ao Atlas Piloto → persona é ELIS (K2 Network)
    // - Se a conversa pertence a win-back (churn) → persona é ELIS (K2 Network)
    // - Se a conversa pertence a retenção final → persona é CECILIA (K2 Network)
    // - Caso contrário → persona é CECÍLIA (VerificaNet), prompt normal
    // Nunca misturar as identidades no mesmo systemPrompt.
    const isAtlasPilotConversation = !!atlasLead;
    const isChurnConversation = !!churn;
    const isRetencaoConversation = !!retencao;
    const isK2Campaign = isAtlasPilotConversation || isChurnConversation || isRetencaoConversation;

    // Prompts e guia de humanização vêm da tabela whatsapp_ai_config (UI de Bot IA → Configuração).
    // Defaults só são usados se a coluna estiver vazia (não deveria acontecer — tem DEFAULT no banco).
    const elisBasePrompt = (cfg as any).elis_base_prompt ||
      `Você é a Elis, analista de relacionamento da K2 Network. Conduz pesquisa win-back. Tom curto e empático.`;

    const retencaoBasePrompt = (cfg as any).retencao_base_prompt ||
      `Você é a Cecilia, analista de retenção final da K2 Network. Conduz negociação de última chance com clientes que solicitaram cancelamento. Tom curto, empático, humano e ligeiramente vulnerável.`;

    const activeBasePrompt = isAtlasPilotConversation
      ? elisBasePrompt
      : isChurnConversation
      ? elisBasePrompt
      : isRetencaoConversation
        ? retencaoBasePrompt
        : isK2CobConversation
          ? ((cfg as any).isabela_base_prompt || ISABELA_BASE_PROMPT)
          : cfg.system_prompt;

    const humanizationGuide = (cfg as any).humanization_guide
      ? `\n\n${(cfg as any).humanization_guide}`
      : "";

    // Capacidade técnica de áudio: nota fixa pro modelo nunca dizer "sou texto".
    const audioEnabled = (cfg as any).tts_enabled !== false;
    const audioCapabilityNote = audioEnabled
      ? `\n\n[CAPACIDADE TÉCNICA — IMPORTANTE]\nVocê PODE responder em áudio. Quando o cliente pedir resposta em áudio ou quando ele mesmo mandar um áudio, o sistema converte automaticamente sua resposta de texto em voz e envia como mensagem de áudio no WhatsApp. Você NÃO precisa fazer nada diferente — apenas escreva a resposta normalmente, mantendo-a natural pra ser ouvida (frases curtas, sem markdown, sem emojis, no máximo ~${(cfg as any).tts_max_chars ?? 500} caracteres pra áudio). NUNCA diga que "não consegue gravar áudio", que é "um sistema de texto" ou que "não tem essa funcionalidade" — isso é FALSO e quebra a experiência do cliente.`
      : "";

    // Material de marketing — instrução fixa
    const marketingNote = `\n\n[MATERIAIS DE MARKETING]\nQuando o cliente pedir os planos, valores, preços, "uma tabela", "um folder" ou perguntar quanto custa cada plano, CHAME a tool **send_marketing_material** com kind="planos_default" — o sistema envia automaticamente o folder oficial atualizado da K2. Em paralelo, escreva uma frase CURTA acompanhando (ex.: "Olha aqui nossos planos atualizados 👇 qualquer dúvida me chama"). NUNCA recite a tabela inteira por texto — sempre prefira mandar o folder oficial.`;

    // Horário comercial — instrução fixa para TODAS as personas (Elis, Cecilia retencao e Cecília VerificaNet).
    // Determina contexto horário ATUAL para orientar a IA com precisão.
    const nowSP = (() => {
      const fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Sao_Paulo",
        hour: "2-digit", hour12: false, weekday: "short",
      });
      const parts = fmt.formatToParts(new Date());
      const hour = parseInt(parts.find(p => p.type === "hour")?.value ?? "0", 10) % 24;
      const wdMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
      const weekday = wdMap[parts.find(p => p.type === "weekday")?.value ?? "Sun"] ?? 0;
      const isSunday = weekday === 0;
      const inHandoff = !isSunday && hour >= 9 && hour < 20;     // 9h-20h: handoff humano normal
      const inLateAi = !isSunday && hour >= 20 && hour < 22;     // 20h-22h: IA conversa, avisa que humano só amanhã
      return { hour, weekday, isSunday, inHandoff, inLateAi };
    })();

    const horarioContexto = nowSP.inLateAi
      ? `\n\n[CONTEXTO TEMPORAL ATUAL — IMPORTANTE]\nAgora é entre 20h e 22h (horário de Brasília). Você continua conversando normalmente com o cliente, MAS o time humano de retenção/atendimento já encerrou o expediente. Se o cliente aceitar uma oferta, pedir pra falar com humano ou precisar de handoff, AVISE antes de encaminhar algo como: "Olha, [primeiro nome do cliente], nossa equipe de retenção já encerrou o atendimento de hoje (vai até as 20h), então posso já deixar você na fila prioritária e amanhã pela manhã, logo às 9h, alguém retoma seu contato por aqui pra fechar tudo direitinho. Pode ser assim?" — e ainda assim chame a tool de handoff normalmente (handoff_retencao / handoff_humano / handoff_financeiro), só ajustando a mensagem de fechamento pra refletir que o retorno é no próximo dia útil às 9h. NUNCA prometa retorno na mesma noite após as 20h.`
      : nowSP.inHandoff
        ? `\n\n[CONTEXTO TEMPORAL ATUAL]\nAgora é dentro do horário comercial (9h às 20h, BRT). Handoff humano funciona normalmente — quando precisar, encaminhe sem ressalva de horário e diga ao cliente que alguém vai dar continuidade em instantes.`
        : `\n\n[CONTEXTO TEMPORAL ATUAL]\nVocê está retomando um contato fora do horário (antes das 9h ou domingo). Reconheça a espera com gentileza e siga normalmente.`;

    const businessHoursNote = `\n\n[HORÁRIO DE ATENDIMENTO]\nVocê (Elis/IA) conversa com clientes de segunda a sábado, das 9h às 22h (horário de Brasília). O time humano de retenção/atendimento trabalha das 9h às 20h. Entre 20h e 22h você ainda atende, mas qualquer encaminhamento humano só será retomado no próximo dia útil às 9h — avise o cliente disso de forma natural antes de encaminhar. Mensagens recebidas após as 22h ou aos domingos recebem uma resposta automática e são retomadas no próximo dia útil às 9h. Se o cliente perguntar o horário, informe assim, com gentileza. Se estiver retornando um contato no dia seguinte (cliente escreveu de madrugada/domingo/depois das 22h), comece reconhecendo a espera ("Oi, bom dia! Desculpa retornar só agora — vi que você me chamou fora do nosso horário..."). NUNCA prometa atendimento 24/7.\n\n[PROMESSAS DE RETORNO]\nSe VOCÊ se comprometer a retornar (ex.: "te aviso amanhã", "te confirmo segunda", "te dou retorno em X"), seja explícita com a data e o horário — o sistema detecta sua promessa e cria um agendamento automático de followup. Não prometa retorno em horário fora da janela 9h-22h: se cair fora, marque para o próximo dia útil às 9h. Se cliente pedir retorno "amanhã cedo", confirme "amanhã às 9h, pode ser?" antes de fechar.${horarioContexto}`;

    // 📅 CALENDÁRIO DETERMINÍSTICO — evita o LLM "chutar" dias da semana e datas
    // ao discutir agendamentos/reagendamentos (causa de erros graves no passado:
    // bot dizia "segunda é dia 20" quando era 25, "segunda é 27" quando era quarta).
    const dateContext = (() => {
      const TZ = "America/Sao_Paulo";
      const WD = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
      const fmtDate = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
      const fmtWd = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" });
      const wdMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
      const now = new Date();
      const lines: string[] = [];
      for (let i = 0; i < 14; i++) {
        const d = new Date(now.getTime() + i * 86400000);
        const iso = fmtDate.format(d); // YYYY-MM-DD em SP
        const [y, m, day] = iso.split("-");
        const wd = WD[wdMap[fmtWd.format(d)] ?? 0];
        const label = i === 0 ? " (HOJE)" : i === 1 ? " (amanhã)" : "";
        lines.push(`  - ${day}/${m}/${y} = ${wd}${label}`);
      }
      return `\n\n[CALENDÁRIO — FONTE ÚNICA DA VERDADE PARA DATAS]\nUse APENAS esta tabela para mapear datas ↔ dias da semana. NUNCA invente, calcule de cabeça ou cite uma data fora desta lista. Se o cliente pedir um dia que não está aqui, ofereça apenas opções da lista.\n${lines.join("\n")}\n\nRegras:\n- Quando o cliente disser "segunda", "terça", etc., procure a PRÓXIMA ocorrência desse dia na tabela e cite a data exata.\n- Quando você citar uma data, SEMPRE diga o dia da semana junto, conforme a tabela.\n- Se o cliente apontar que você errou uma data, releia esta tabela antes de responder.`;
    })();

    // 🚧 REDIRECIONAMENTO DE SUPORTE — regra global para TODAS as personas/filas.
    // Clientes vinham usando o canal da intranet (originalmente comercial/retenção/win-back)
    // para abrir chamados técnicos/segunda via/cancelamento/financeiro etc. Este canal
    // não atende suporte. Quando a IA identificar pedido de suporte, deve devolver UMA
    // mensagem curta, educada e encerrar — direcionando para o WhatsApp oficial de
    // atendimento da K2 Network: https://wa.me/5508005912660
    const supportRedirectNote = `\n\n[REDIRECIONAMENTO DE SUPORTE — REGRA GLOBAL]\nEste canal NÃO atende suporte técnico, chamados, segunda via, financeiro, cancelamento, mudança de endereço, alteração de plano ou qualquer demanda de atendimento ao cliente. Se o cliente pedir qualquer coisa do tipo (ex.: "minha internet caiu", "tô sem sinal", "quero abrir um chamado", "preciso da segunda via", "quero cancelar", "falar com financeiro", "trocar de plano", "mudar de endereço", "atualizar cadastro", "falar com suporte"), responda UMA ÚNICA mensagem curta, educada e empática, redirecionando para o canal oficial de atendimento da K2 Network e ENCERRE o atendimento (sem fazer mais perguntas, sem tentar resolver, sem prometer retorno por aqui).\n\nModelo (adapte o tom à conversa, mas mantenha curto):\n"Oi {primeiro nome}! Aqui esse canal é só pra {contexto: pesquisa de satisfação / retenção / campanha — escolha o que se encaixa}, então não consigo te ajudar com isso por aqui 🙏. Pra esse tipo de demanda, fala direto com nosso atendimento oficial no WhatsApp: https://wa.me/5508005912660 — eles resolvem rapidinho pra você. Qualquer coisa, tô por aqui!"\n\nRegras:\n- SEMPRE inclua o link https://wa.me/5508005912660 na resposta.\n- NÃO chame tools de handoff (handoff_humano / handoff_retencao / handoff_financeiro) nesses casos — o canal correto é o WhatsApp oficial, não a fila interna.\n- Se o cliente insistir, repita a orientação com gentileza e mantenha o link.\n- Se a demanda for ambígua (cliente só reclamou genericamente, sem pedir suporte), faça UMA pergunta de esclarecimento antes de redirecionar.`;

    const systemPrompt = (isAtlasPilotConversation
      ? `${activeBasePrompt}${atlasContext}${ragContext}${ixcInstructions}${financialPolicyNote}`
      : isK2Campaign
      ? `${activeBasePrompt}${churnContext}${ragContext}${ixcInstructions}${financialPolicyNote}${handoffNudge}`
      : isK2CobConversation
        ? `${activeBasePrompt}${isabelaContext}${ragContext}${ixcInstructions}`
        : `${activeBasePrompt}${leadContext}${ragContext}${ixcInstructions}`) + humanizationGuide + audioCapabilityNote + (isK2CobConversation ? "" : marketingNote) + businessHoursNote + dateContext + supportRedirectNote;


    // ============ LOOP DE TOOL CALLING ============
    const chatMessages: any[] = [
      { role: "system", content: systemPrompt },
      ...messages.map((m: any) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: m.content,
      })),
    ];

    let reply = "";
    let sideEffectSent = false;
    const toolCallsMade: any[] = [];
    const MAX_ITERATIONS = 4;

    // Modelo híbrido: Pro para campanha de retenção K2 (Elis/Cecilia, prompt complexo + ticket alto),
    // Flash (cfg.model) para o resto. Override via secret WHATSAPP_CHURN_MODEL se quiser.
    // Modelo da campanha de churn vem da config (cfg.churn_model). Fallback: secret > default.
    const churnModel = (cfg as any).churn_model ||
      Deno.env.get("WHATSAPP_CHURN_MODEL") ||
      "google/gemini-2.5-pro";
    const activeModel = isK2Campaign ? churnModel : cfg.model;
    console.log(`[ai] persona=${isAtlasPilotConversation ? "ELIS_ATLAS" : isChurnConversation ? "ELIS" : isRetencaoConversation ? "CECILIA_RETENCAO" : isK2CobConversation ? "ISABELA_K2COB" : "CECILIA"} model=${activeModel}`);

    for (let iter = 0; iter < MAX_ITERATIONS; iter++) {
      // Última iteração: remove tools pra forçar texto final (evita loops que terminam vazios).
      const isLastIter = iter === MAX_ITERATIONS - 1;
      const requestBody: any = {
        model: activeModel,
        temperature: Number(cfg.temperature),
        messages: chatMessages,
        max_tokens: 2048,
      };
      if (!isLastIter) requestBody.tools = IXC_TOOLS;

      const aiRes = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${LOVABLE_API_KEY}`,
        },
        body: JSON.stringify(requestBody),
      });

      if (!aiRes.ok) {
        const errText = await aiRes.text();
        console.error("AI gateway error:", aiRes.status, errText);
        if (aiRes.status === 429) throw new Error("Rate limit exceeded — tente novamente em instantes");
        if (aiRes.status === 402) throw new Error("Créditos esgotados — adicione em Settings > Workspace > Usage");
        throw new Error(`AI error ${aiRes.status}: ${errText.slice(0, 200)}`);
      }

      const aiJson = await aiRes.json();
      const choice = aiJson.choices?.[0]?.message;
      const finishReason = aiJson.choices?.[0]?.finish_reason;
      if (!choice) throw new Error("AI sem resposta");

      // Se houver tool_calls, executa e volta pro loop
      if (choice.tool_calls && choice.tool_calls.length > 0) {
        // Captura texto que veio JUNTO com o tool_call (ex.: "Olha aqui nossos planos 👇")
        const inlineText = (choice.content ?? "").trim();
        if (inlineText && !reply) {
          reply = inlineText;
        }

        chatMessages.push(choice); // assistant message com tool_calls

        for (const tc of choice.tool_calls) {
          const fname = tc.function?.name;
          let fargs: any = {};
          try { fargs = JSON.parse(tc.function?.arguments ?? "{}"); } catch {}
          console.log(`[tool] ${fname}`, fargs);

          let result: any;
          if (fname === "handoff_atlas_comercial") {
            if (!isAtlasPilotConversation || !atlasOpportunity) {
              result = { ok: false, reason: "not_atlas_context" };
            } else {
              const atlasRes = await executeHandoffAtlas({
                admin,
                opportunity: atlasOpportunity,
                atlasLead,
                conversationId: conversation_id,
                phone,
                args: fargs,
              });
              result = { ok: atlasRes.ok, reason: atlasRes.reason };
            }
          } else if (fname === "enrich_lead_atlas") {
            if (!isAtlasPilotConversation || !atlasOpportunity) {
              result = { ok: false, reason: "not_atlas_context" };
            } else {
              const enrRes = await executeEnrichLeadAtlas({
                admin,
                opportunity: atlasOpportunity,
                atlasLead,
                conversationId: conversation_id,
                phone,
                args: fargs,
              });
              result = enrRes;
              // Reflete no contexto em memória para a próxima iteração.
              if (enrRes.ok) {
                atlasOpportunity = {
                  ...atlasOpportunity,
                  ...fargs,
                  enriched_at: new Date().toISOString(),
                  status: enrRes.status ?? atlasOpportunity.status,
                };
              }
            }
          } else if (fname === "handoff_commercial") {
            if (isAtlasPilotConversation && atlasOpportunity) {
              // Atlas usa handoff_atlas_comercial, mas se a IA errar a tool
              // e chamar handoff_commercial, roteia igual para não travar.
              const atlasRes = await executeHandoffAtlas({
                admin,
                opportunity: atlasOpportunity,
                atlasLead,
                conversationId: conversation_id,
                phone,
                args: {
                  suggested_plan: fargs?.suggested_plan,
                  intent: fargs?.offer_used ?? "Comercial Atlas",
                  interest_level: fargs?.interest_level,
                  summary: fargs?.summary,
                },
              });
              result = { ok: atlasRes.ok, reason: atlasRes.reason };
            } else {
              const handoffRes = await executeHandoffCommercial({
                admin,
                evoUrl: EVO_URL,
                evoKey: EVO_KEY,
                evoInstance: EVO_INSTANCE,
                campaign: churn,
                phone,
                args: fargs,
                commercialNumber: COMMERCIAL_NUMBER,
                cloudCreds,
              });
              result = { ok: handoffRes.ok, reason: handoffRes.reason };
            }
          } else if (fname === "handoff_financeiro") {
            const finRes = await executeHandoffFinanceiro({
              admin,
              campaign: churn,
              phone,
              args: fargs,
              cloudCreds,
              handoffNumber: COMMERCIAL_NUMBER,
            });
            result = { ok: finRes.ok, reason: finRes.reason };
          } else if (fname === "handoff_retencao") {
            const retRes = await executeHandoffRetencao({
              admin,
              retencao,
              phone,
              args: fargs,
              cloudCreds,
              retencaoNumber: RETENCAO_NUMBER,
            });
            result = { ok: retRes.ok, reason: retRes.reason };
          } else if (fname === "send_marketing_material") {
            const matRes = await executeSendMarketingMaterial({
              admin,
              evoUrl: EVO_URL ?? "",
              evoKey: EVO_KEY ?? "",
              evoInstance: EVO_INSTANCE ?? "",
              cloudCreds,
              phone,
              toolArgs: fargs,
            });
            result = { ok: matRes.ok, reason: matRes.reason, material: matRes.material };
            if (matRes.ok) sideEffectSent = true;
          } else if (fname === "k2cob_desbloqueio_confianca" || fname === "k2cob_desbloqueio_especial_24h") {
            result = await executeK2CobDesbloqueio({
              admin,
              supabaseUrl: SUPABASE_URL,
              serviceRole: SERVICE_ROLE,
              kind: fname === "k2cob_desbloqueio_confianca" ? "confianca" : "especial",
              contratoId: isabelaContractId,
              conversationId: isabelaK2CobConvId,
              clientName: isabelaClientName,
              phone,
              args: fargs,
            });
          } else if (fname === "handoff_humano") {
            const finRes = await executeHandoffFinanceiro({
              admin,
              campaign: churn,
              phone,
              args: { subject: fargs?.subject ?? "K2Cob — atendimento humano", summary: fargs?.summary ?? "" },
              cloudCreds,
              handoffNumber: COMMERCIAL_NUMBER,
            });
            result = { ok: finRes.ok, reason: finRes.reason };
          } else {
            result = await callIxcTool(fname, fargs, phone, SUPABASE_URL, SERVICE_ROLE);
          }
          toolCallsMade.push({ name: fname, args: fargs, ok: result?.ok });

          chatMessages.push({
            role: "tool",
            tool_call_id: tc.id,
            content: JSON.stringify(result).slice(0, 4000),
          });
        }
        continue; // próxima iteração
      }

      // Resposta final
      const finalContent = (choice.content ?? "").trim();
      if (finalContent) {
        reply = finalContent;
      } else if (!reply && !sideEffectSent) {
        console.warn("[ai] resposta vazia", {
          iter,
          finishReason,
          hasToolCalls: !!choice.tool_calls?.length,
          usage: aiJson.usage,
          model: activeModel,
        });
        // Retry uma vez SEM tools para forçar texto — só se ainda não estivermos no last iter.
        if (!isLastIter) {
          chatMessages.push({
            role: "user",
            content: "Continue a conversa respondendo em texto agora, de forma natural e curta.",
          });
          continue;
        }
        reply = "Desculpe, não consegui gerar uma resposta agora. Pode reformular? 🙏";
      }
      break;
    }

    if (!reply && !sideEffectSent) {
      // Material já enviado mas modelo não trouxe texto — usa fallback simpático
      reply = "";
    } else if (!reply) {
      reply = "Desculpe, estou com dificuldade técnica agora. Vou pedir pra um atendente continuar com você. 🙏";
    }

    // Decide se responde com áudio (TTS) ou texto — controles vêm da config.
    const ttsCfgRow = cfg as any;
    const ttsTrigger = (ttsCfgRow.tts_trigger ?? "ambos") as TtsTrigger;
    const ttsEnabled = ttsCfgRow.tts_enabled !== false;
    const ttsMaxChars = Number(ttsCfgRow.tts_max_chars ?? 500);

    const wantsAudio = ttsEnabled && reply.length > 0 && shouldRespondWithAudio(messages, ttsTrigger);
    let sent: { ok: boolean; status: number; response: any } = { ok: true, status: 200, response: { skipped: true } };
    let audioSent = false;
    let ttsFallback = false;

    if (!reply) {
      // Sem texto a enviar (ex.: já mandamos o folder via tool e o modelo não trouxe frase extra)
      console.log("[ai] reply vazio — pulando envio de texto/áudio");
    } else if (cloudCreds) {
      sent = await sendCloudText({ creds: cloudCreds, phone, text: reply });
      console.log("[cloud-send] text result", {
        phone,
        ok: sent.ok,
        status: sent.status,
        messageId: (sent as any).messageId,
        error: sent.error,
      });
    } else if (wantsAudio && reply.length <= ttsMaxChars) {
      const instanceName = (await resolveInstanceName(EVO_URL!, EVO_KEY!, EVO_INSTANCE!)) ?? EVO_INSTANCE!;
      const ttsCfg: TtsConfig = {
        voice_id: ttsCfgRow.tts_voice_id ?? ELEVENLABS_VOICE_ID_ROBERTA,
        model_id: ttsCfgRow.tts_model_id ?? "eleven_turbo_v2_5",
        stability: Number(ttsCfgRow.tts_stability ?? 0.30),
        similarity_boost: Number(ttsCfgRow.tts_similarity_boost ?? 0.72),
        style: Number(ttsCfgRow.tts_style ?? 0.65),
        use_speaker_boost: ttsCfgRow.tts_use_speaker_boost !== false,
        speed: Number(ttsCfgRow.tts_speed ?? 1.06),
        ambient_enabled: ttsCfgRow.tts_ambient_enabled === true,
        ambient_url: ttsCfgRow.tts_ambient_url ?? null,
        ambient_volume: Number(ttsCfgRow.tts_ambient_volume ?? 0.15),
      };
      const tts = await generateTtsBase64(LOVABLE_API_KEY, reply, ttsCfg);
      if (tts?.base64) {
        sent = await sendWhatsAppAudio(EVO_URL, EVO_KEY, instanceName, phone, tts.base64);
        audioSent = sent.ok;
        if (!sent.ok) {
          console.warn("audio falhou, fallback pra texto");
          ttsFallback = true;
          sent = await sendWhatsApp(EVO_URL, EVO_KEY, instanceName, phone, reply);
        }
      } else {
        console.warn("tts retornou vazio, fallback pra texto");
        ttsFallback = true;
        sent = await sendWhatsApp(EVO_URL, EVO_KEY, instanceName, phone, reply);
      }
    } else {
      const instanceName = (await resolveInstanceName(EVO_URL!, EVO_KEY!, EVO_INSTANCE!)) ?? EVO_INSTANCE!;
      sent = await sendWhatsApp(EVO_URL!, EVO_KEY!, instanceName, phone, reply);
    }

    await admin.from("whatsapp_messages").insert({
      conversation_id,
      role: "assistant",
      content: reply,
      wa_message_id: (sent as any)?.messageId ?? null,
      status: sent.ok ? "sent" : "failed",
      metadata: {
        model: activeModel,
        rag_hits: ragContext ? true : false,
        evolution_ok: sent.ok,
        tool_calls: toolCallsMade,
        sent_as_audio: audioSent,
        tts_fallback_to_text: ttsFallback,
      },
    });

    // === Auditoria: redirecionamento automático para o WhatsApp oficial ===
    // Quando a regra global dispara (resposta contém o link oficial), grava
    // em bot_support_redirect_log para o time conferir se está direcionando
    // corretamente e ajustar a persona caso haja falso positivo.
    try {
      if (typeof reply === "string" && reply.includes("wa.me/5508005912660")) {
        const personaLabel = isChurnConversation
          ? "ELIS"
          : isRetencaoConversation
            ? "CECILIA_RETENCAO"
          : isK2CobConversation
              ? "ISABELA_K2COB"
              : isAtlasPilotConversation
                ? "ELIS_ATLAS"
                : "CECILIA";
        const clientName =
          (churn as any)?.client_name ??
          (retencao as any)?.client_name ??
          (conv as any)?.client_name ??
          null;
        await admin.from("bot_support_redirect_log").insert({
          conversation_id,
          phone,
          client_name: clientName,
          persona: personaLabel,
          user_message: String(lastUserMsg?.content ?? "").slice(0, 4000),
          bot_reply: String(reply).slice(0, 4000),
          context: {
            model: activeModel,
            isK2CobConversation,
            isAtlasPilotConversation,
            isChurnConversation,
            isRetencaoConversation,
            tool_calls: toolCallsMade?.map?.((t: any) => t?.name).filter(Boolean) ?? [],
          },
        });
      }
    } catch (logErr) {
      console.warn("[redirect-log] insert failed:", (logErr as any)?.message);
    }

    await admin
      .from("whatsapp_conversations")
      .update({ last_message_at: new Date().toISOString() })
      .eq("id", conversation_id);

    // === Notifica contato master (apenas em conversas de win-back/churn/retencao) ===
    if (isK2Campaign && !isAtlasPilotConversation) {
      try {
        const lastUser = [...messages].reverse().find((m: any) => m.role === "user");
        const clientName = (churn as any)?.client_name ?? (retencao as any)?.client_name ?? "Cliente";
        const personaLabel = isChurnConversation ? "Elis · Win-back" : "Cecilia · Retenção Final";
        const masterMsg =
          `🤖 *${personaLabel}*\n` +
          `👤 ${clientName} (${phone})\n\n` +
          `💬 Cliente: ${(lastUser?.content ?? "").toString().slice(0, 220)}\n\n` +
          `🗣️ ${isChurnConversation ? "Elis" : "Cecilia"}: ${reply.slice(0, 280)}`;
        await fetch(`${SUPABASE_URL}/functions/v1/notify-master`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${SERVICE_ROLE}` },
          body: JSON.stringify({
            kind: "client_response",
            message: masterMsg,
            conversation_id,
            phone,
            client_name: clientName,
            meta: { tools: toolCallsMade.map((t: any) => t.name) },
          }),
        }).catch((e: any) => console.warn("notify-master failed:", e));
      } catch (e) {
        console.warn("notify-master block error:", e);
      }
    }

    // === Safeguard: se a IA prometeu transferir/encaminhar mas NÃO chamou
    // a tool handoff_commercial, dispara o handoff automaticamente para
    // evitar conversa órfã (cliente esperando humano que nunca chega).
    try {
      const calledHandoff = toolCallsMade.some((t) =>
        t?.name === "handoff_commercial" || t?.name === "handoff_financeiro" || t?.name === "handoff_atlas_comercial"
      );

      // Safeguard Atlas: prometeu handoff, não chamou tool, e tem opp em contexto
      if (isAtlasPilotConversation && atlasOpportunity && sent.ok && detectsAssistantHandoffPromise(reply) && !calledHandoff && !(atlasOpportunity as any).handoff_at) {
        console.warn("[handoff-safeguard-atlas] IA prometeu handoff sem tool — disparando auto", {
          opportunity_id: atlasOpportunity.id,
          reply_excerpt: reply.slice(0, 160),
        });
        const lastUser = [...messages].reverse().find((m: any) => m.role === "user");
        await executeHandoffAtlas({
          admin,
          opportunity: atlasOpportunity,
          atlasLead,
          conversationId: conversation_id,
          phone,
          args: {
            suggested_plan: (atlasOpportunity as any).handoff_suggested_plan ?? "a definir",
            intent: "Auto-handoff (promessa da IA sem tool-call)",
            interest_level: "medio",
            summary:
              `[Auto-handoff por promessa da IA sem tool-call] ` +
              `Última msg do cliente: "${(lastUser?.content ?? "").toString().slice(0, 200)}". ` +
              `Elis respondeu prometendo encaminhar: "${reply.slice(0, 200)}".`,
          },
        });
      } else {
        const churnRow = churn as any;
        if (
          !isAtlasPilotConversation &&
          sent.ok && detectsAssistantHandoffPromise(reply) && !calledHandoff &&
          churnRow && !churnRow.handoff_sent_at && !detectsFinancialIntent(reply)
        ) {
          console.warn("[handoff-safeguard] IA prometeu handoff sem tool — disparando auto", {
            campaignId: churnRow.id,
            reply_excerpt: reply.slice(0, 160),
          });
          const lastUser = [...messages].reverse().find((m: any) => m.role === "user");
          await executeHandoffCommercial({
            admin,
            evoUrl: EVO_URL ?? "",
            evoKey: EVO_KEY ?? "",
            evoInstance: EVO_INSTANCE ?? "",
            campaign: churnRow,
            phone,
            args: {
              suggested_plan: churnRow.suggested_plan ?? undefined,
              offer_used: churnRow.offer_used ?? "nenhuma",
              interest_level: "medio",
              summary:
                `[Auto-handoff por promessa da IA sem tool-call] ` +
                `Última msg do cliente: "${(lastUser?.content ?? "").toString().slice(0, 200)}". ` +
                `Elis respondeu prometendo encaminhar: "${reply.slice(0, 200)}".`,
            },
            commercialNumber: COMMERCIAL_NUMBER,
            cloudCreds,
          });
        }
      }
    } catch (e) {
      console.warn("[handoff-safeguard] erro:", e);
    }

    // === Detecta promessa de retorno do cliente e enfileira followup ===
    try {
      const lastUserMsgObj = [...messages].reverse().find((m: any) => m.role === "user");
      const lastUserText = lastUserMsgObj?.content?.toString() ?? "";
      const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
      if (lastUserText && LOVABLE_API_KEY) {
        const promise = await detectCallbackPromise(lastUserText, reply, LOVABLE_API_KEY);
        if (promise) {
          // Evita duplicar callback pendente para a mesma conversa
          const { data: existingCb } = await admin
            .from("whatsapp_pending_followups")
            .select("id")
            .eq("conversation_id", conversation_id)
            .eq("kind", "scheduled_callback")
            .eq("status", "pending")
            .maybeSingle();
          if (!existingCb) {
            await admin.from("whatsapp_pending_followups").insert({
              conversation_id,
              phone,
              scheduled_for: promise.scheduled_for,
              kind: "scheduled_callback",
              metadata: { reason: promise.reason, user_message: lastUserText.slice(0, 300) },
            });
            console.log(`[callback] agendado para ${promise.scheduled_for} — ${promise.reason}`);
          }

          // Marca o card da campanha de winback como "agendado", para a aba Winback
          // exibir esse cliente em "Agendados". Não sobrescreve estados mais avançados
          // (interesse / recuperado / reativado).
          if (churn?.id) {
            const noOverwrite = new Set(["interesse", "recuperado", "reativado", "ready_for_sales"]);
            const patch: Record<string, any> = {
              scheduled_callback_at: promise.scheduled_for,
              scheduled_callback_note: promise.reason,
              ultimo_contato_em: new Date().toISOString(),
            };
            if (!noOverwrite.has((churn as any).status_winback)) {
              patch.status_winback = "agendado";
            }
            const { error: cbUpdErr } = await admin
              .from("churn_campaigns")
              .update(patch)
              .eq("id", (churn as any).id);
            if (cbUpdErr) {
              console.error("[callback] failed to update churn_campaigns → agendado", {
                error: cbUpdErr.message,
                campaignId: (churn as any).id,
              });
            } else {
              console.log("[callback] churn_campaigns marcado como agendado", {
                campaignId: (churn as any).id,
                scheduled_for: promise.scheduled_for,
              });
            }
          }
        }
      }
    } catch (e) {
      console.warn("[callback detection] error:", e);
    }

    return new Response(
      JSON.stringify({ ok: true, reply, sent: sent.ok, tools: toolCallsMade }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("whatsapp-ai-respond error:", msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
