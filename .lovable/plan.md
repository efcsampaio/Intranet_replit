# Segunda tentativa de engajamento (após silêncio do cliente interessado)

## Comportamento

1. Cliente reage ao winback e pede proposta → Elis manda pergunta de perfil de uso (fluxo já existente).
2. **Se cliente fica em silêncio por ≥ 2h** após a pergunta de perfil → enviar **Mensagem 2** (texto livre, dentro da janela de 24h do WhatsApp — sem template novo).
3. Se cliente **interagir** na Mensagem 2 → Elis continua até a escolha do plano → `handoff_commercial` (já existente).
4. Se cliente **não interagir** até o primeiro horário comercial do próximo dia útil → handoff para **humano** (telefone) com briefing.

## Texto da Mensagem 2 (livre)

> Sr(a) {nome}, imagino que o dia esteja corrido por aí 🙏
>
> Pra facilitar, já te adianto nossos 3 planos mais procurados aqui em {cidade}:
>
> 1️⃣ *300 Mega* — Wi-Fi 6, ideal pra casa com 2–3 pessoas
> 2️⃣ *600 Mega* — Wi-Fi 6, perfeito pra home office + streaming
> 3️⃣ *1 Giga* — máxima performance, várias TVs/jogos ao mesmo tempo
>
> Todos com instalação rápida e suporte local da K2. Me diz só o número que faz mais sentido pro seu uso (1, 2 ou 3) e eu já passo o valor com a condição especial de retorno que reservei pra você ✨

## Texto curto para handoff humano (registro interno)

> Cliente demonstrou interesse e pediu proposta, recebeu 2ª chamada com planos mas não respondeu até o próximo dia útil. Acionar por telefone.

## Implementação técnica

### Banco (`churn_campaigns`)
Adicionar colunas:
- `proposta_pedida_em timestamptz` — preenchido quando Elis dispara a pergunta de perfil de uso.
- `segunda_chamada_em timestamptz` — preenchido quando Mensagem 2 é enviada.
- `handoff_humano_em timestamptz` — preenchido no handoff telefônico.

Novo `status_winback`: `aguardando_segunda_chamada`, `segunda_chamada_enviada`, `handoff_humano`.

### Edge function nova: `winback-second-engagement` (cron a cada 15 min, em horário comercial)
- **Job A — disparar Mensagem 2**: busca campanhas com `proposta_pedida_em ≤ now() - 2h`, sem resposta posterior, e `segunda_chamada_em IS NULL`. Envia texto livre via `whatsapp-cloud` (free-form, dentro de 24h), grava em `whatsapp_messages`, atualiza `segunda_chamada_em` + `status_winback='segunda_chamada_enviada'`.
- **Job B — handoff humano no próximo dia útil**: busca campanhas com `segunda_chamada_em` preenchido, sem resposta, e cuja hora atual seja a primeira hora do próximo dia útil após o disparo (usa `isWithinBusinessHours` + cálculo de "primeiro slot comercial após X"). Dispara notificação para `COMMERCIAL_HANDOFF_NUMBER` com briefing telefônico e atualiza `status_winback='handoff_humano'`.

### Wiring no `whatsapp-ai-respond`
- Quando Elis enviar a pergunta de perfil de uso, marcar `proposta_pedida_em = now()` e `status_winback = 'aguardando_segunda_chamada'`.
- Quando qualquer mensagem nova do cliente chegar (no `whatsapp-webhook`), limpar `proposta_pedida_em` e `segunda_chamada_em` (já existe `responded_at` — usar como sinal para os jobs A/B pularem).

### Cron
`pg_cron` rodando `winback-second-engagement` a cada 15 minutos (com proteção `isWithinBusinessHours`).

## Observação
A Mensagem 2 é texto livre porque os 2h ficam dentro da janela de 24h do WhatsApp, sem necessidade de template novo aprovado pela Meta. Só o handoff humano (telefônico) acontece fora da Elis — o cliente não recebe nova mensagem, só o time é acionado.

Posso seguir com a migration e a edge function?
