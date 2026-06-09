## Módulo Renovação de Contratos

Espelhar localmente os ~23.920 contratos ativos do IXC, classificá-los por proximidade de renovação (12m de fidelidade) e operar campanhas de WhatsApp para reduzir cancelamentos.

### Fase 1 — Banco local (espelho)

Tabela `contratos_renovacao` com upsert por `ixc_contrato_id`:

- Identificação: `ixc_contrato_id`, `ixc_cliente_id`, `id_filial`
- Cliente: `cliente_nome`, `cliente_telefone`, `cliente_cidade`, `cliente_bairro`, `cliente_endereco`, `cliente_cpf_cnpj` (vem do JOIN com `clientes_ixc` que já temos)
- Contrato: `plano_nome` (campo `contrato`), `valor_mensal`, `data_assinatura`, `data_ativacao`, `data_expiracao`, `data_renovacao_ixc`, `fidelidade_meses`, `renovacao_automatica`, `status_contrato`, `status_internet`
- **Derivados** (gerados na sync, indexados): `data_renovacao_efetiva` = `data_renovacao_ixc` se válida, senão `data_ativacao + fidelidade`; `dias_para_vencer`; `bucket_vencimento` (vencido / vence_30d / vence_60d / vence_90d / acima_90d / sem_vencimento)
- Operação: `ultimo_contato_at`, `status_negociacao` (pendente, em_negociacao, renovado, recusou_renovar, perdido), `responsavel_user_id`, `observacoes`
- Auditoria: `ixc_ultima_atualizacao`, `synced_at`, `created_at`, `updated_at`

Índices: `data_renovacao_efetiva`, `bucket_vencimento`, `status_negociacao`, `cliente_telefone`, `ixc_ultima_atualizacao`.

RLS: leitura para admin/cobranca/comercial; escrita (status_negociacao, observacoes) para admin/cobranca/comercial.

### Fase 2 — Sync via Edge Function

**`renovacao-sync-contratos`** com dois modos:

```text
mode=full     → paginação completa cliente_contrato (rp=500),
                upsert em chunks de 500. Roda 1x/dia (cron 04:00).
mode=delta    → qtype=cliente_contrato.ultima_atualizacao,
                oper=>, query=<último synced_at>. Roda a cada 15min.
mode=manual   → botão "Sincronizar agora" na UI (somente admin).
```

Cron via `pg_cron` + `pg_net` (mesmo padrão usado em outras funções K2Cob).

### Fase 3 — UI no CRM (`/crm` → nova aba "Renovações")

```text
┌─────────────────────────────────────────────────────────────┐
│ KPIs:  Vencidos │ Vence 30d │ Vence 60d │ Vence 90d │ Total │
├─────────────────────────────────────────────────────────────┤
│ Filtros: cidade ▼  plano ▼  bucket ▼  status ▼  busca 🔍   │
├─────────────────────────────────────────────────────────────┤
│ Tabela paginada (50/pág)                                    │
│ Cliente │ Plano │ Ativação │ Vence em │ Dias │ Status │ ⋮  │
│                                                              │
│ Linha clicável → Drawer lateral com detalhes + histórico    │
│ Ações: 📱 Enviar WhatsApp │ ✏️ Marcar status │ 📝 Nota     │
└─────────────────────────────────────────────────────────────┘
```

Componentes:
- `AdminRenovacaoContratos.tsx` (container, aba CRM)
- `RenovacaoKpis.tsx` (4 cards com contagens por bucket)
- `RenovacaoTable.tsx` (TanStack table virtualizada + paginação server-side)
- `RenovacaoFilters.tsx`
- `RenovacaoDetailDrawer.tsx` (detalhe + ações)
- `RenovacaoWhatsAppDialog.tsx` (envio individual via Meta Cloud, persona Elis — alinhada ao CRM)

### Fase 4 — Envio WhatsApp

Edge function `renovacao-send-whatsapp` (segue o padrão de `k2cob-send-message`):
- Filtra `crm_blacklist` (regra obrigatória do projeto)
- Envia template "renovacao_proximidade" (template novo — registrar no Meta antes de ativar em produção; por ora envio livre via janela 24h)
- Loga em `client_outreach_log`
- Persona: Elis (CRM)
- Atualiza `ultimo_contato_at` e `status_negociacao = em_negociacao`

### O que NÃO entra nesta v1

- Campanhas em massa automáticas (cron de disparo) — fica para v2 após validar conteúdo
- Escrita de volta no IXC (renovação efetivada será detectada pela sync quando `data_renovacao` mudar)
- Dashboard de funil/conversão — v2

### Ordem de entrega

1. Migration (tabela + índices + RLS + GRANTs)
2. Edge function `renovacao-sync-contratos` (modos full/delta/manual) + cron
3. Hook `useRenovacaoContratos` + serviço
4. UI: KPIs + Tabela + Filtros + Drawer
5. Edge function `renovacao-send-whatsapp` + dialog de envio
6. Primeira sync `full` rodada manualmente para validar volume e timing
