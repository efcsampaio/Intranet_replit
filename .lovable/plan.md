# Aba "Resumo Executivo do Dia" no Dispatch Ops

Replicar no painel Dispatch Ops o mesmo relatório que gerei no chat, mas com números vivos (recalculados a cada refresh), não estático.

## O que muda na UI

Envolver o conteúdo atual do `DispatchOps.tsx` em `Tabs` (shadcn) com duas abas:

- **Painel** — o que já existe hoje (timeline, cards por grupo, spam overlap)
- **Resumo Executivo** — nova view, layout idêntico ao relatório do chat

## Layout da nova aba

Cabeçalho com data ("Quarta-feira, DD/MM · fuso America/Sao_Paulo") e botão Atualizar.

Seções, na ordem:

1. **Bulk-pilot Cecília (09h–20h SP)**
   - Tabela por plano: `plano_nome`, virgens disparáveis, observação (mailing virgem 🆕 / apenas reciclagem)
   - Total virgens vs. teto do dia (12 execuções × 40)
   - Nota interpretativa quando virgens ≥ teto (todos os disparos serão virgens da fila prioritária)

2. **Segunda chamada (09h–17h SP · seg–sex)**
   - Elegíveis hoje, teto do dia, garantia de "sem 2ª chamada duplicada"

3. **Jobs de reengajamento** — lista fixa dos crons ativos com horários

4. **Enrich noturno** — próximas madrugadas cobertas

5. **Projeção do dia** — total previsto de disparos Cecília

## Dados: nova edge function `dispatch-ops-executive-summary`

Frontend não tem acesso ao schema `cron` nem consegue rodar as agregações de forma barata. Uma edge function isola tudo:

Retorna JSON:
```
{
  generated_at, date_label,
  bulk_pilot: {
    window_label: "09h–20h SP",
    ceiling: 480,
    planos: [
      { plano_nome, virgens_disparaveis, reciclagem_em_negociacao, is_virgem_ativo }
    ],
    total_virgens
  },
  segunda_chamada: {
    window_label, ceiling, elegiveis_hoje
  },
  reengajamento_jobs: [ { jobname, schedule_label } ],
  enrich_noturno: [ { jobname, schedule_label, plano_alvo } ],
  projecao: { bulk, segunda, total }
}
```

Queries internas:
- `contratos_renovacao` agrupado por `plano_nome` na cláusula do bulk-pilot atual (400/400 PLUS/200/200 PLUS) → contagem de virgens disparáveis (mesmo filtro do `renovacao-bulk-pilot`: `status_negociacao='pendente'`, `status_contrato='A'`, `status_internet='A'`, `data_expiracao <= current_date`, `cliente_telefone not null`)
- Segunda chamada: janela 24h–168h, sem 2ª chamada anterior, status não-fechado
- `cron.job` filtrando por prefixo `renovacao-` para reengajamento e enrich

## Frontend

- `src/hooks/useExecutiveSummary.ts` — invoca a edge function, `staleTime: 60s`, `refetchInterval: 60s`
- `src/components/dispatch-ops/ExecutiveSummary.tsx` — renderiza o payload no layout acima
- `src/pages/DispatchOps.tsx` — envolve conteúdo atual em `<Tabs defaultValue="painel">`, adiciona `<TabsTrigger value="resumo">Resumo Executivo</TabsTrigger>`

## Detalhes técnicos

- Edge function usa service role (schema `cron` exige privilégio elevado)
- Header consistente com outras funções admin (JWT admin/supervisor)
- Nenhuma migration necessária
- Tokens semânticos (`text-white/80`, `border-white/10`, `bg-white/5`) — sem cores hardcoded
- Preservar layout mobile-first já usado no Dispatch Ops
