// Projeção de faturamento do mês atual usando Lovable AI Gateway.
// Esta função é INDEPENDENTE do filtro de período do dashboard:
// recebe sempre uma base fixa (últimos 6 meses fechados + mês atual + âncora "mês passado até o mesmo dia").

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface MesHist {
  label: string;
  totalRecebido: number;
  diasNoMes: number;
}

interface Body {
  historico: MesHist[]; // meses fechados (sem o mês atual), em ordem cronológica
  mesAtual: {
    label: string;
    recebidoAteAgora: number;
    diaAtual: number;
    diasNoMes: number;
  };
  mesPassado?: {
    label: string;
    totalRecebido: number;
    recebidoAteMesmoDia: number;
    diaAnchor: number;
    diasNoMes: number;
  };
}

const fmt = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const apiKey = Deno.env.get("LOVABLE_API_KEY");
    if (!apiKey) {
      return new Response(JSON.stringify({ error: "LOVABLE_API_KEY ausente" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = (await req.json()) as Body;
    if (!body?.historico?.length || !body?.mesAtual) {
      return new Response(JSON.stringify({ error: "payload inválido" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ========= MÉTRICAS DETERMINÍSTICAS PARA ANCORAR A IA =========
    const hist = body.historico;
    const ultimos3 = hist.slice(-3);
    const media3 = ultimos3.reduce((s, m) => s + m.totalRecebido, 0) / ultimos3.length;
    const media6 = hist.reduce((s, m) => s + m.totalRecebido, 0) / hist.length;

    // Tendência (mês mais recente vs média 3 meses anteriores quando disponível)
    const ultimo = hist[hist.length - 1];
    const anteriores = hist.slice(-4, -1);
    const mediaAnteriores =
      anteriores.length > 0
        ? anteriores.reduce((s, m) => s + m.totalRecebido, 0) / anteriores.length
        : ultimo?.totalRecebido ?? 0;
    const tendenciaPct = mediaAnteriores > 0
      ? ((ultimo.totalRecebido - mediaAnteriores) / mediaAnteriores) * 100
      : 0;

    // "Inadimplência carryover": diferença média entre o que entrou no mês e a média.
    // Aproxima o que costuma "atrasar e cair no mês seguinte".
    const desviosPositivos = hist
      .map((m) => m.totalRecebido - media6)
      .filter((d) => d > 0);
    const carryoverEstimado =
      desviosPositivos.length > 0
        ? desviosPositivos.reduce((s, d) => s + d, 0) / desviosPositivos.length
        : 0;

    // Projeção por ritmo do mês passado (âncora principal)
    let projecaoPorRitmoMesPassado: number | null = null;
    let ritmoVsMesPassadoPct: number | null = null;
    if (body.mesPassado && body.mesPassado.recebidoAteMesmoDia > 0) {
      const fator =
        body.mesAtual.recebidoAteAgora / body.mesPassado.recebidoAteMesmoDia;
      ritmoVsMesPassadoPct = (fator - 1) * 100;
      projecaoPorRitmoMesPassado = body.mesPassado.totalRecebido * fator;
    }

    // Projeção linear pelo ritmo diário do próprio mês (sanity check)
    const projecaoLinear =
      body.mesAtual.diaAtual > 0
        ? (body.mesAtual.recebidoAteAgora / body.mesAtual.diaAtual) *
          body.mesAtual.diasNoMes
        : 0;

    // ========= PROMPT =========
    const histTxt = hist
      .map((m) => `- ${m.label}: ${fmt(m.totalRecebido)} (${m.diasNoMes} dias)`)
      .join("\n");

    const ancoragem = body.mesPassado
      ? `
ÂNCORA — MÊS PASSADO (${body.mesPassado.label}):
- Total fechado: ${fmt(body.mesPassado.totalRecebido)} em ${body.mesPassado.diasNoMes} dias.
- Recebido até o dia ${body.mesPassado.diaAnchor} (mesmo dia útil que hoje): ${fmt(body.mesPassado.recebidoAteMesmoDia)}.
- Mês atual recebido até dia ${body.mesAtual.diaAtual}: ${fmt(body.mesAtual.recebidoAteAgora)}.
- Ritmo atual vs mês passado no mesmo dia: ${ritmoVsMesPassadoPct !== null ? ritmoVsMesPassadoPct.toFixed(1) + "%" : "n/d"}.
- Projeção por ritmo (mês passado × fator): ${projecaoPorRitmoMesPassado !== null ? fmt(projecaoPorRitmoMesPassado) : "n/d"}.`
      : "";

    const userPrompt = `Você é analista financeiro de um provedor de internet. Projete o faturamento bruto recebido do mês atual.

REGRAS:
1. A projeção precisa ser ESTÁVEL e baseada em fundamentos — não pode oscilar a cada execução.
2. Pondere principalmente a comparação "mês passado até o mesmo dia × hoje" (âncora de ritmo).
3. Considere a tendência dos últimos 3 meses fechados vs. os 3 anteriores.
4. Considere a inadimplência que costuma cair no mês seguinte (carryover) — boletos atrasam ~5-10 dias e entram no mês posterior, então o que cai depois do dia 25 muitas vezes vem do mês anterior.
5. Ajuste pela quantidade de dias do mês atual vs meses comparados.
6. Não exagere para cima nem para baixo — fique entre o piso (média 3m × 0,9) e o teto (melhor mês recente × 1,1), salvo justificativa forte.

HISTÓRICO DE MESES FECHADOS (cronológico):
${histTxt}

MÉTRICAS CALCULADAS:
- Média últimos 3 meses fechados: ${fmt(media3)}
- Média últimos 6 meses fechados: ${fmt(media6)}
- Tendência últimos 3m vs anteriores: ${tendenciaPct.toFixed(1)}%
- Carryover médio (inadimplência que entra no mês seguinte): ${fmt(carryoverEstimado)}
- Projeção linear simples (ritmo diário do mês × dias do mês): ${fmt(projecaoLinear)}
${ancoragem}

MÊS ATUAL (${body.mesAtual.label}):
- Recebido até agora: ${fmt(body.mesAtual.recebidoAteAgora)}
- Dia ${body.mesAtual.diaAtual} de ${body.mesAtual.diasNoMes} (${((body.mesAtual.diaAtual / body.mesAtual.diasNoMes) * 100).toFixed(1)}% decorrido)

Retorne APENAS um JSON válido:
{
  "projecao": <numero inteiro em reais>,
  "minimo": <numero>,
  "maximo": <numero>,
  "confianca": "alta" | "media" | "baixa",
  "explicacao": "<2 parágrafos curtos em pt-BR explicando: (1) qual peso você deu para a âncora 'mês passado mesmo dia' vs média histórica vs tendência; (2) como o carryover de inadimplência foi considerado. Cite números concretos.>"
}`;

    const aiRes = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [
          {
            role: "system",
            content:
              "Você é um analista financeiro objetivo e conservador. Responde sempre em JSON válido conforme solicitado, sem texto extra. Nunca extrapola além dos limites razoáveis indicados.",
          },
          { role: "user", content: userPrompt },
        ],
        response_format: { type: "json_object" },
        temperature: 0.2,
      }),
    });

    if (!aiRes.ok) {
      const txt = await aiRes.text();
      return new Response(JSON.stringify({ error: "AI gateway error", detail: txt }), {
        status: aiRes.status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const aiData = await aiRes.json();
    const content = aiData?.choices?.[0]?.message?.content ?? "{}";
    let parsed: Record<string, unknown> = {};
    try {
      parsed = typeof content === "string" ? JSON.parse(content) : content;
    } catch {
      parsed = { raw: content };
    }

    // Sanity clamp: nunca permitir extrapolação absurda
    const piso = Math.min(media3, media6) * 0.85;
    const teto = Math.max(...hist.map((h) => h.totalRecebido), media3) * 1.15;
    const projNum = Number(parsed.projecao);
    if (Number.isFinite(projNum)) {
      parsed.projecao = Math.round(Math.max(piso, Math.min(teto, projNum)));
    }

    return new Response(JSON.stringify(parsed), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
