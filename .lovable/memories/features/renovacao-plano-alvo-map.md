---
name: Mapa oficial de planos-alvo Renov_IA
description: Regras plano_atual + filial → plano_novo_id (IXC) para renovação/upgrade, incl. overrides de nomes que mentem
type: feature
---
Fonte de verdade: `supabase/functions/_shared/renovacao-plano-map.ts` (`resolvePlanoAlvo`).

Regras oficiais (K2 Network, atualizado 10/07/2026):

| Plano atual                        | Alvo         | Filial 9/11 | Demais filiais |
|------------------------------------|--------------|-------------|----------------|
| 100 MEGAS / 100 MEGAS PLUS         | 200 MEGAS    | id **150**  | id **143**     |
| 40 MEGAS (real 100Mb, nome mente)  | 200 MEGAS    | id **150**  | id **143**     |
| 90 MEGAS ARGO (real 100Mb, mente)  | 200 MEGAS    | id **150**  | id **143**     |
| 200 MEGAS / 200 MEGAS PLUS         | 300 MEGAS    | id **98**   | id **98**      |
| 300 MEGAS                          | 400 MEGAS    | id **151**  | id **144**     |
| 400 MEGAS / 400 MEGAS PLUS         | 500 MEGAS    | id **155**  | id **122**     |

Regras invioláveis:
- `resolvePlanoAlvo` retornando `null` → o caller DEVE bloquear (nunca fallback para env `RENOVACAO_PLANO_NOVO_ID=98`, que rebaixaria 400→300).
- Para 40 MEGAS e 90 MEGAS ARGO o template renderiza "de 100Mb para 200Mb" (não o número do nome do plano) — a função já força `velocidade_atual_mb="100"`.
- Filial 9 e 11 têm IDs próprios em TODAS as faixas; não deduzir por padrão único.

**Why:** o mapa evita o bug histórico onde todo contrato caía no default id 98.
**How to apply:** ao adicionar nova faixa, editar apenas `renovacao-plano-map.ts` (regra + comentário no topo) e atualizar esta tabela.
