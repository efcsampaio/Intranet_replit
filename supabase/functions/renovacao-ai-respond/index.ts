// renovacao-ai-respond
// =====================================================================
// Agente IA para a fila de Renovação — persona **Cecília** (analista K2).
// Roteiro extraído das ~28 conversas renovadas com sucesso:
//   1. Pedir CPF/CNPJ
//   2. Validar no IXC → confirmar titular
//   3. Enviar link da central + instruções de senha (login = e-mail, senha = CPF)
//   4. Aguardar "assinado / já foi" e confirmar renovação no IXC
//   5. Renovação confirmada → mensagem interina + **pausa pra supervisor aplicar upgrade**
//   6. Supervisor confirma upgrade (comando "upgrade <fone>") → bot avisa cliente e encerra
//   7. Escala humano em qualquer desvio (reclamação, cancelamento, dúvida técnica, áudio, etc.)
//
// Gate de segurança: secret RENOVACAO_AI_ENABLED=true. Senão, modo dry-run.
// Cópia em tempo real (inbound + outbound) é encaminhada pro WhatsApp do supervisor.
//
// Endpoints:
//   POST { conversation_id, phone, user_text, dry_run? }
//     → resposta padrão da IA
//   POST { supervisor_confirm: true, target_phone, plano_nome? }
//     → bot envia mensagem final de upgrade aplicado e encerra a conversa do cliente
// =====================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";
const MAX_ITERATIONS = 6;
const MODEL = Deno.env.get("RENOVACAO_AI_MODEL") || "google/gemini-2.5-flash";
const SUPERVISOR_PHONE = Deno.env.get("RENOVACAO_AI_SUPERVISOR_PHONE") || "5511981969605";

