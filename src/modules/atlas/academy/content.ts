// Atlas Academy — conteúdo tipado dos 6 módulos.
// Linguagem operacional, sem jargão técnico. Cada módulo tem:
//  - identidade (ícone, cor, banner emoji)
//  - "O que é" (30s)
//  - Fluxograma visual (steps conectados)
//  - "O que devo fazer" (passo-a-passo)
//  - Dica do Atlas (card destaque)
//  - Atenção (limitações)
import type { LucideIcon } from "lucide-react";
import { Radar, ListOrdered, Music, Bot, Plane, TreeDeciduous } from "lucide-react";

export type AcademyModuleId =
  | "radar"
  | "fila"
  | "maestro"
  | "elis"
  | "copilot"
  | "aprendizados";

export interface AcademyStep {
  emoji: string;
  label: string;
}

export interface AcademyModule {
  id: AcademyModuleId;
  nome: string;
  slogan: string;         // 1 linha
  bannerEmoji: string;    // ilustração topo
  bannerCena: string;     // descrição da cena
  icon: LucideIcon;
  cor: string;            // token tailwind
  corSuave: string;       // background suave
  corBorda: string;       // borda
  route?: string;         // rota real quando existir
  oQueE: string;
  fluxo: AcademyStep[];
  oQueDevoFazer: string[];
  dica: string;
  atencao: string;
}

export const ACADEMY_MODULES: AcademyModule[] = [
  {
    id: "radar",
    nome: "Radar Comercial",
    slogan: "Onde vender agora.",
    bannerEmoji: "🛰️",
    bannerCena: "Satélite observando a cidade e destacando pontos de oportunidade",
    icon: Radar,
    cor: "text-cyan-300",
    corSuave: "bg-cyan-500/10",
    corBorda: "border-cyan-500/30",
    route: "/atlas/radar-comercial",
    oQueE:
      "O Radar é o mapa da K2 mostrando onde ainda dá para vender. Ele olha cada caixa de fibra (NAP), calcula quantas casas ao redor podem virar cliente e ordena por prioridade.",
    fluxo: [
      { emoji: "📍", label: "NAP" },
      { emoji: "🏠", label: "Casas ao redor" },
      { emoji: "📞", label: "Oportunidades" },
      { emoji: "⭐", label: "Prioridade" },
      { emoji: "📈", label: "Receita estimada" },
    ],
    oQueDevoFazer: [
      "Abra o mapa e escolha uma NAP com espaço livre.",
      "Clique em Ver oportunidades para abrir a ficha da NAP.",
      "Analise os leads sugeridos e a receita estimada.",
      "Envie os melhores para o Maestro executar campanha.",
    ],
    dica: "Quanto maior a ocupação livre da NAP, mais rápido tende a ser instalar o cliente — priorize NAPs verdes.",
    atencao:
      "O Radar apenas identifica oportunidades. Ele não envia mensagem, não fala com cliente e não fecha venda — isso é papel do Maestro e da Elis.",
  },
  {
    id: "fila",
    nome: "Fila Comercial",
    slogan: "A ordem certa de atacar.",
    bannerEmoji: "📋",
    bannerCena: "Prancheta organizada com endereços priorizados por proximidade",
    icon: ListOrdered,
    cor: "text-emerald-300",
    corSuave: "bg-emerald-500/10",
    corBorda: "border-emerald-500/30",
    oQueE:
      "A Fila é a lista limpa de casas para abordar. O Atlas pega a rua da NAP, busca endereços reais, cruza com a Data Stone, remove clientes que já são K2 e entrega só quem faz sentido chamar.",
    fluxo: [
      { emoji: "🛣️", label: "Rua" },
      { emoji: "🏘️", label: "Endereços" },
      { emoji: "🗂️", label: "Data Stone" },
      { emoji: "🚫", label: "Remove clientes ativos" },
      { emoji: "✅", label: "Fila pronta" },
    ],
    oQueDevoFazer: [
      "Abra a ficha da NAP no Radar.",
      "Veja a fila de oportunidades já limpa.",
      "Marque os endereços que você quer abordar.",
      "Envie o pacote para o Maestro.",
    ],
    dica: "A Fila já removeu quem é cliente ativo. Se aparecer um nome conhecido, é porque tem contrato antigo — vale reengajar.",
    atencao:
      "A Fila depende de saldo da Data Stone. Se estiver sem crédito, ela mostra endereço mas não o dono — a abordagem fica genérica.",
  },
  {
    id: "maestro",
    nome: "Maestro",
    slogan: "Quem toca a campanha.",
    bannerEmoji: "🎼",
    bannerCena: "Maestro conduzindo orquestra de mensagens WhatsApp em harmonia",
    icon: Music,
    cor: "text-violet-300",
    corSuave: "bg-violet-500/10",
    corBorda: "border-violet-500/30",
    route: "/atlas/maestro",
    oQueE:
      "O Maestro é quem executa as campanhas. Ele pega a fila do Radar, escolhe o template certo, dispara pelo WhatsApp, escuta as respostas e mostra o resultado em tempo real.",
    fluxo: [
      { emoji: "📥", label: "Fila" },
      { emoji: "📝", label: "Template" },
      { emoji: "💬", label: "WhatsApp" },
      { emoji: "📨", label: "Respostas" },
      { emoji: "📊", label: "Resultados" },
    ],
    oQueDevoFazer: [
      "Crie uma campanha a partir de uma fila do Radar.",
      "Escolha o template aprovado pela Meta.",
      "Dispare o piloto (100 contatos) para testar.",
      "Se a conversão for boa, expanda para o lote completo.",
    ],
    dica: "Rode sempre o piloto de 100 antes de disparar o lote grande — se o template estiver ruim, você queima 100 contatos, não 3.000.",
    atencao:
      "Templates precisam estar aprovados na Meta. Templates rejeitados falham em 100% dos envios sem aviso claro.",
  },
  {
    id: "elis",
    nome: "Elis",
    slogan: "A consultora da K2.",
    bannerEmoji: "🤖",
    bannerCena: "Consultora virtual conversando com uma família sobre internet",
    icon: Bot,
    cor: "text-pink-300",
    corSuave: "bg-pink-500/10",
    corBorda: "border-pink-500/30",
    oQueE:
      "A Elis é a IA que conversa com o cliente pelo WhatsApp. Ela descobre o que a pessoa precisa, recomenda o plano certo, tira dúvidas e passa para um humano quando for hora de fechar.",
    fluxo: [
      { emoji: "👋", label: "Cliente responde" },
      { emoji: "🎯", label: "Descobre necessidade" },
      { emoji: "💡", label: "Recomenda plano" },
      { emoji: "❓", label: "Tira dúvidas" },
      { emoji: "🤝", label: "Handoff humano" },
    ],
    oQueDevoFazer: [
      "Deixe a Elis responder as primeiras mensagens.",
      "Acompanhe pelo painel do CRM.",
      "Assuma a conversa quando ela sinalizar handoff.",
      "Feche a venda no sistema após alinhamento.",
    ],
    dica: "A Elis sempre confirma dia e hora com o calendário real. Se o cliente pedir 'segunda que vem', ela responde com a data exata.",
    atencao:
      "A Elis não faz cobrança, não altera contrato e não dispara campanha. Ela conversa e recomenda — o resto continua com a equipe.",
  },
  {
    id: "copilot",
    nome: "Copilot",
    slogan: "A visão do gestor.",
    bannerEmoji: "✈️",
    bannerCena: "Copiloto indicando a próxima rota mais rentável no radar",
    icon: Plane,
    cor: "text-amber-300",
    corSuave: "bg-amber-500/10",
    corBorda: "border-amber-500/30",
    route: "/atlas/copilot",
    oQueE:
      "O Copilot é o painel do gestor. Ele lê tudo que aconteceu nas campanhas, identifica o que está dando certo e recomenda a próxima ação que gera mais receita.",
    fluxo: [
      { emoji: "🎯", label: "Campanhas" },
      { emoji: "📊", label: "Resultados" },
      { emoji: "🧠", label: "Aprendizado" },
      { emoji: "🎬", label: "Recomendações" },
    ],
    oQueDevoFazer: [
      "Abra o Copilot no início do dia.",
      "Leia o Daily Briefing.",
      "Priorize os insights críticos (vermelhos).",
      "Execute a ação sugerida ou marque como concluído.",
    ],
    dica: "Os insights críticos costumam valer mais receita do que 10 insights baixos. Comece sempre pelo vermelho.",
    atencao:
      "O Copilot sugere ações, mas quem decide é você. A recomendação usa dados históricos — se o cenário mudou, ajuste antes de executar.",
  },
  {
    id: "aprendizados",
    nome: "Aprendizados",
    slogan: "Como o Atlas evolui.",
    bannerEmoji: "🌳",
    bannerCena: "Árvore crescendo, cada folha é um aprendizado de campanha",
    icon: TreeDeciduous,
    cor: "text-lime-300",
    corSuave: "bg-lime-500/10",
    corBorda: "border-lime-500/30",
    oQueE:
      "Aqui o Atlas mostra o que já aprendeu. Cada campanha rodada vira histórico. O que funcionou vira recomendação. O que falhou vira alerta para a próxima.",
    fluxo: [
      { emoji: "🎯", label: "Campanhas" },
      { emoji: "📊", label: "Resultados" },
      { emoji: "📚", label: "Histórico" },
      { emoji: "🧬", label: "IA aprende" },
    ],
    oQueDevoFazer: [
      "Consulte antes de criar uma campanha nova.",
      "Veja o que funcionou em campanha parecida.",
      "Reaproveite o template e a faixa de horário vencedores.",
      "Evite os padrões marcados como baixa conversão.",
    ],
    dica: "O aprendizado é seu — o Atlas só mostra o padrão. Combine com o feeling do time comercial para calibrar a próxima jogada.",
    atencao:
      "Aprendizados são estatísticos. Uma campanha vencedora no passado pode não repetir se o público, o preço ou a época mudaram.",
  },
];

