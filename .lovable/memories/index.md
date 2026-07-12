# Project Memory

## Core
Empresa = **K2 Network** (nunca "K2", "K2Net" ou variações). Usar em todo texto/bot/template.
Alertas internos (equipe/grupos) via Evolution API por padrão; Meta Cloud só temporariamente enquanto Evolution estiver instável.
Bot WhatsApp (whatsapp-ai-respond): SEMPRE injetar calendário determinístico (data↔dia da semana, próximos 14 dias, TZ America/Sao_Paulo) no systemPrompt.
Views nap_ocupacao e nap_coords DEVEM ficar com security_invoker=false.
K2Cob envia WhatsApp via Meta Cloud API. Persona K2Cob = Isabela; persona CRM = Elis; persona Renov_IA = Cecília.
K2Cob PILOT (cota 20): NUNCA marcar conversa como aguardando_pagamento no auto-dispatch (só no whatsapp-webhook via clique PIX).
Jobs contra IXC: full-scan só na madrugada (01h-05h SP), diurno só incremental, cadência mínima 15min em horário comercial.
Grandes datas de vencimento K2: 5, 10, 15, 23, 30. `lembrete_d1` só na véspera dessas datas; `sorte_ultima_chamada` só no próprio dia.
Renov_IA: após 1ª+2ª chamada sem renovação, cooldown de **60 dias** antes de reentrar no fluxo inicial. Ver mem://features/renovacao-ia-cooldown-60d.

## Memories
- [NAP views security](mem://security/nap-views)
- [CRM blacklist](mem://features/crm-blacklist)
- [K2Cob WhatsApp](mem://features/k2cob-whatsapp)
- [Cecília Renov_IA](mem://features/renovacao-ia-cecilia)
- [Link central renovação](mem://features/renovacao-ia-link-central)
- [IXC load guardrails](mem://ops/ixc-load-guardrails)
- [Renov_IA bases](mem://features/renovacao-ia-bases)
- [Dispatch calendar rules](mem://features/dispatch-calendar-rules) — D-1 só véspera de 5/10/15/23/30; Sorte Última Chamada só no dia
- [Renov_IA cooldown 60d](mem://features/renovacao-ia-cooldown-60d) — Cliente pós-2ª chamada só reentra no fluxo após 60 dias
- [Renov_IA plano-alvo map](mem://features/renovacao-plano-alvo-map) — IDs oficiais por plano_atual + filial (100/40/90ARGO/200/300/400); nulo = bloqueio, sem fallback
- [K2Cob baseline inadimplência](mem://features/k2cob-inadimplencia-baseline) — Safra mensal congelada: filtros IXC (A status=A + B pago pós-fechamento), build no dia 1º, refresh diário, invariante retidos+restante=projetado
