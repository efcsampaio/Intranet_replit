# Atlas Hub — Consolidação do Sidebar (jul/2026)

## Contexto para GPT / Claude / demais agentes

O sidebar do Intranet K2 tinha 3 entradas separadas para o Projeto Atlas
(Copilot, Radar, Maestro). A partir desta versão existe um único botão
`Atlas` no sidebar que abre uma página-hub com abas para todos os módulos.

## O que mudou

1. **Sidebar** (`src/components/DashboardSidebar.tsx`)
   - Removidas as 3 entradas: `Copilot`, `Radar`, `Maestro`.
   - Adicionada 1 entrada única: **Atlas** (ícone `Bot`, rota `/atlas`).
   - Visibilidade restrita ao usuário `edson@k2network.com.br`
     (constante `ATLAS_ALLOWED_EMAIL`). Nenhum outro perfil — nem admin —
     enxerga o botão. Para liberar para outra pessoa, alterar essa
     constante ou trocar por um array.

2. **Nova página `AtlasHub`** (`src/pages/AtlasHub.tsx`, rota `/atlas`)
   - Renderiza `DashboardHeader` + `DashboardSidebar` (sidebar continua
     visível em todas as abas, como pedido).
   - Barra de abas horizontal fixa logo abaixo do header:
     `Copilot` · `Radar` · `Maestro` · `Piloto`.
   - Aba ativa persistida em `?tab=copilot|radar|maestro|piloto`.
   - Gate duplo: se o usuário logado não for o Edson, redireciona para
     `/dashboard` (segurança em UI — RLS continua responsável pelos dados).

3. **AtlasPiloto embutido** (`src/pages/AtlasPiloto.tsx`)
   - Assinatura passou a aceitar prop `embedded?: boolean`.
   - Quando `embedded=true`, a página não renderiza mais
     `DashboardHeader` / `DashboardSidebar` (evita duplicar o chrome
     dentro do Hub). A rota antiga `/atlas/piloto` continua funcionando
     e mantém o chrome próprio.

4. **Rotas** (`src/App.tsx`)
   - `/atlas` agora aponta para `AtlasHub` (antes era `Navigate` para
     `/atlas/copilot`).
   - `/atlas/copilot`, `/atlas/radar-comercial`, `/atlas/maestro`,
     `/atlas/piloto` continuam existindo como deep links (permanecem
     válidos em bookmarks e links externos, ex.: notificações).

## Como estender

- **Adicionar nova aba Atlas:** editar o array `TABS` em
  `src/pages/AtlasHub.tsx`, adicionar `{ id, label, icon }` e a
  renderização condicional no `Suspense`.
- **Liberar Atlas para outro usuário:** trocar `ATLAS_ALLOWED_EMAIL`
  em `src/components/DashboardSidebar.tsx` e `src/pages/AtlasHub.tsx`
  por uma lista/verificação por role.

## Regras que continuam valendo

- Sem `Supabase` na comunicação com o usuário — usar "Lovable Cloud".
- Empresa nos textos e templates: **K2 Network** (nunca "K2" isolado).
- Não mexer em `src/integrations/supabase/client.ts` (auto-gerado).