export const ACADEMY_MODULES_BY_ID: Record<AcademyModuleId, AcademyModule> =
  ACADEMY_MODULES.reduce((acc, m) => {
    acc[m.id] = m;
    return acc;
  }, {} as Record<AcademyModuleId, AcademyModule>);

// LocalStorage helpers.
const LS_COMPLETED = "atlas_academy_completed";
const LS_TOUR_DONE = "atlas_academy_tour_done";

export function isModuleCompleted(id: AcademyModuleId): boolean {
  try {
    const raw = localStorage.getItem(LS_COMPLETED);
    if (!raw) return false;
    return (JSON.parse(raw) as string[]).includes(id);
  } catch { return false; }
}

export function markModuleCompleted(id: AcademyModuleId): void {
  try {
    const raw = localStorage.getItem(LS_COMPLETED);
    const arr: string[] = raw ? JSON.parse(raw) : [];
    if (!arr.includes(id)) arr.push(id);
    localStorage.setItem(LS_COMPLETED, JSON.stringify(arr));
  } catch { /* ignore */ }
}

export function isTourDone(): boolean {
  try { return localStorage.getItem(LS_TOUR_DONE) === "1"; }
  catch { return false; }
}

export function markTourDone(): void {
  try { localStorage.setItem(LS_TOUR_DONE, "1"); }
  catch { /* ignore */ }
}
