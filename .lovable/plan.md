## Objetivo

Substituir totalmente a Evolution API pela WhatsApp Cloud API (Meta) como camada de envio/recebimento de mensagens do WhatsApp, mantendo todo o restante do sistema (IA, conversas, handoff, campanhas, gamificação) funcionando igual.

---

## O que muda do ponto de vista do negócio

- **Iniciar conversa** (outreach, winback, churn, notify-master) só será possível com **template aprovado** pela Meta. Você confirmou que tem.
- **Resposta dentro de 24h** de uma mensagem recebida do cliente: pode mandar texto livre normal.
- **Mensagens de áudio recebidas**: Cloud API entrega só a `media_id`; precisamos baixar o binário via endpoint da Meta antes de transcrever.
- **Webhook**: precisará ser configurado manualmente no painel do Meta App apontando pra nossa edge function, com um Verify Token.

---

## Etapas

### 1. Helper compartilhado novo: `_shared/whatsapp.ts`
Substitui `_shared/evolution.ts`. Funções:
- `sendWhatsAppText({ phone, text })` — envio de texto livre (janela 24h)
- `sendWhatsAppTemplate({ phone, templateName, languageCode, components })` — envio de template aprovado
- `downloadWhatsAppMedia(mediaId)` → retorna `{ base64, mimetype }` (faz GET no `/{media-id}` pra obter URL e depois baixa o binário)
- Todos lendo `WHATSAPP_ACCESS_TOKEN` e `WHATSAPP_PHONE_NUMBER_ID` dos secrets

### 2. Webhook `whatsapp-webhook`
- Trocar parser do envelope Evolution v2 → envelope Meta (`entry[].changes[].value.messages[]`)
- Adicionar handler **GET** pra verificação do webhook (`hub.mode`, `hub.verify_token`, `hub.challenge`) usando novo secret `WHATSAPP_VERIFY_TOKEN`
- Áudio: ler `messages[].audio.id` → chamar `downloadWhatsAppMedia` → transcrever com Lovable AI (já temos)
- Manter toda a lógica de conversation/handoff/dispatch intacta

### 3. Funções de envio (substituir `sendEvolutionText`)
Trocar a chamada em:
- `whatsapp-ai-respond` — resposta dentro da janela de 24h → `sendWhatsAppText`
- `whatsapp-outreach` — primeiro contato → `sendWhatsAppTemplate`
- `winback-reactivate` — reativação → `sendWhatsAppTemplate`
- `notify-master` — notificação → `sendWhatsAppTemplate`
- `resend-last-handoff` — reenvio (provavelmente dentro de 24h) → `sendWhatsAppText`
- `churn-campaign-drain` + `churn-seed-test` — campanha → `sendWhatsAppTemplate`

Cada função que dispara template vai precisar dos parâmetros do template (nome + idioma + variáveis). Vou usar nomes de placeholder e te pedir os nomes reais dos templates aprovados em seguida.

### 4. Healthcheck
- Renomear conceitualmente `evolution-healthcheck` → `whatsapp-healthcheck` (mantenho a função antiga como alias por compatibilidade do front e crio uma nova)
- Verifica: token válido (GET `/{phone-number-id}`), retorna nome do número, status, qualidade

### 5. Componentes admin (frontend)
- `EvolutionHealthcheck.tsx` → adaptar pra mostrar dados do Cloud API (display name, quality rating, verified status)
- `AdminWhatsApp.tsx` e `AdminBotIA.tsx` → trocar labels "Evolution" por "WhatsApp Cloud API", remover campos de instância/URL (não existem mais), adicionar campo informativo do Phone Number ID

### 6. Secret novo necessário
- `WHATSAPP_VERIFY_TOKEN` — string aleatória que você inventa (ex: `k2-webhook-2026-secret`). Vou pedir via formulário seguro.

### 7. Limpeza
- Manter os secrets `EVOLUTION_*` por enquanto (não deletar, caso precise rollback)
- Marcar `_shared/evolution.ts` como deprecated mas não deletar nesta passada

---

## Configuração manual que você fará no Meta após o deploy

1. Acessar Meta App → WhatsApp → Configuração → Webhooks
2. **URL de callback**: `https://qzzhdsrerqvbgrenptyo.supabase.co/functions/v1/whatsapp-webhook`
3. **Verify Token**: o mesmo valor que cadastrarmos em `WHATSAPP_VERIFY_TOKEN`
4. **Campos a inscrever**: `messages` (e opcionalmente `message_template_status_update`)
5. Clicar em "Verificar e salvar"

---

## Antes de eu começar a codar, preciso de você:

**Lista de templates aprovados** (nome exato como cadastrado na Meta + idioma `pt_BR`/`en_US` + quantas variáveis cada um tem):

| Função do sistema | Nome do template | Idioma | Variáveis ({{1}}, {{2}}...) |
|---|---|---|---|
| `whatsapp-outreach` (1º contato comercial) | ? | ? | ? |
| `winback-reactivate` (reativar lead frio) | ? | ? | ? |
| `notify-master` (notificar admin) | ? | ? | ? |
| `churn-campaign` (campanha de churn) | ? | ? | ? |
| `resend-last-handoff` (handoff comercial) | ? | ? | ? |

Se algum template ainda não existe, podemos usar **`hello_world`** (template padrão da Meta, sempre aprovado, sem variáveis) como placeholder temporário pra eu não travar.

Me passa essa lista (ou diz "usa hello_world em tudo por enquanto") e eu sigo com a implementação completa.
