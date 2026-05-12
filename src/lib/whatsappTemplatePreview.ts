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
