// Projeção de faturamento do mês atual usando Lovable AI Gateway
import { corsHeaders } from "https://esm.sh/@supabase/supabase-js@2.95.0/cors";

interface MesHist {
  label: string;
  totalRecebido: number;
  diasNoMes: number;
}

interface Body {
  historico: MesHist[]; // meses fechados (sem o mês atual)
  mesAtual: {
    label: string;
    recebidoAteAgora: number;
    diaAtual: number;
    diasNoMes: number;
  };
}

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

    const fmt = (n: number) =>
      n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });

    const histTxt = body.historico
      .map((m) => `- ${m.label}: ${fmt(m.totalRecebido)} (${m.diasNoMes} dias)`)
      .join("\n");

    const userPrompt = `Você é analista financeiro de um provedor de internet. Projete o faturamento bruto recebido do mês atual com base em:

HISTÓRICO DE MESES FECHADOS:
${histTxt}

MÊS ATUAL (${body.mesAtual.label}):
- Recebido até agora: ${fmt(body.mesAtual.recebidoAteAgora)}
- Dia atual: ${body.mesAtual.diaAtual} de ${body.mesAtual.diasNoMes}
- Percentual decorrido: ${((body.mesAtual.diaAtual / body.mesAtual.diasNoMes) * 100).toFixed(1)}%

Considere:
1. A média dos meses anteriores (peso maior nos mais recentes).
2. O ritmo de recebimento até agora vs o ritmo histórico.
3. A quantidade de dias do mês atual vs meses anteriores.
4. Tendência (crescimento ou queda) recente.

Retorne APENAS um JSON válido no formato:
{
  "projecao": <numero>,
  "minimo": <numero>,
  "maximo": <numero>,
  "confianca": "alta" | "media" | "baixa",
  "explicacao": "<texto curto explicando a metodologia, citando os números considerados, em pt-BR, em 1-2 parágrafos>"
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
              "Você é um analista financeiro objetivo. Sempre responde em JSON válido conforme solicitado, sem texto extra.",
          },
          { role: "user", content: userPrompt },
        ],
        response_format: { type: "json_object" },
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
    let parsed: any = {};
    try {
      parsed = typeof content === "string" ? JSON.parse(content) : content;
    } catch {
      parsed = { raw: content };
    }

    return new Response(JSON.stringify(parsed), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e?.message ?? e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
