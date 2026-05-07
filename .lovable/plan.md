# Migração Evolution API → WhatsApp Cloud API (Meta)

## Mapeamento dos templates

| Template Meta | Variáveis | Usado em |
|---|---|---|
| `elis_posso_te_apresentar` (pt_BR) | `{{1}}=nome` | **whatsapp-outreach** (1º contato com lead frio / sem teste de velocidade detalhado) |
| `_vi_que_seu_teste_indicou` (pt_BR) | `{{1}}=nome`, `{{2}}=plano`, `{{3}}=provedor` | **whatsapp-outreach** (quando o lead tem dados de speed test) e **churn-seed-test** |
| `aqui__a_elis_da_k2_network` (pt_BR) | `{{1}}=nome`, `{{2}}=data`, `{{3}}=plano` | **winback-reactivate** + **churn-campaign-drain** |

Regra no `whatsapp-outreach`: se o lead tem `provider`+`download` → usa `_vi_que_seu_teste_indicou`. Senão → `elis_posso_te_apresentar`.

## Notificação interna (notify-master)

Vamos criar um template novo `notificacao_handoff_master` na Meta (1 var: `{{1}}=resumo`). Enquanto não for aprovado, o `notify-master` fica desativado (retorna skipped). Te passo o texto exato pra colar na Meta no final.

## O que muda no código

### 1. Novo helper compartilhado
`supabase/functions/_shared/whatsapp-cloud.ts` com:
- `sendTemplate({ phone, template, language, variables[] })` → POST `https://graph.facebook.com/v21.0/{PHONE_NUMBER_ID}/messages`
- `sendText({ phone, text })` → mensagem de texto livre (só funciona dentro da janela de 24h após resposta do cliente)
- Sanitização de telefone (E.164 sem `+`, garante DDI 55)
- Lê `WHATSAPP_ACCESS_TOKEN` e `WHATSAPP_PHONE_NUMBER_ID` (já existem nos secrets ✅)

### 2. Edge functions atualizadas
- **`whatsapp-outreach`**: troca `sendEvolutionText` por `sendTemplate` com seleção dinâmica de template baseada nos dados do lead
- **`winback-reactivate`**: usa `aqui__a_elis_da_k2_network` com `{nome, data_cancelamento, plano_antigo}`
- **`churn-campaign-drain`**: idem winback
- **`churn-seed-test`**: usa `_vi_que_seu_teste_indicou` (mock data)
- **`resend-last-handoff`**: usa `sendText` (mensagem livre — só serve em conversas já abertas)
- **`notify-master`**: desativado por enquanto (retorna `skipped: template_pending`)
- **`whatsapp-webhook`**: já recebe webhook da Cloud API hoje? Vou verificar e ajustar parsing se necessário

### 3. Limpeza
- Remover dependência de `EVOLUTION_API_URL` / `EVOLUTION_API_KEY` / `EVOLUTION_INSTANCE` das funções acima
- `evolution-healthcheck` e o componente `EvolutionHealthcheck.tsx`: trocar por um healthcheck que pinga `GET /v21.0/{PHONE_NUMBER_ID}` da Cloud API (valida token + número)
- Manter `whatsapp_outreach.evolution_response` (só renomeio o uso pra `provider_response` no novo código, sem migration de coluna pra não quebrar histórico)

### 4. Tabela `whatsapp_settings`
Adicionar (via migration) colunas opcionais:
- `outreach_template_default text` (default `'elis_posso_te_apresentar'`)
- `outreach_template_speedtest text` (default `'_vi_que_seu_teste_indicou'`)
- `winback_template text` (default `'aqui__a_elis_da_k2_network'`)
- `template_language text` (default `'pt_BR'`)

Permite trocar templates futuramente sem mexer em código.

## Detalhes técnicos

Payload Cloud API (exemplo winback):
```json
POST /v21.0/{PHONE_NUMBER_ID}/messages
Authorization: Bearer {WHATSAPP_ACCESS_TOKEN}
{
  "messaging_product": "whatsapp",
  "to": "5511981969605",
  "type": "template",
  "template": {
    "name": "aqui__a_elis_da_k2_network",
    "language": { "code": "pt_BR" },
    "components": [{
      "type": "body",
      "parameters": [
        { "type": "text", "text": "Edson" },
        { "type": "text", "text": "15/01/2026" },
        { "type": "text", "text": "400 MEGAS" }
      ]
    }]
  }
}
```

## Ordem de execução
1. Criar migration (colunas em `whatsapp_settings`)
2. Criar helper `whatsapp-cloud.ts`
3. Refatorar as 6 edge functions
4. Atualizar `evolution-healthcheck` → `whatsapp-cloud-healthcheck` (mantenho o nome do arquivo pra não quebrar UI; só troco a lógica interna) e o componente React
5. Te passar o texto do template `notificacao_handoff_master` pra você criar na Meta

Posso seguir?