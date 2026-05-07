const Privacy = () => {
  return (
    <main className="min-h-screen bg-background text-foreground py-12 px-4">
      <article className="mx-auto max-w-3xl prose prose-invert">
        <h1 className="text-3xl font-bold mb-2">Política de Privacidade</h1>
        <p className="text-sm text-muted-foreground mb-8">
          Última atualização: 07 de maio de 2026
        </p>

        <section className="space-y-6 leading-relaxed">
          <p>
            A <strong>K2 Network</strong> ("K2", "nós") respeita a sua privacidade e está
            comprometida com a proteção dos dados pessoais tratados em seus serviços,
            em conformidade com a Lei Geral de Proteção de Dados (Lei nº 13.709/2018 - LGPD).
          </p>

          <h2 className="text-xl font-semibold mt-8">1. Dados que coletamos</h2>
          <p>
            Coletamos informações que você nos fornece diretamente ao interagir
            conosco pelos nossos canais, incluindo WhatsApp Business:
          </p>
          <ul className="list-disc pl-6 space-y-1">
            <li>Nome e número de telefone (WhatsApp);</li>
            <li>Mensagens trocadas em nossos canais de atendimento;</li>
            <li>Informações comerciais (interesse em planos e serviços);</li>
            <li>Dados de identificação fornecidos voluntariamente.</li>
          </ul>

          <h2 className="text-xl font-semibold mt-8">2. Finalidade do tratamento</h2>
          <p>Utilizamos os dados para:</p>
          <ul className="list-disc pl-6 space-y-1">
            <li>Atender solicitações de informação, suporte e contratação;</li>
            <li>Enviar materiais comerciais, propostas e comunicações de relacionamento;</li>
            <li>Melhorar nossos produtos, serviços e atendimento;</li>
            <li>Cumprir obrigações legais e regulatórias.</li>
          </ul>

          <h2 className="text-xl font-semibold mt-8">3. Uso do WhatsApp Business</h2>
          <p>
            Utilizamos a API oficial do WhatsApp Business (Meta Platforms, Inc.) para
            comunicação com clientes e leads. As mensagens trocadas são processadas
            de acordo com os termos da Meta e com esta política. Você pode encerrar
            o contato a qualquer momento respondendo "SAIR" ou solicitando o
            descadastramento.
          </p>

          <h2 className="text-xl font-semibold mt-8">4. Compartilhamento</h2>
          <p>
            Não vendemos seus dados. Compartilhamos informações apenas com:
          </p>
          <ul className="list-disc pl-6 space-y-1">
            <li>Provedores de infraestrutura (Meta/WhatsApp, hospedagem em nuvem);</li>
            <li>Autoridades públicas, quando exigido por lei.</li>
          </ul>

          <h2 className="text-xl font-semibold mt-8">5. Seus direitos (LGPD)</h2>
          <p>
            Você pode, a qualquer momento, solicitar: confirmação do tratamento,
            acesso, correção, anonimização, portabilidade, eliminação dos dados
            ou revogação do consentimento.
          </p>

          <h2 className="text-xl font-semibold mt-8">6. Segurança</h2>
          <p>
            Adotamos medidas técnicas e organizacionais para proteger seus dados
            contra acesso não autorizado, perda ou alteração indevida.
          </p>

          <h2 className="text-xl font-semibold mt-8">7. Retenção</h2>
          <p>
            Mantemos os dados pelo tempo necessário para cumprir as finalidades
            descritas e obrigações legais aplicáveis.
          </p>

          <h2 className="text-xl font-semibold mt-8">8. Contato do Encarregado (DPO)</h2>
          <p>
            Para exercer seus direitos ou tirar dúvidas sobre esta política,
            entre em contato pelo e-mail: <strong>privacidade@k2network.com.br</strong>
          </p>

          <h2 className="text-xl font-semibold mt-8">9. Alterações</h2>
          <p>
            Esta política pode ser atualizada periodicamente. A versão vigente
            estará sempre disponível nesta página.
          </p>
        </section>
      </article>
    </main>
  );
};

export default Privacy;
