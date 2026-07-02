import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { CalendarClock, AlertTriangle, Ban, CheckCircle2, RotateCcw } from "lucide-react";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}

interface Regra {
  dia: string;
  titulo: string;
  template: string | null;
  status: "ativo" | "dev" | "previsto";
  descricao: string;
  preview?: string;
  buttons?: string[];
  icon: React.ReactNode;
  accent: string;
}

const REGRAS: Regra[] = [
  {
    dia: "D+1",
    titulo: "Lembrete suave (1 dia após vencimento)",
    template: "k2cob_lembrete_suave_d2",
    status: "dev",
    icon: <CalendarClock className="h-4 w-4" />,
    accent: "text-sky-400 border-sky-500/30 bg-sky-500/10",
    descricao:
      "Disparado no dia seguinte ao vencimento, caso o boleto ainda não conste como pago (ex.: venc. dia 23 → envia dia 24). Se houver limite diário de envio ou volume muito alto e o disparo não couber no D+1, é reagendado para o dia seguinte (D+2). Tom leve, sem cobrança agressiva — só lembra com carinho e oferece PIX/2ª via.",
    preview:
      "Oi, {nome}! Aqui é a Isabela, da K2 Network 💙\n\nPassando rapidinho porque vi que o boleto de R${valor} (venc. {vencimento}) ainda está em aberto — e a gente sabe que, na correria do dia a dia, é super comum uma conta escapar.\n\nSua internet segue 100% liberada, viu? Só queria te lembrar com carinho. Se já pagou, é só desconsiderar 🙏\n\nPosso te mandar o PIX aqui mesmo pra facilitar?",
  },
  {
    dia: "D-1 do bloqueio",
    titulo: "Aviso de corte (1 dia antes do bloqueio)",
    template: "k2cob_aviso_corte_d6",
    status: "dev",
    icon: <AlertTriangle className="h-4 w-4" />,
    accent: "text-amber-400 border-amber-500/30 bg-amber-500/10",
    descricao:
      "Enviado exatamente 1 dia útil antes do bloqueio. O bloqueio ocorre no 7º dia após o vencimento; se o 7º dia cair em sábado ou domingo, é postergado para o próximo dia útil (segunda-feira). Como notificação, podemos enviar até sábado — se o aviso ideal cair em domingo, ele é antecipado para sábado. Tom transparente e empático, deixando claro que o corte é automático do sistema.",
    preview:
      "Oi, {nome}! É a Isabela de novo, da K2 Network 💙\n\nVoltei aqui só pra te avisar com transparência: o boleto de R${valor} (venc. {vencimento}) segue em aberto e, se não for quitado até amanhã, sua conexão precisará ser pausada automaticamente pelo sistema.\n\nA gente sabe que ninguém quer ficar sem internet, então quero muito evitar isso com você. Se precisar, posso te enviar o PIX ou a 2ª via agora mesmo — é rapidinho, ou se preferir, posso te transferir para um atendente. 🙏\n\nK2 Network · Mensagem automática",
    buttons: ["Quero receber o PIX", "Falar com um atendente"],
  },
  {
    dia: "D+7",
    titulo: "Corte / Suspensão + Desbloqueio de confiança",
    template: "k2cob_corte_d7",
    status: "dev",
    icon: <Ban className="h-4 w-4" />,
    accent: "text-red-400 border-red-500/30 bg-red-500/10",
    descricao:
      "Disparado para os cards do funil de atendimento *Em atraso · 7 a 10 dias* e *Bloqueio automático · até 10 dias*. Notifica o corte e oferece o *desbloqueio de confiança*: o cliente pode reativar a conexão por até 3 dias (independente do pagamento no momento), prazo no qual deve regularizar para evitar o bloqueio definitivo.",
    preview:
      "Oi, {nome}! Aqui é a Isabela, da K2 Network 💙\n\nInfelizmente, como o boleto de R${valor} (venc. {vencimento}) ainda não foi identificado, sua conexão foi suspensa automaticamente hoje. Sei que ninguém quer ficar sem internet 😔\n\nA boa notícia é que você pode usar o *desbloqueio de confiança*: liberamos sua conexão por até 3 dias para você se organizar e regularizar o pagamento sem pressa. Se não regularizar nesse prazo, ocorre o bloqueio definitivo.\n\nPosso liberar seu desbloqueio agora e te enviar o PIX pra você quitar dentro desses 3 dias?\nK2 Network · Mensagem automática",
    buttons: ["Quero o desbloqueio e o PIX", "Vou pagar por outro meio"],
  },
  {
    dia: "D+11",
    titulo: "Reengajamento pós-desbloqueio de confiança",
    template: "k2cob_reengajamento_d11",
    status: "dev",
    icon: <RotateCcw className="h-4 w-4" />,
    accent: "text-rose-400 border-rose-500/30 bg-rose-500/10",
    descricao:
      "Disparado para o bucket *Bloqueio automático · 11 a 20 dias*. O período de 3 dias do desbloqueio de confiança encerrou e o pagamento ainda não foi identificado. Tom empático, reforça o valor do cliente para a K2 e oferece condição especial: pagamento sem multas e taxas + religue imediato por 48h para compensação do acordo.",
    preview:
      "Oi, {nome}! Aqui é a Isabela, da K2 Network 💙\n\nInfelizmente, o prazo do nosso desbloqueio de confiança encerrou e ainda não identificamos a regularização do boleto de R${valor} (venc. {vencimento}).\n\nQuero que saiba que você é muito importante para nós e não queremos deixar de atender você e sua família. Estamos dispostos a fazer de tudo para resolvermos isso juntos 🤝\n\nPor isso, conseguimos uma condição especial para você: se regularizar agora, *isentamos multas e taxas* e religamos sua conexão *imediatamente por mais 48h* para que você não fique sem internet enquanto o pagamento compensa.\n\nPosso te enviar o PIX com essa condição especial agora mesmo?\nK2 Network · Mensagem automática",
    buttons: [
      "Quero regularizar com desconto",
      "Já efetuei o pagamento",
      "Falar com um atendente",
    ],
  },
  {
    dia: "D+21",
    titulo: "Retenção — parcelamento em 4x",
    template: "k2cob_retencao_d21",
    status: "ativo",
    icon: <RotateCcw className="h-4 w-4" />,
    accent: "text-fuchsia-400 border-fuchsia-500/30 bg-fuchsia-500/10",
    descricao:
      "Disparado para o bucket *Bloqueio automático · 21 a 30 dias*. Mesma linha emocional do D+11, agora reforçando posicionamento de mercado (maior provedor da região) e o vínculo com o cliente. Oferta de retenção: parcelamento do débito em até 4x, sendo a 1ª parcela paga no ato (com religue imediato) e as demais somadas aos próximos boletos.",
    preview:
      "Oi, {nome}! Aqui é a Isabela, da K2 Network 💙\n\nMesmo depois de todos os nossos contatos, o boleto de R${valor} (venc. {vencimento}) segue em aberto — e antes de qualquer outra medida, preciso te dizer uma coisa.\n\nNós somos o maior provedor da região não só pelo produto que entregamos, mas porque sabemos o quanto cada cliente importa. E aqui na K2 a gente entende que uma questão financeira pontual não pode ser o motivo de encerrar um vínculo com você e sua família 🤝\n\nPor isso liberei uma condição especial de retenção pra você: *parcelamento do débito em até 4x*, com a *1ª parcela paga no ato* (e seu acesso religado imediatamente) e as demais somadas aos seus próximos boletos.\n\nPosso te enviar agora o PIX da 1ª parcela e já organizar o parcelamento do restante?\nK2 Network · Mensagem automática",
    buttons: [
      "Quero parcelar em 4x",
      "Já efetuei o pagamento",
      "Falar com um atendente",
    ],
  },
  {
    dia: "D+31 · novo",
    titulo: "Retenção cliente novo (<12 meses) — parcelamento 6x sem juros",
    template: "k2cob_retencao_d31_novo",
    status: "ativo",
    icon: <RotateCcw className="h-4 w-4" />,
    accent: "text-orange-400 border-orange-500/30 bg-orange-500/10",
    descricao:
      "Disparado para o bucket *Bloqueio automático · 31 a 60 dias · cliente novo (<12 meses de base)*. Mesma linha emocional do D+21, agora com oferta mais agressiva: parcelamento da dívida em até 6x sem juros e sem taxas (tanto sobre o débito quanto sobre o parcelamento), 1ª parcela paga no ato com religue imediato e demais parcelas somadas aos próximos boletos.",
    preview:
      "Oi, {nome}! Aqui é a Isabela, da K2 Network 💙\n\nMesmo depois de todas as nossas tentativas, o boleto de R${valor} (venc. {vencimento}) continua em aberto. Antes de qualquer próxima medida, quero abrir uma última condição especial pra você.\n\nNós somos o maior provedor da região não só pelo produto, mas porque levamos a sério o vínculo com cada cliente — principalmente quem está começando agora com a gente. E uma questão financeira pontual não pode ser o motivo de encerrar isso 🤝\n\nPor isso liberei uma condição exclusiva: *parcelamento da dívida em até 6x, sem juros e sem taxas*, com a *1ª parcela paga no ato* (e seu acesso religado imediatamente) e as demais somadas aos seus próximos boletos.\n\nPosso te enviar agora o PIX da 1ª parcela e já formalizar o parcelamento do restante?\nK2 Network · Mensagem automática",
    buttons: ["Quero parcelar em 6x", "Falar com um atendente"],
  },
  {
    dia: "D+31 · fiel",
    titulo: "Retenção cliente fiel (≥12 meses) — perdão da dívida",
    template: "k2cob_perdao_d31_fiel",
    status: "ativo",
    icon: <RotateCcw className="h-4 w-4" />,
    accent: "text-emerald-400 border-emerald-500/30 bg-emerald-500/10",
    descricao:
      "Disparado para o bucket *Bloqueio automático · 31 a 60 dias · cliente fiel (≥12 meses de base)*. Em reconhecimento ao tempo de relacionamento, oferecemos o perdão integral do débito com religue imediato. Importante: esse benefício é único e não pode ser utilizado novamente nos próximos 12 meses.",
    preview:
      "Oi, {nome}! Aqui é a Isabela, da K2 Network 💙\n\nMesmo depois de todas as nossas tentativas, o boleto de R${valor} (venc. {vencimento}) continua em aberto — e antes de qualquer próxima medida, preciso te dizer uma coisa.\n\nNós somos o maior provedor da região não só pelo produto que entregamos, mas porque sabemos o quanto cada cliente importa. E você está com a gente há mais de um ano, fazendo parte da nossa história 💙\n\nPelo seu relacionamento e pela importância que você tem pra K2, tomamos uma decisão especial: *vamos perdoar integralmente esse débito* e religar sua conexão imediatamente. Você não precisa pagar nada referente a esse boleto em aberto.\n\nÉ importante saber que esse é um *benefício único*, que não poderá ser utilizado novamente nos próximos 12 meses. Combinado?\n\nPosso confirmar agora o perdão e religar seu acesso?\nK2 Network · Mensagem automática",
    buttons: ["Aceitar perdão da dívida", "Falar com um atendente"],
  },
  {
    dia: "D+61 · novo",
    titulo: "Retenção cliente novo (<12 meses) — parcelamento 12x sem juros",
    template: "k2cob_retencao_d61_novo",
    status: "ativo",
    icon: <RotateCcw className="h-4 w-4" />,
    accent: "text-orange-400 border-orange-500/30 bg-orange-500/10",
    descricao:
      "Disparado para o bucket *Bloqueio automático · +60 dias · cliente novo (<12 meses de base)*. Última cartada antes do cancelamento/operação humana: parcelamento da dívida em até 12x sem juros e sem taxas, 1ª parcela paga no ato com religue imediato e demais parcelas somadas aos próximos boletos.",
    preview:
      "Oi, {nome}! Aqui é a Isabela, da K2 Network 💙\n\nMesmo depois de todas as nossas tentativas, o boleto de R${valor} (venc. {vencimento}) continua em aberto. Antes de qualquer próxima medida, quero abrir uma última condição especial pra você.\n\nNós somos o maior provedor da região não só pelo produto, mas porque levamos a sério o vínculo com cada cliente — principalmente quem está começando agora com a gente. E uma questão financeira pontual não pode ser o motivo de encerrar isso 🤝\n\nPor isso liberei uma condição exclusiva: *parcelamento da dívida em até 12x, sem juros e sem taxas*, com a *1ª parcela paga no ato* (e seu acesso religado imediatamente) e as demais somadas aos seus próximos boletos.\n\nPosso te enviar agora o PIX da 1ª parcela e já formalizar o parcelamento do restante?\nK2 Network · Mensagem automática",
    buttons: ["Quero parcelar em 12x", "Falar com um atendente"],
  },
  {
    dia: "D+61 · fiel",
    titulo: "Retenção cliente fiel (≥12 meses) — perdão da dívida",
    template: "k2cob_perdao_d61_fiel",
    status: "ativo",
    icon: <RotateCcw className="h-4 w-4" />,
    accent: "text-emerald-400 border-emerald-500/30 bg-emerald-500/10",
    descricao:
      "Disparado para o bucket *Bloqueio automático · +60 dias · cliente fiel (≥12 meses de base)*. Em reconhecimento ao tempo de relacionamento, oferecemos o perdão integral do débito com religue imediato. Importante: esse benefício é único e não pode ser utilizado novamente nos próximos 12 meses.",
    preview:
      "Oi, {nome}! Aqui é a Isabela, da K2 Network 💙\n\nMesmo depois de todas as nossas tentativas, o boleto de R${valor} (venc. {vencimento}) continua em aberto — e antes de qualquer próxima medida, preciso te dizer uma coisa.\n\nNós somos o maior provedor da região não só pelo produto que entregamos, mas porque sabemos o quanto cada cliente importa. E você está com a gente há mais de um ano, fazendo parte da nossa história 💙\n\nPelo seu relacionamento e pela importância que você tem pra K2, tomamos uma decisão especial: *vamos perdoar integralmente esse débito* e religar sua conexão imediatamente. Você não precisa pagar nada referente a esse boleto em aberto.\n\nÉ importante saber que esse é um *benefício único*, que não poderá ser utilizado novamente nos próximos 12 meses. Combinado?\n\nPosso confirmar agora o perdão e religar seu acesso?\nK2 Network · Mensagem automática",
    buttons: ["Aceitar perdão da dívida", "Falar com um atendente"],
  },
];

