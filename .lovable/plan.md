## Objetivo

Configurar o perfil (role) **Cobrança** para que veja apenas o essencial da intranet, e adicionar controle granular de **abas** por role (não só de itens de sidebar).

## Contexto encontrado

- A role `cobranca` já existe (usada por Thamires, Tamires, Vitoria). Vamos ajustá-la — não precisa criar nova role.
- Sidebar atual da `cobranca`: `[home, k2talks]` — falta `k2cob`.
- Rosangela é `admin`, então "espelhar" significa apenas garantir que a role Cobrança tenha acesso funcional às páginas que ela usa.
- Hoje o sistema controla apenas visibilidade de **itens de sidebar** por role (`role_permissions.sidebar_items`). Não existe controle de **abas** dentro das páginas.

## Mudanças

### 1. Sidebar da role Cobrança
Atualizar `role_permissions` da role `cobranca` para:
- `sidebar_items = [home, k2cob, k2talks]`
- `dashboard_cards = []` (Principal fica só com a aba "Atual", sem KPIs financeiros/comerciais que ela não deve ver)

### 2. Controle de abas por role (nova feature)
Adicionar coluna `hidden_tabs jsonb` em `role_permissions` no formato:
```json
{ "dashboard": ["historico"], "k2cob": ["analytics"], "k2talks": ["dashboard","filas","personas","admin"] }
```
Para a role `cobranca`, gravar exatamente esse valor — assim ela vê:
- **Principal**: apenas aba "Atual" (esconde "Histórico")
- **Cobrança**: apenas "Supervisão" (esconde "Analytics")
- **K2Talks**: apenas "Atendimento" (esconde Dashboard, Filas, Personas, Admin)

### 3. Frontend
- Expor `hiddenTabs` no `AuthContext` (mesmo padrão de `sidebarItems`).
- Criar helper `useHiddenTabs(pageKey)` → retorna `Set<string>`.
- Em `Dashboard.tsx`, `K2Cob.tsx`, `K2Talks.tsx`: filtrar `<TabsTrigger>` e ajustar `defaultValue`/`value` para cair numa aba visível. Admin nunca tem abas escondidas (bypass).
- Atualizar `RolePermissionsModal.tsx` para permitir configurar as abas escondidas por role (checkboxes agrupados por página).

## Detalhes técnicos

- Migration: `ALTER TABLE role_permissions ADD COLUMN hidden_tabs jsonb NOT NULL DEFAULT '{}'::jsonb;`
- Update: gravar o mapa acima em `role='cobranca'`.
- `AuthContext`: ao carregar profile, buscar `hidden_tabs` da `role_permissions` da role do usuário e expor em `user.hiddenTabs`.
- Cada página faz `const hidden = user?.hiddenTabs?.[pageKey] ?? []` e filtra as tabs.
- Bypass para `role === 'admin'` (nunca esconde nada).

## Fora do escopo

- Controle de abas por usuário individual (fica por role, que é o padrão do projeto). Se quiser override por usuário depois, dá para adicionar em `profiles.extra_sidebar_items` de forma análoga.