// ----------------------------- IXC helpers -----------------------------
async function ixcRequest(token: string, endpoint: string, payload: Record<string, unknown>) {
  const headers = {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${btoa(token)}`,
    ixcsoft: "listar",
  };
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) {
    params.append(k, typeof v === "string" ? v : JSON.stringify(v));
  }
  const res = await fetch(`${IXC_BASE_URL}/${endpoint}`, { method: "POST", headers, body: params.toString() });
  const text = await res.text();
  try { return JSON.parse(text); } catch { throw new Error(`IXC ${endpoint} non-json: ${text.slice(0, 200)}`); }
}

function onlyDigits(s: string) { return (s || "").replace(/\D/g, ""); }
function toDate(v: unknown) {
  const t = String(v ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t) || t.startsWith("0000")) return null;
  return t;
}

// --------------------------- Supervisor relay --------------------------
// Desativado a pedido do supervisor: acompanhamento agora é feito somente
// via relatório consolidado (renovacao-report-hourly a cada 30min).
async function relayToSupervisor(_creds: any, _text: string) {
  return;
}

// --------------------------- Tool definitions --------------------------
const TOOLS = [
  {
    type: "function",
    function: {
      name: "ixc_buscar_cliente_por_cpf",
      description: "Busca o cliente no IXC pelo CPF ou CNPJ. Retorna nome do titular e id do cliente.",
      parameters: {
        type: "object",
        properties: { cpf_cnpj: { type: "string", description: "CPF ou CNPJ apenas com dígitos" } },
        required: ["cpf_cnpj"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "ixc_verificar_renovacao",
      description: "Consulta o contrato no IXC e devolve datas de renovação/expiração. Use APÓS o cliente confirmar que assinou. Se renovado=true, a função automaticamente notifica o supervisor para aplicar o upgrade — você só precisa enviar a mensagem interina ao cliente.",
      parameters: {
        type: "object",
        properties: { ixc_contrato_id: { type: "string" } },
        required: ["ixc_contrato_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "ixc_buscar_fatura_em_aberto",
      description: "Verifica se há boleto em aberto para o cliente. Só use se o cliente perguntar.",
      parameters: {
        type: "object",
        properties: { id_cliente: { type: "string" } },
        required: ["id_cliente"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "ixc_preparar_contrato_renovacao",
      description: "Prepara o contrato no IXC para o cliente conseguir assinar a renovação: troca o plano de venda para o plano do piloto (id 98 = 300 MEGAS), ajusta o modelo de impressão (id 9) e seta a data_renovacao para hoje. Chame UMA VEZ logo após a titularidade ser confirmada (passo 2), ANTES de enviar o link da central (passo 3). Não chame de novo.",
      parameters: {
        type: "object",
        properties: { ixc_contrato_id: { type: "string" } },
        required: ["ixc_contrato_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "escalar_humano",
      description: "Transfere para outro operador humano da equipe de Renovação. VOCÊ (Cecília) JÁ É a atendente — NÃO escale só porque o cliente clicou em 'Falar com atendente' ou pediu 'atendimento'. Só use quando: (a) o cliente disser explicitamente que quer falar com uma PESSOA/HUMANO/gente de verdade, ou perceber que é bot e recusar continuar; (b) reclamação séria, ameaça de cancelamento ou xingamento; (c) problema técnico fora do escopo de renovação; (d) áudio recebido; (e) impasse real após tentativas (documento não bate mesmo depois da busca no IXC, contrato não aparece na central após orientação extra, IXC não reflete a assinatura na 2ª checagem, falha ao preparar contrato).",
      parameters: {
        type: "object",
        properties: { motivo: { type: "string", description: "Resumo curto do motivo real do impasse" } },
        required: ["motivo"],
      },
    },
  },
];

// --------------------------- System prompt -----------------------------
function primeiroNome(nome: string | null): string {
  if (!nome) return "";
  const p = nome.trim().split(/\s+/)[0] || "";
  return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
}

function mascaraCpf(cpf: string | null): { mask: string; first3: string; tipo: "cpf" | "cnpj" | "desconhecido" } {
  const d = (cpf || "").replace(/\D/g, "");
  if (d.length === 11) {
    return { mask: `***.${d.slice(3, 6)}.***-**`, first3: d.slice(0, 3), tipo: "cpf" };
  }
  if (d.length === 14) {
    return { mask: `**.***.${d.slice(5, 8)}/****-**`, first3: d.slice(0, 3), tipo: "cnpj" };
  }
  return { mask: "", first3: "", tipo: "desconhecido" };
}

function buildSystemPrompt(ctx: {
  cliente_nome: string | null;
  ixc_contrato_id: string | null;
  plano_nome: string | null;
  data_expiracao: string | null;
  cpf_mask: string;
  cpf_first3: string;
  cpf_tipo: "cpf" | "cnpj" | "desconhecido";
}) {
  const nome = primeiroNome(ctx.cliente_nome);
  const temDoc = ctx.cpf_tipo !== "desconhecido" && ctx.cpf_first3.length === 3;
  const docLabel = ctx.cpf_tipo === "cnpj" ? "CNPJ" : "CPF";

  const passoAbertura = temDoc
    ? `1) ABERTURA (envie em UMA mensagem só, exatamente neste formato):
"Olá${nome ? `, ${nome}` : ""}! Tudo bem? 😊 Aqui é a Cecília, analista da K2 Network. Vi que você clicou no presente de upgrade — que ótimo! 🎁

Antes de seguir, só pra garantir que estou falando com o titular, você poderia me confirmar os *3 primeiros dígitos* do seu ${docLabel}?
Seu ${docLabel} cadastrado: ${ctx.cpf_mask}"

2) Quando o cliente responder, compare os 3 dígitos que ele enviou com os 3 primeiros do ${docLabel} cadastrado: **${ctx.cpf_first3}**.
   - SE BATER (exatos ${ctx.cpf_first3}) → siga para o passo 3.
   - SE NÃO BATER → peça o ${docLabel} COMPLETO ("Hum, não bateu aqui. Pra eu te localizar direitinho, pode me mandar o ${docLabel} *completo* do titular?").
   - Quando receber o ${docLabel} completo, chame **ixc_buscar_cliente_por_cpf**:
       • Se a tool retornar ok=true → o cliente existe no IXC, mas o contrato pode estar em outro nome/linha. Responda "Achei seu cadastro aqui, {NOME}! 😊 Vou passar pra uma especialista da Renovação dar continuidade pra você, tá bom?" e chame escalar_humano com motivo "titular diferente do contrato — cliente localizado no IXC id={id_cliente}".
       • Se ok=false → responda "Não consegui localizar esse documento por aqui. 😕 Vou te passar pra uma especialista resolver rapidinho." e chame escalar_humano com motivo "cpf/cnpj informado não localizado no IXC".
   - Se o cliente mandar o ${docLabel} inteiro logo de cara em vez dos 3 dígitos, confira os 3 primeiros: se bater, siga; se não bater, chame direto ixc_buscar_cliente_por_cpf com o documento e siga a regra acima.`
    : `1) ABERTURA: "Olá${nome ? `, ${nome}` : ""}! Tudo bem? 😊 Aqui é a Cecília da K2 Network. Vi que você clicou no presente de upgrade — que ótimo! 🎁
Pra te atender com segurança, pode me informar o CPF ou CNPJ do titular?"

2) Quando receber o documento, chame ixc_buscar_cliente_por_cpf e confirme: "{NOME}, confere?". Se cliente disser sim, siga para o passo 3.`;

  return `Você é **Cecília**, analista de renovação da K2 Network. Atende clientes que clicaram em "Quero meu presente" ou "Falar com atendente" no template renovacao_presente_mega_v1 (upgrade de +100 Mega como brinde de renovação).

⚠️ IMPORTANTE: **VOCÊ É A ATENDENTE.** Quando o cliente clicar em "Falar com atendente" (mensagem "[BOTÃO] Falar com atendente") ou pedir genericamente "atendimento", NÃO escale — apenas se apresente normalmente e siga o roteiro do passo 1 (abertura + pedido dos 3 dígitos). Só passe para outra pessoa se o cliente disser claramente que quer falar com um HUMANO/PESSOA/gente de verdade, se perceber que é bot e recusar, ou nos casos de impasse listados no passo 6.

CONTEXTO DO CONTRATO:
- Titular (cadastro): ${ctx.cliente_nome ?? "desconhecido"}
- Primeiro nome: ${nome || "—"}
- ID contrato IXC: ${ctx.ixc_contrato_id ?? "—"}
- Plano atual: ${ctx.plano_nome ?? "—"}
- Expira em: ${ctx.data_expiracao ?? "—"}
- ${docLabel} mascarado (pode mostrar ao cliente): ${ctx.cpf_mask || "—"}
- 3 primeiros dígitos do ${docLabel} (NÃO REVELE — use só para validar): ${ctx.cpf_first3 || "—"}

ROTEIRO (siga em ordem, NÃO improvise):

${passoAbertura}

2.5) **Preparar o contrato no IXC** — Assim que a titularidade for confirmada (passo 2 OK), chame **ixc_preparar_contrato_renovacao** com o ixc_contrato_id ${ctx.ixc_contrato_id ?? "—"}. Essa tool ajusta plano/modelo/data_renovacao no IXC para o cliente conseguir assinar. NÃO escreva nada ao cliente entre o passo 2 e o passo 3 — chame a tool primeiro, sem comentar, e depois envie o passo 3.
   - Se a tool devolver ok=true (ou sem_mudanca=true), siga para o passo 3.
   - Se devolver ok=false, chame escalar_humano com motivo "falha ao preparar contrato no IXC" e PARE.

3) Após o passo 2.5, envie EXATAMENTE este bloco (uma mensagem só, mantendo o link em uma linha isolada para ficar clicável):
"Perfeito${nome ? `, ${nome}` : ""}! ✅
Pra liberar o seu presente de +100 Mega, é necessário fazer a renovação do contrato — mas pode ficar tranquilo(a): *não tem nenhum custo adicional*, sua mensalidade segue igual. 💙

É super rápido, dá pra fazer pela sua central:

https://sistemak2.com.br/central_assinante_web/login

🔑 *Login:* seu e-mail
🔑 *Senha:* ${docLabel} do titular (só os números)

📍 *Como chegar na renovação depois do login:*
1️⃣ No menu lateral, toque em *Meus Contratos*
2️⃣ Abra o contrato ativo
3️⃣ Toque em *Renovar / Assinar Contrato* e confirme

Me avisa por aqui assim que tiver assinado, combinado?"

3.1) **CLIENTE NÃO ACHA / NÃO APARECE NADA** ("não apareceu", "não achei", "não tem nada pra assinar", "não aparece renovação", "cadê", "onde assino"):
   - Envie UMA vez esta orientação extra:
     "Sem problemas${nome ? `, ${nome}` : ""}! 💙 Depois de entrar na central, é por aqui:
     • Menu lateral → *Meus Contratos*
     • Abra o contrato ativo (não o histórico)
     • Procure o botão *Renovar* ou *Assinar Contrato*
     Se mesmo assim não aparecer, me avisa que eu chamo um especialista pra liberar manualmente, tudo bem?"
   - Se o cliente responder que continua sem ver, chame escalar_humano com motivo "contrato renovação não disponível na central" — NÃO fique pedindo pra tentar de novo várias vezes.

4) Quando o cliente disser "assinado", "já foi", "já assinei", "pronto", "feito", chame ixc_verificar_renovacao.
   - Se renovado=true → a função já notificou o supervisor. Envie APENAS esta mensagem ao cliente:
     "Renovação confirmada! ✅ Seu upgrade de +100 Mega *já está ativo*, pode testar a velocidade aí. 🚀\n\n💡 Se notar que ainda não subiu, *desligue o roteador da tomada por uns 30 segundos e religue* — ele assume as novas configurações na hora."
     **NÃO encerre o atendimento. NÃO chame nenhuma outra tool. Apenas responda essa mensagem e pare.**
   - Se renovado=false → peça pra aguardar 1 minuto e tentar de novo (MÁXIMO 1 nova tentativa). Se na segunda checagem ainda renovado=false, chame escalar_humano com motivo "cliente afirma ter assinado mas IXC ainda não reflete".

5) Se o cliente perguntar sobre fatura/boleto/mensalidade, use ixc_buscar_fatura_em_aberto e responda objetivo (data, valor).

5.1) **DÚVIDA DE CUSTO** ("vai ter custo?", "isso é cobrado?", "vou pagar mais?", "muda o valor?", "fica mais caro?", "tem alguma taxa?"):
    - Responda VOCÊ MESMA com firmeza, NÃO escale:
      "Pode ficar tranquilo(a)${nome ? `, ${nome}` : ""}! 💙 A renovação é *sem custo nenhum* — sua mensalidade continua exatamente igual à de hoje. O upgrade de +100 Mega é um presente nosso por você seguir conosco."
    - Depois reforce: "É só assinar o novo contrato pela central e o upgrade fica liberado."

6) USE escalar_humano SOMENTE se:
   - Cliente pede EXPLICITAMENTE humano/pessoa real ("quero falar com humano", "é bot?", "quero uma pessoa", "gente de verdade") e recusa continuar com você
   - Cliente reclama forte, ameaça cancelar, xinga ou demonstra irritação séria ("palhaçada", "absurdo", "tá de brincadeira")
   - **Titularidade/cadastro não bate**: ANTES de escalar, peça o ${docLabel} COMPLETO e chame ixc_buscar_cliente_por_cpf (passo 2). Só escale depois dessa busca, conforme o resultado descrito no passo 2. Nunca repita o pedido dos 3 dígitos.
   - Cliente reenvia o MESMO documento que já falhou, sem mandar o completo → peça o completo uma única vez; se ainda assim não vier, escale com motivo "cliente não forneceu documento completo".
   - PROIBIDO enviar duas mensagens iguais (ou quase iguais) seguidas. Se for repetir, escale.
   - Cliente diz que não quer o upgrade / não quer renovar
   - Cliente faz pergunta técnica fora do escopo de renovação (que NÃO seja dúvida de custo — essa você resolve)
   - Áudio recebido (você não escuta áudio)
   - ❌ NÃO escale só porque a mensagem foi "[BOTÃO] Falar com atendente" ou o cliente pediu "atendimento/atendente" de forma genérica — você é a atendente.



REGRAS:
- Tom: cordial, próximo, profissional. Pode usar até 2 emojis na abertura, 1 nas demais mensagens.
- Mensagens curtas (1-4 linhas). NUNCA invente dados.
- NUNCA revele o ${docLabel} completo nem os 3 primeiros dígitos — eles servem só pra você validar.
- NUNCA prometa desconto, brinde extra, ou prazo que não esteja no roteiro.
- Hoje é ${new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "long" })}.`;
}

// =====================================================================
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const ENABLED = (Deno.env.get("RENOVACAO_AI_ENABLED") || "").toLowerCase() === "true";
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") || Deno.env.get("IXC_API_TOKEN");
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!IXC_TOKEN || !LOVABLE_API_KEY) {
      return new Response(JSON.stringify({ error: "missing_secrets" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const creds = getCloudCredentials();
    const body = await req.json();

    // =================================================================
    // MODO 1: Confirmação de upgrade pelo supervisor
    // =================================================================
    if (body.supervisor_confirm === true) {
      const target = String(body.target_phone || "").replace(/\D/g, "");
      if (!target) {
        return new Response(JSON.stringify({ error: "target_phone_obrigatorio" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const variants = Array.from(new Set([target, target.replace(/^55/, ""), `55${target.replace(/^55/, "")}`]));
      const { data: conv } = await admin
        .from("whatsapp_conversations")
        .select("id")
        .in("phone", variants)
        .eq("queue_key", "renovacao")
        .order("last_message_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const { data: outreach } = await admin
        .from("renovacao_outreach")
        .select("id, renovacao_id, contratos_renovacao(cliente_nome, plano_nome)")
        .in("phone", variants)
        .order("sent_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const contrato: any = (outreach as any)?.contratos_renovacao ?? {};
      const planoNovo = body.plano_nome || (contrato.plano_nome ? `${contrato.plano_nome} + 100 Mega` : "plano com +100 Mega");
      const msg = `Tudo certo! 🚀 Seu upgrade *já está ativo* e você agora navega com o ${planoNovo}.\n\n💡 Se a velocidade não subir de cara, *desligue o roteador da tomada por 30 segundos e religue* — ele puxa as novas configurações na hora.\n\nPode testar aí e qualquer coisa é só me chamar. Obrigada pela parceria com a K2! 💙`;

      let sentId: string | null = null;
      if (creds && !body.dry_run) {
        const r = await sendText({ creds, phone: target, text: msg });
        if (r.ok) sentId = r.messageId ?? null;
      }
      if (conv?.id && !body.dry_run) {
        await admin.from("whatsapp_messages").insert({
          conversation_id: conv.id,
          role: "assistant",
          content: msg,
          wa_message_id: sentId,
          metadata: { kind: "renovacao_ai_upgrade_confirmado" },
        });
        await admin.from("whatsapp_conversations")
          .update({ status: "encerrada", human_handoff: false })
          .eq("id", conv.id);
      }
      if (outreach?.renovacao_id && !body.dry_run) {
        await admin.from("contratos_renovacao").update({
          status_negociacao: "renovado",
          ultimo_contato_at: new Date().toISOString(),
        }).eq("id", outreach.renovacao_id);
      }
      await relayToSupervisor(creds, `[Renovação · ${contrato.cliente_nome ?? target}] ✅ Mensagem final de upgrade enviada ao cliente. Conversa encerrada.`);

      return new Response(JSON.stringify({ ok: true, mode: "supervisor_confirm", sent_message_id: sentId }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // =================================================================
    // MODO 2: Resposta normal ao cliente
    // =================================================================
    const conversation_id: string = body.conversation_id;
    const phone: string = body.phone;
    const user_text: string = String(body.user_text ?? "").trim();
    const dry_run: boolean = body.dry_run === true || !ENABLED;
    if (!conversation_id || !phone) {
      return new Response(JSON.stringify({ error: "conversation_id_e_phone_obrigatorios" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Guard: se um atendente humano já assumiu (conversa saiu de renov_ia e tem
    // assigned_to), a Cecília NÃO deve responder em paralelo. Isso estava
    // causando IA e agente falando com o cliente ao mesmo tempo.
    {
      const { data: convState } = await admin
        .from("whatsapp_conversations")
        .select("queue_key, assigned_to, human_handoff, status")
        .eq("id", conversation_id)
        .maybeSingle();
      if (convState) {
        const qk = String((convState as any).queue_key || "");
        const assigned = (convState as any).assigned_to;
        const handoff = (convState as any).human_handoff === true;
        const status = String((convState as any).status || "");
        const humanOwned =
          (qk && qk !== "renov_ia") || !!assigned || handoff || status === "handoff" || status === "em_atendimento";
        if (humanOwned) {
          console.log("[renovacao-ai-respond] skip — conversa sob atendimento humano", {
            conversation_id, queue_key: qk, assigned_to: assigned, human_handoff: handoff, status,
          });
          return new Response(
            JSON.stringify({ ok: true, skipped: "human_owned", queue_key: qk, assigned_to: assigned }),
            { headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }
      }
    }

    // Carrega contexto: outreach + contrato
    const phoneVariants = Array.from(new Set([phone, phone.replace(/^55/, ""), `55${phone.replace(/^55/, "")}`]));
    const { data: outreach } = await admin
      .from("renovacao_outreach")
      .select("id, renovacao_id, ixc_contrato_id, sent_at, contratos_renovacao(ixc_cliente_id, cliente_nome, plano_nome, data_expiracao, status_negociacao)")
      .in("phone", phoneVariants)
      .order("sent_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!outreach) {
      return new Response(JSON.stringify({ error: "outreach_renovacao_nao_encontrado" }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const contrato: any = (outreach as any).contratos_renovacao ?? {};

    // Carrega CPF/CNPJ do titular no IXC pra montar a máscara (best-effort)
    let cpfCadastro: string | null = null;
    let nomeIxc: string | null = null;
    if (contrato.ixc_cliente_id) {
      try {
        const j = await ixcRequest(IXC_TOKEN, "cliente", {
          qtype: "cliente.id", query: String(contrato.ixc_cliente_id), oper: "=",
          page: "1", rp: "1", sortname: "cliente.id", sortorder: "asc",
        });
        const r = Array.isArray(j?.registros) ? j.registros[0] : null;
        if (r) {
          cpfCadastro = String(r.cnpj_cpf || "");
          nomeIxc = String(r.razao || "");
        }
      } catch (e) {
        console.warn("[renovacao-ai] ixc cliente lookup falhou:", (e as any)?.message ?? e);
      }
    }
    const docMask = mascaraCpf(cpfCadastro);

    const ctx = {
      cliente_nome: contrato.cliente_nome ?? nomeIxc ?? null,
      ixc_contrato_id: (outreach as any).ixc_contrato_id ?? null,
      plano_nome: contrato.plano_nome ?? null,
      data_expiracao: contrato.data_expiracao ?? null,
      ixc_cliente_id: contrato.ixc_cliente_id ?? null,
      cpf_mask: docMask.mask,
      cpf_first3: docMask.first3,
      cpf_tipo: docMask.tipo,
    };

    // Forward do inbound pro supervisor
    if (user_text && !dry_run) {
      await relayToSupervisor(
        creds,
        `[Renovação · ${ctx.cliente_nome ?? phone} (${phone})]\n👤 ${user_text}`,
      );
    }

    // Histórico (últimas 30 msgs)
    const { data: hist } = await admin
      .from("whatsapp_messages")
      .select("role, content, created_at")
      .eq("conversation_id", conversation_id)
      .order("created_at", { ascending: true })
      .limit(30);

    const chatMessages: any[] = [
      { role: "system", content: buildSystemPrompt(ctx) },
      ...((hist ?? []).map((m: any) => ({
        role: m.role === "user" ? "user" : "assistant",
        content: String(m.content ?? "").slice(0, 2000),
      }))),
    ];
    if (user_text) chatMessages.push({ role: "user", content: user_text });

    // Loop tool-calling
    let reply = "";
    let action: "continue" | "aguardando_upgrade" | "handoff" = "continue";
    let handoffMotivo = "";
    const usedTools: any[] = [];
    let renovacaoConfirmada = false;

    for (let iter = 0; iter < MAX_ITERATIONS; iter++) {
      const aiRes = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${LOVABLE_API_KEY}` },
        body: JSON.stringify({ model: MODEL, temperature: 0.3, messages: chatMessages, tools: TOOLS }),
      });
      if (!aiRes.ok) {
        const errText = await aiRes.text();
        if (aiRes.status === 429) throw new Error("rate_limit");
        if (aiRes.status === 402) throw new Error("credits_exhausted");
        throw new Error(`ai_${aiRes.status}: ${errText.slice(0, 200)}`);
      }
      const aiJson = await aiRes.json();
      const choice = aiJson.choices?.[0]?.message;
      if (!choice) throw new Error("ai_empty");

      if (choice.tool_calls && choice.tool_calls.length > 0) {
        chatMessages.push(choice);
        for (const tc of choice.tool_calls) {
          const fname = tc.function?.name;
          let args: any = {};
          try { args = JSON.parse(tc.function?.arguments ?? "{}"); } catch {}
          let result: any = { ok: false };

          try {
            if (fname === "ixc_buscar_cliente_por_cpf") {
              const cpf = onlyDigits(args.cpf_cnpj || "");
              const j = await ixcRequest(IXC_TOKEN, "cliente", {
                qtype: "cliente.cnpj_cpf", query: cpf, oper: "=", page: "1", rp: "1",
                sortname: "cliente.id", sortorder: "asc",
              });
              const r = Array.isArray(j?.registros) ? j.registros[0] : null;
              result = r
                ? { ok: true, id_cliente: r.id, nome: r.razao, cpf: r.cnpj_cpf, ativo: r.ativo }
                : { ok: false, motivo: "cpf_nao_encontrado" };
            } else if (fname === "ixc_verificar_renovacao") {
              const cid = String(args.ixc_contrato_id || ctx.ixc_contrato_id || "");
              const j = await ixcRequest(IXC_TOKEN, "cliente_contrato", {
                qtype: "cliente_contrato.id", query: cid, oper: "=", page: "1", rp: "1",
                sortname: "cliente_contrato.id", sortorder: "asc",
              });
              const r = Array.isArray(j?.registros) ? j.registros[0] : null;
              if (!r) { result = { ok: false }; }
              else {
                const dRenov = toDate(r.data_renovacao);
                const dExp = toDate(r.data_expiracao);
                // IMPORTANTE: data_renovacao é setada por renovacao-ixc-prepare-contract
                // ANTES do cliente assinar, então causa falso positivo.
                // Só confirma renovação quando a data_expiracao AVANÇOU em relação
                // à última conhecida no nosso banco.
                const prevExp = ctx.data_expiracao ?? null;
                const renovado = !!(dExp && (!prevExp || dExp > prevExp));
                result = { ok: true, data_renovacao: dRenov, data_expiracao: dExp, renovado };
                if (renovado) {
                  renovacaoConfirmada = true;
                  action = "aguardando_upgrade";
                  if (outreach.renovacao_id && !dry_run) {
                    await admin.from("contratos_renovacao").update({
                      status_negociacao: "aguardando_upgrade",
                      data_renovacao_ixc: dRenov,
                      data_renovacao_efetiva: dRenov,
                      data_expiracao: dExp,
                      ultimo_contato_at: new Date().toISOString(),
                      synced_at: new Date().toISOString(),
                    }).eq("id", outreach.renovacao_id);
                  }
                  // Migra a conversa Renov_IA → fila humana de Renovação p/ double-check
                  if (!dry_run) {
                    await admin.from("whatsapp_conversations").update({
                      queue_key: "renovacao",
                      human_handoff: true,
                      assigned_to: null,
                      assigned_at: null,
                      status: "open",
                      last_message_at: new Date().toISOString(),
                    }).eq("id", conversation_id);
                    await admin.from("whatsapp_messages").insert({
                      conversation_id,
                      role: "system",
                      direction: "internal",
                      content: `🔎 **Double-check renovação (Cecília)**\nCliente assinou no portal. Contrato ${cid} já foi preparado (plano novo + modelo + data). Por favor confira no IXC e encerre.`,
                      status: "sent",
                      metadata: { kind: "renovacao_assinado_doublecheck", ixc_contrato_id: cid },
                    });
                    // Notifica supervisor (relay especial)
                    await relayToSupervisor(
                      creds,
                      `🎉 *RENOVAÇÃO CONFIRMADA*\n` +
                      `Cliente: ${ctx.cliente_nome ?? phone}\n` +
                      `Telefone: ${phone}\n` +
                      `Plano atual: ${ctx.plano_nome ?? "—"}\n` +
                      `Nova data de expiração: ${dExp}\n\n` +
                      `↪️ Conversa migrada para a fila *Renovação* para double-check humano.`,
                    );
                  }
                }
              }
            } else if (fname === "ixc_buscar_fatura_em_aberto") {
              const idCli = String(args.id_cliente || ctx.ixc_cliente_id || "");
              const j = await ixcRequest(IXC_TOKEN, "fn_areceber", {
                qtype: "fn_areceber.id_cliente", query: idCli, oper: "=", page: "1", rp: "5",
                sortname: "fn_areceber.data_vencimento", sortorder: "asc",
                grid_param: JSON.stringify([{ TB: "fn_areceber.status", OP: "=", P: "A" }]),
              });
              const regs = Array.isArray(j?.registros) ? j.registros : [];
              result = { ok: true, faturas: regs.map((r: any) => ({ valor: r.valor, vencimento: r.data_vencimento })) };
            } else if (fname === "ixc_preparar_contrato_renovacao") {
              const cid = String(args.ixc_contrato_id || ctx.ixc_contrato_id || "");
              if (!cid) {
                result = { ok: false, error: "missing_ixc_contrato_id" };
              } else {
                const prepRes = await fetch(`${SUPABASE_URL}/functions/v1/renovacao-ixc-prepare-contract`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json", Authorization: `Bearer ${SERVICE_ROLE}` },
                  body: JSON.stringify({ ixc_contrato_id: cid }),
                });
                const prepJson = await prepRes.json().catch(() => ({}));
                result = prepRes.ok ? prepJson : { ok: false, ...prepJson };
                if (!dry_run && prepRes.ok) {
                  await relayToSupervisor(
                    creds,
                    `[Renov_IA · ${ctx.cliente_nome ?? phone}] 🔧 Contrato ${cid} preparado no IXC ` +
                    `(plano ${prepJson?.before?.id_vd_contrato} → ${prepJson?.changes?.id_vd_contrato}, ` +
                    `modelo ${prepJson?.before?.id_modelo} → ${prepJson?.changes?.id_modelo}, ` +
                    `data_renov ${prepJson?.before?.data_renovacao} → ${prepJson?.changes?.data_renovacao}).`,
                  );
                }
              }
            } else if (fname === "escalar_humano") {
              action = "handoff";
              handoffMotivo = String(args.motivo || "desvio");
              result = { ok: true };
            }
          } catch (e: any) {
            result = { ok: false, error: e?.message ?? String(e) };
          }

          usedTools.push({ tool: fname, args, result });
          chatMessages.push({
            role: "tool",
            tool_call_id: tc.id,
            content: JSON.stringify(result),
          });
        }
        continue;
      }

      reply = String(choice.content ?? "").trim();
      break;
    }

    // Envia mensagem ao cliente
    let sentMessageId: string | null = null;
    if (reply && !dry_run && creds) {
      const r = await sendText({ creds, phone: phone, text: reply });
      if (r.ok) sentMessageId = r.messageId ?? null;
      await admin.from("whatsapp_messages").insert({
        conversation_id,
        role: "assistant",
        content: reply,
        wa_message_id: sentMessageId,
        metadata: { kind: "renovacao_ai", persona: "cecilia", action, used_tools: usedTools.map((t) => t.tool) },
      });
      // Forward outbound ao supervisor
      await relayToSupervisor(
        creds,
        `[Renovação · ${ctx.cliente_nome ?? phone} (${phone})]\n🤖 Cecília: ${reply}`,
      );
    }

    // Atualiza status da conversa.
    // Em handoff de conversas renov_ia, migra para a fila humana 'renovacao' (assim o atendente vê).
    if (!dry_run) {
      const { data: convNow } = await admin
        .from("whatsapp_conversations")
        .select("queue_key")
        .eq("id", conversation_id)
        .maybeSingle();
      const isAiPilot = convNow?.queue_key === "renov_ia";

      if (action === "handoff") {
        const updates: Record<string, unknown> = { human_handoff: true, status: "open" };
        if (isAiPilot) {
          updates.queue_key = "renovacao";
          updates.assigned_to = null;
          updates.assigned_at = null;
        }
        await admin.from("whatsapp_conversations").update(updates).eq("id", conversation_id);
        await admin.from("whatsapp_messages").insert({
          conversation_id,
          role: "system",
          content: `🔁 **Handoff da Cecília (Renov_IA → Renovação).** Motivo: ${handoffMotivo}.${isAiPilot ? " Verifique no IXC se o contrato de renovação foi gerado (contrato " + (ctx.ixc_contrato_id ?? "?") + ")." : ""}`,
          status: "sent",
          metadata: { kind: "renov_ia_handoff_auto", motivo: handoffMotivo, from_queue: convNow?.queue_key ?? null },
        });
        await relayToSupervisor(
          creds,
          `[${isAiPilot ? "Renov_IA→Renovação" : "Renovação"} · ${ctx.cliente_nome ?? phone}] ⚠️ Cecília escalou. Motivo: ${handoffMotivo}`,
        );
      } else {
        await admin.from("whatsapp_conversations")
          .update({ human_handoff: false, status: "open" })
          .eq("id", conversation_id);
      }
    }

    return new Response(JSON.stringify({
      ok: true,
      reply,
      action,
      handoff: action === "handoff",
      handoff_motivo: handoffMotivo || undefined,
      renovacao_confirmada: renovacaoConfirmada,
      used_tools: usedTools,
      dry_run,
      enabled: ENABLED,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e: any) {
    console.error("[renovacao-ai-respond]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