const statusMeta: Record<Regra["status"], { label: string; cls: string }> = {
  ativo: { label: "Ativo", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  dev: { label: "Em desenvolvimento", cls: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  previsto: { label: "Sistema (IXC)", cls: "bg-slate-500/15 text-slate-300 border-slate-500/30" },
};

export default function K2CobRegrasNegocioDialog({ open, onOpenChange }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto bg-slate-950/95 border border-cyan-500/20 text-slate-100 backdrop-blur-xl shadow-[0_24px_80px_rgba(0,0,0,0.65)]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-slate-100 text-lg">
            <CheckCircle2 className="h-5 w-5 text-cyan-400" />
            Regras de negócio — Cadência de cobrança
          </DialogTitle>
          <DialogDescription className="text-slate-400 text-sm">
            Sequência automatizada de comunicação com clientes em atraso. Persona{" "}
            <span className="text-cyan-400 font-medium">Isabela</span> (K2Cob), tom empático e
            transparente.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 mt-4">
          {REGRAS.map((r) => (
            <div
              key={r.dia}
              className="rounded-lg border border-white/10 bg-slate-900/60 p-4 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[13px] font-mono ${r.accent}`}
                  >
                    {r.icon}
                    {r.dia}
                  </span>
                  <h3 className="font-semibold text-base text-slate-100">{r.titulo}</h3>
                </div>
                <Badge variant="outline" className={`text-[11px] ${statusMeta[r.status].cls}`}>
                  {statusMeta[r.status].label}
                </Badge>
              </div>

              {r.template && (
                <div className="text-[12px] text-slate-500 font-mono">
                  template: <span className="text-cyan-400">{r.template}</span>
                </div>
              )}

              <p className="text-sm text-slate-300 leading-relaxed">{r.descricao}</p>

              {r.preview && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-cyan-400 hover:underline select-none text-sm">
                    Ver preview da mensagem
                  </summary>
                  <pre className="mt-2 whitespace-pre-wrap rounded-md bg-slate-950/60 border border-white/10 p-3 text-[13px] text-slate-200 font-sans leading-relaxed">
                    {r.preview}
                  </pre>
                  {r.buttons && r.buttons.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {r.buttons.map((b) => (
                        <span
                          key={b}
                          className="inline-flex items-center rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-[12px] font-medium text-cyan-300"
                        >
                          {b}
                        </span>
                      ))}
                    </div>
                  )}
                </details>
              )}
            </div>
          ))}
        </div>


        <div className="mt-4 rounded-md border border-indigo-500/30 bg-indigo-500/5 p-3 text-[13px] text-indigo-100/90 leading-relaxed">
          <strong className="text-indigo-300">Horário de atendimento da IA · janela dupla:</strong>{" "}
          A Isabela (e a Elis, no CRM) conversa com clientes <strong>de segunda a sábado, das 9h às 22h</strong>{" "}
          (horário de Brasília). O time humano de retenção/atendimento trabalha das <strong>9h às 20h</strong>.
          Entre <strong>20h e 22h</strong> a IA continua respondendo normalmente, mas avisa o cliente
          que qualquer encaminhamento humano só será retomado no <em>próximo dia útil às 9h</em> e ainda
          assim coloca o caso na fila. Após as 22h ou aos domingos, a IA responde uma mensagem
          automática educada e enfileira o retorno para o próximo dia útil às 9h. Toda promessa de
          retorno feita pela IA gera um agendamento automático em{" "}
          <code className="font-mono">whatsapp_pending_followups</code> respeitando a mesma janela.
        </div>

        <div className="mt-2 rounded-md border border-cyan-500/20 bg-cyan-500/5 p-3 text-[13px] text-cyan-100/90 leading-relaxed">
          <strong className="text-cyan-300">Variáveis:</strong> todos os templates recebem{" "}
          <code className="font-mono">{"{nome}"}</code>,{" "}
          <code className="font-mono">{"{valor}"}</code> e{" "}
          <code className="font-mono">{"{vencimento}"}</code>. Disparos automáticos respeitam a
          blacklist do CRM e a janela 24h da Meta.
        </div>

        <div className="mt-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 p-3 text-[13px] text-emerald-100/90 leading-relaxed">
          <strong className="text-emerald-300">Auto-disparo K2Cob · estratégia conservadora (~1k/dia):</strong>{" "}
          existe um cron (<code className="font-mono">k2cob-auto-dispatch-all</code>) que roda{" "}
          <strong>a cada 15 minutos</strong>, de <strong>segunda a sexta, das 09h às 17h</strong>{" "}
          (America/Sao_Paulo). A cada rodada ele percorre os buckets em ordem de urgência e dispara
          até N templates Cloud API por bucket — priorizando quem está mais perto do corte:
          <ul className="mt-2 ml-4 list-disc space-y-0.5">
            <li><code className="font-mono">atr_ate_7</code> (D+2/D+6): <strong>10/rodada</strong> · ~320/dia</li>
            <li><code className="font-mono">atr_7_10</code> + bloqueio até 10d (D+7 corte): <strong>8/rodada</strong> · ~256/dia</li>
            <li><code className="font-mono">bloq_11_20</code> (reengajamento): <strong>5/rodada</strong> · ~160/dia</li>
            <li><code className="font-mono">bloq_21_30</code> (retenção 4x): <strong>4/rodada</strong> · ~128/dia</li>
            <li><code className="font-mono">bloq_31_60</code> (novo 6x / fiel perdão): <strong>3/rodada</strong> · ~96/dia</li>
            <li><code className="font-mono">bloq_mais_60</code> (novo 12x / fiel perdão): <strong>2/rodada</strong> · ~64/dia</li>
          </ul>
          <div className="mt-2">
            Total ≈ <strong>32/rodada · ~1.024/dia</strong>, bem abaixo do tier de 10k da Meta. Cada envio
            respeita dedup por contrato (<code className="font-mono">k2cob_outreach</code>), blacklist do CRM
            e proteção da fila de Retenção Final. O <strong>kill switch</strong> fica no toggle{" "}
            <em>"Auto-disparo"</em> do header do K2Cob (visível apenas para admin) — desligado para
            tudo do K2Cob, instantaneamente. Disparos manuais nos cards continuam funcionando como
            antes. O <code className="font-mono">retencao-final-dispatch</code> segue 100% manual.
          </div>
        </div>

        <div className="mt-2 rounded-md border border-emerald-500/20 bg-emerald-500/5 p-3 text-[13px] text-emerald-100/90 leading-relaxed">
          <strong className="text-emerald-300">Botão "Quero receber o PIX" (D+2/D+6):</strong>{" "}
          no momento do disparo dos templates D+2 e D+6, o sistema chama{" "}
          <code className="font-mono">k2cob-prepare-pix</code> e salva o copia-e-cola, valor e
          vencimento direto em <code className="font-mono">k2cob_contratos_alvo</code> (cache válido
          por 12h). Quando o cliente toca no botão, o bot responde instantaneamente com o PIX
          cacheado — sem depender de chamada ao IXC naquele instante. Se o cache estiver vazio ou
          expirado, faz fallback ao vivo (<code className="font-mono">get_pix</code>) e reescreve o
          cache. Em qualquer falha, o bot envia mensagem de espera, marca handoff humano e dispara
          push para os admins — nunca chuta código.
        </div>

        <div className="mt-2 rounded-md border border-amber-500/20 bg-amber-500/5 p-3 text-[13px] text-amber-100/90 leading-relaxed">
          <strong className="text-amber-300">Botão "Quero o desbloqueio e o PIX" (D+7):</strong>{" "}
          o bot aciona o desbloqueio de confiança (liberação imediata por 3 dias, independente do pagamento naquele instante) e envia o PIX cacheado para o cliente regularizar dentro do prazo. Se não regularizar nesse prazo, ocorre o bloqueio definitivo.
        </div>

        <div className="mt-2 rounded-md border border-sky-500/20 bg-sky-500/5 p-3 text-[13px] text-sky-100/90 leading-relaxed">
          <strong className="text-sky-300">Botão "Vou pagar por outro meio" (D+7):</strong>{" "}
          o bot ainda assim oferece ativar o desbloqueio de confiança (3 dias de conexão liberada para o cliente se organizar) e reforça o prazo limite de 3 dias para evitar o bloqueio definitivo.
        </div>

        <div className="mt-2 rounded-md border border-rose-500/20 bg-rose-500/5 p-3 text-[13px] text-rose-100/90 leading-relaxed">
          <strong className="text-rose-300">Botões do D+11 → fila humana:</strong>{" "}
          qualquer botão tocado pelo cliente no template <code className="font-mono">k2cob_reengajamento_d11</code>{" "}
          (<em>Quero regularizar com desconto</em>, <em>Já efetuei o pagamento</em> ou{" "}
          <em>Falar com um atendente</em>) encerra o fluxo automático e deriva imediatamente para a{" "}
          <strong>fila de atendimento humano</strong> do K2Cob. O agente assume a conversa para validar a condição especial
          (isenção de multas/taxas + religue de 48h), conferir comprovante ou tratar a negociação caso a caso.
        </div>

        <div className="mt-2 rounded-md border border-fuchsia-500/20 bg-fuchsia-500/5 p-3 text-[13px] text-fuchsia-100/90 leading-relaxed">
          <strong className="text-fuchsia-300">Botões do D+21 → fila humana (retenção):</strong>{" "}
          qualquer botão tocado pelo cliente no template <code className="font-mono">k2cob_retencao_d21</code>{" "}
          (<em>Quero parcelar em 4x</em>, <em>Já efetuei o pagamento</em> ou{" "}
          <em>Falar com um atendente</em>) deriva imediatamente para a{" "}
          <strong>fila de retenção humana</strong> do K2Cob. O agente formaliza o parcelamento (1ª parcela no ato com religue imediato + demais
          somadas aos próximos boletos), confere comprovante ou conduz a negociação caso a caso.
        </div>

        <div className="mt-2 rounded-md border border-orange-500/20 bg-orange-500/5 p-3 text-[13px] text-orange-100/90 leading-relaxed">
          <strong className="text-orange-300">Buckets 31–60 e +60 dias · diferenciação por tempo de casa:</strong>{" "}
          o app classifica cada cliente automaticamente pela coluna <code className="font-mono">data_ativacao</code>{" "}
          (origem IXC). Quem está com a K2 há <strong>menos de 12 meses</strong> recebe o template de retenção com parcelamento
          (<code className="font-mono">k2cob_retencao_d31_novo</code> em 6x · <code className="font-mono">k2cob_retencao_d61_novo</code> em 12x,
          ambos sem juros e sem taxas). Quem está há <strong>12 meses ou mais</strong> recebe o perdão integral da dívida
          (<code className="font-mono">k2cob_perdao_d31_fiel</code> · <code className="font-mono">k2cob_perdao_d61_fiel</code>),
          benefício único nos próximos 12 meses. Em todos esses templates o botão{" "}
          <em>Já efetuei o pagamento</em> foi removido — nessa etapa a chance de pagamento espontâneo é remota.
          Qualquer botão tocado deriva imediatamente para a{" "}
          <strong>fila de retenção humana</strong> do K2Cob para formalização da condição.
        </div>

        <div className="mt-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 p-3 text-[13px] text-emerald-100/90 leading-relaxed">
          <strong className="text-emerald-300">PIX enviado pelo operador · Aguardando pagamento:</strong>{" "}
          ao enviar o código PIX (copia-e-cola) para o cliente durante um atendimento humano,
          a conversa <strong>não é encerrada automaticamente</strong>. Ela passa para o status{" "}
          <code className="font-mono">aguardando_pagamento</code> e permanece na lista de{" "}
          <em>Meus atendimentos</em> do operador, com badge âmbar e relógio de espera.{" "}
          O K2Cob faz polling no IXC (<code className="font-mono">k2cob-check-pix-paid</code>,
          a cada 60s enquanto a conversa estiver aberta) consultando o título{" "}
          <code className="font-mono">pix_titulo_id</code> salvo em{" "}
          <code className="font-mono">k2cob_contratos_alvo</code>. Quando o pagamento é
          identificado (status <code className="font-mono">R</code> /{" "}
          <code className="font-mono">data_pagamento</code> preenchida), o card do cliente
          começa a <strong className="text-emerald-300">piscar em verde</strong> sinalizando
          "Pagamento confirmado" e o operador é o responsável por revisar e clicar em{" "}
          <em>Encerrar</em> — nunca encerramos sozinhos, para garantir que o atendente confira
          o comprovante, registre observações de retenção e dê baixa manual no caso.
        </div>

        <div className="mt-4 pt-3 border-t border-white/10">
          <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold mb-2">
            Fluxo de desbloqueios · Persona Isabela
          </div>
        </div>

        <div className="mt-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 p-3 text-[13px] text-emerald-100/90 leading-relaxed">
          <strong className="text-emerald-300">Passo 0 · Cliente já está Ativo:</strong>{" "}
          antes de tentar qualquer desbloqueio, a Isabela consulta o status atual do contrato no IXC.
          Se o cliente já estiver com <strong>status Ativa</strong> (pagamento compensado no sistema),
          ela apenas <strong>agradece o retorno</strong>, confirma que está tudo em dia e{" "}
          <strong>encerra o atendimento</strong> — sem oferecer desbloqueio, sem religar nada, sem
          enviar PIX. Vale também quando o cliente manda comprovante e o sistema já reconheceu.
        </div>

        <div className="mt-2 rounded-md border border-cyan-500/30 bg-cyan-500/5 p-3 text-[13px] text-cyan-100/90 leading-relaxed">
          <strong className="text-cyan-300">Desbloqueio de Confiança (3 dias · botão IXC):</strong>{" "}
          liberação imediata da conexão por até 3 dias, independente de comprovante ou pagamento
          naquele instante — usado no fluxo D+7 e sempre que o cliente pede um "prazinho".
          A Isabela aciona o botão nativo do IXC. Se o IXC responder que o cliente{" "}
          <strong>já utilizou o benefício</strong> no ciclo (mensagem de erro do próprio sistema),
          a IA <strong>não insiste</strong>: informa ao cliente e oferece o caminho do{" "}
          <em>Desbloqueio Especial</em> mediante comprovante de pagamento.
        </div>

        <div className="mt-2 rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-[13px] text-amber-100/90 leading-relaxed">
          <strong className="text-amber-300">Desbloqueio Especial (24h · com comprovante):</strong>{" "}
          usado quando o cliente já pagou mas a compensação ainda não caiu, ou quando o Confiança
          já foi consumido. Fluxo replicado do IXC pela função{" "}
          <code className="font-mono">ixc-desbloqueio-especial</code>:{" "}
          <code className="font-mono">action=recupera</code> →{" "}
          <code className="font-mono">action=edit</code> preenchendo o campo{" "}
          <em>"não bloquear até"</em> com <strong>D+1</strong> →{" "}
          <code className="font-mono">botaoAjax_27724</code> para liberar acesso. O cliente
          <strong> só recebe</strong> após enviar comprovante válido (regras abaixo). Validado
          em produção nos contratos 58323, 58363 e 58490.
        </div>

        <div className="mt-2 rounded-md border border-rose-500/30 bg-rose-500/5 p-3 text-[13px] text-rose-100/90 leading-relaxed">
          <strong className="text-rose-300">Análise de comprovante · imagem/PDF:</strong>{" "}
          quando o cliente envia print, foto ou PDF, a Isabela extrai valor, data e destinatário
          do documento. Regras de aceite: <strong>valor ≥ boleto em aberto</strong>,{" "}
          <strong>data recente</strong> e <strong>destinatário compatível</strong> com a K2 Network.
          Se qualquer campo estiver ilegível, adulterado, com valor divergente, data antiga ou
          algo que gere <strong>dúvida razoável</strong>, a IA <strong>não libera</strong> o
          desbloqueio: registra a suspeita e <strong>encaminha para atendimento humano</strong>{" "}
          com o anexo preservado. Todo o fluxo de desbloqueio (Confiança + Especial + análise de
          comprovante) <strong>acontece antes</strong> do direcionamento para a fila humana — a
          fila só recebe casos que a IA não consegue resolver sozinha.
        </div>

        <div className="mt-2 rounded-md border border-sky-500/30 bg-sky-500/5 p-3 text-[13px] text-sky-100/90 leading-relaxed">
          <strong className="text-sky-300">Confirmação pós-desbloqueio:</strong>{" "}
          sempre que a Isabela executa um desbloqueio (Confiança ou Especial), ela{" "}
          <strong>volta ao cliente em seguida</strong> para validar se a{" "}
          <strong>conexão voltou a navegar</strong>. Se o cliente confirmar, agradece e encerra.
          Se disser que continua sem internet, a IA <strong>escala para o atendimento humano</strong>{" "}
          para investigação técnica — evita deixar o cliente na mão após promessa de religue.
        </div>

        <div className="mt-2 rounded-md border border-indigo-500/30 bg-indigo-500/5 p-3 text-[13px] text-indigo-100/90 leading-relaxed">
          <strong className="text-indigo-300">Acompanhamento gerencial · relatório a cada 30 min:</strong>{" "}
          durante os primeiros dias em produção, a função{" "}
          <code className="font-mono">k2cob-unlock-report</code> envia um resumo a cada 30
          minutos, via WhatsApp, para <strong>Edson, Janiel, Cleyton e Danilo</strong>{" "}
          (mesmo grupo que recebe os relatórios de renovação). O resumo traz total de
          desbloqueios de Confiança, Especiais, tentativas bloqueadas pelo IXC (benefício já
          usado), comprovantes recusados / escalados e taxa de retorno da conexão confirmada
          pelo cliente. Eventos são persistidos em{" "}
          <code className="font-mono">k2cob_unlock_events</code> para auditoria histórica.
        </div>


      </DialogContent>
    </Dialog>
  );
}


