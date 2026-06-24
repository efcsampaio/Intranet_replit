// Renderiza o conteúdo de mensagens registradas como `[template:NOME] var1 | var2 | var3`
// para o texto exato dos templates aprovados na Meta. Usado no histórico de conversa
// do módulo de Agenda de Instalações.

const TEMPLATE_RENDERERS: Record<string, (vars: string[]) => string> = {
  k2_cecilia_confirmacao_direta: ([nome, data, periodo]) =>
    `Olá, ${nome ?? "cliente"}! Aqui é a Cecília da K2 Network 💙\n\n` +
    `Sua instalação está agendada para *${data ?? "em breve"}* no período da *${periodo ?? "A confirmar"}*.\n\n` +
    `Você confirma a instalação nesse horário? Responda com *SIM* para confirmar ou *REAGENDAR* se precisar de outra data.`,

  k2_cecilia_confirmacao_reforco: ([nome, data, periodo]) =>
    `Olá, ${nome ?? "cliente"}! Aqui é a Cecília da K2 Network 💙\n\n` +
    `Desculpe a insistência! Ainda não recebemos sua confirmação para a instalação de *${data ?? "em breve"}* no período da *${periodo ?? "A confirmar"}*.\n\n` +
    `É muito importante confirmarmos para que nosso técnico se prepare corretamente. Responda com *SIM* para confirmar ou *REAGENDAR* se precisar de outra data.`,

  k2_cecilia_pre_confirmacao: ([nome, data, periodo]) =>
    `Olá, ${nome ?? "cliente"}! Aqui é a Cecília da K2 Network 💙\n\n` +
    `Já separamos um técnico para a sua instalação no dia *${data ?? "em breve"}*, período da *${periodo ?? "A confirmar"}*.\n\n` +
    `Em breve confirmaremos os últimos detalhes com você.`,

  k2_cecilia_tecnico_a_caminho: ([nome, tecnico, periodo]) =>
    `Olá, ${nome ?? "cliente"}! Aqui é a Cecília da K2 Network 💙\n\n` +
    `O técnico *${tecnico ?? "da K2"}* já está a caminho do seu endereço no período da *${periodo ?? "A confirmar"}*.\n\n` +
    `Qualquer coisa, é só me chamar por aqui!`,

  retencao_final_ultima_chamada: ([nome]) =>
    `Oi ${nome ?? "cliente"}, aqui é a Cecília da K2 Network. Vi que você solicitou o cancelamento e, antes de tudo seguir, queria uma última conversa com você. Você é um cliente importante pra gente. 🙏\n\n` +
    `Tenho autorização da diretoria pra chegar no melhor acordo possível — desconto, upgrade de plano, parcelamento de débito, o que for preciso pra você ficar. Tudo está na mesa.\n\n` +
    `Pode me dar 2 minutos?`,

  retencao_final_abertura: ([nome, motivo]) =>
    `Olá, ${nome ?? "cliente"}! Aqui é a Elis, da K2 Network. Vi que você está pensando em encerrar seu plano por ${motivo ?? "motivos pessoais"}. Antes disso, posso te oferecer uma última conversa? Tenho certeza que conseguimos um acordo que faça sentido para você.`,

  retencaofinalespecial1: ([nome]) =>
    `Temos uma condição especial para você!\n\n` +
    `Olá ${nome ?? "cliente"},\n` +
    `✅ Até 80% de desconto nos débitos em aberto\n` +
    `✅ Reativação do seu plano de internet sem burocracia\n\n` +
    `Fale com a gente agora para receber uma proposta personalizada para você.`,

  retencaofinalespecial3: ([nome]) =>
    `Olá, ${nome ?? "cliente"}\n\n` +
    `Sentimos sua falta e queremos ajudar você a voltar a navegar com a gente.\n\n` +
    `Preparamos condições especiais para sua reativação:\n\n` +
    `✔️ Até 80% de desconto para regularização dos débitos\n` +
    `✔️ Reativação do plano de internet\n` +
    `✔️ Bônus de TV grátis com mais de 40 canais\n\n` +
    `Fale conosco e descubra a melhor condição disponível`,

  retencaofinalespecial22: ([nome]) =>
    `Oi, ${nome ?? "cliente"}, sua internet pode voltar hoje!\n\n` +
    `Preparamos uma oferta exclusiva para você:\n\n` +
    `💰 Até 50% de desconto nas faturas em atraso\n` +
    `📺 Plano de TV GRATUITO com mais de 40 canais\n` +
    `🌐 Reativação rápida do seu plano de internet`,
};


const TEMPLATE_REGEX = /^\[template:([a-z0-9_]+)\]\s*(.*)$/is;

export function renderTemplatePreview(raw: string | null | undefined): string {
  if (!raw) return "";
  const match = raw.match(TEMPLATE_REGEX);
  if (!match) return raw;

  const [, templateName, rest] = match;
  const renderer = TEMPLATE_RENDERERS[templateName.toLowerCase()];
  if (!renderer) return raw;

  const vars = rest
    .split("|")
    .map((v) => v.trim())
    .filter((v) => v.length > 0);

  try {
    return renderer(vars);
  } catch {
    return raw;
  }
}
