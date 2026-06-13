// Probe IXC PIX/boleto endpoints — temporary debug helper.
// Modos:
//   1) endpoint único: { tituloId, endpoint }
//   2) varredura de "geradores" + re-consulta get_pix:
//      { tituloId, chain: true }
//      → testa vários endpoints de impressão/2ª via e, após cada um,
//        re-chama get_pix para descobrir qual ação faz aparecer o EMV.
import "https://deno.land/x/xhr@0.1.0/mod.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";

async function ixcPost(token: string, endpoint: string, payload: Record<string, string>, listar = false) {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${btoa(token)}`,
  };
  if (listar) headers["ixcsoft"] = "listar";
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) params.append(k, v);
  const res = await fetch(`${IXC_BASE_URL}/${endpoint}`, {
    method: "POST",
    headers,
    body: params.toString(),
  });
  const text = await res.text();
  return { status: res.status, body: text.slice(0, 800) };
}

// Endpoints candidatos que podem TRIGGAR a geração/vínculo da cobrança PIX
// no PSP (Efí/Gerencianet) quando chamados para um título.
const TRIGGER_ENDPOINTS = [
  "imprime_boleto",
  "imprime_segunda_via",
  "imprime_carne",
  "fn_areceber_imprime",
  "boleto_print",
  "boleto",
  "boleto_2via",
  "2via_boleto",
  "segunda_via",
  "imprimir_boleto",
  "imprimir_2via",
  "gera_boleto",
  "gerar_boleto",
  "fn_areceber_emite",
  "emite_boleto",
  "fn_imprime_boleto",
  "fn_imprime_2via",
  "gera_link_pagamento",
  "link_pagamento",
  "carteira_cobranca",
  "fn_areceber_gera_pix",
  "fn_areceber_pix",
  "pix_gerar",
  "novo_pix",
  "gerar_pix",
];

async function tryGetPix(token: string, tituloId: string) {
  return ixcPost(token, "get_pix", { id: tituloId });
}

function bodyHasEmv(body: string): boolean {
  return /000201[0-9A-Za-z]/.test(body) && body.length > 80;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const token = Deno.env.get("DEVLEM1_API_TOKEN") || "";
  const { tituloId, endpoint, chain } = await req.json().catch(() => ({}));
  const id = String(tituloId ?? "");
  if (!id) {
    return new Response(JSON.stringify({ error: "missing tituloId" }), {
      status: 400, headers: { ...corsHeaders, "content-type": "application/json" },
    });
  }

  // Modo CHAIN: para cada candidate, chama-o e em seguida re-consulta get_pix.
  if (chain) {
    const baseline = await tryGetPix(token, id);
    const results: any[] = [{
      step: "baseline_get_pix",
      ...baseline,
      hasEmv: bodyHasEmv(baseline.body),
    }];
    for (const ep of TRIGGER_ENDPOINTS) {
      const call = await ixcPost(token, ep, { id });
      const recheck = await tryGetPix(token, id);
      results.push({
        endpoint: ep,
        trigger_status: call.status,
        trigger_body: call.body.slice(0, 200),
        recheck_body: recheck.body.slice(0, 200),
        recheck_hasEmv: bodyHasEmv(recheck.body),
        unlocked: !bodyHasEmv(baseline.body) && bodyHasEmv(recheck.body),
      });
      if (bodyHasEmv(recheck.body)) {
        // achou! para de gastar chamadas
        return new Response(
          JSON.stringify({ ok: true, found_trigger: ep, results }, null, 2),
          { headers: { ...corsHeaders, "content-type": "application/json" } },
        );
      }
    }
    return new Response(
      JSON.stringify({ ok: false, message: "nenhum trigger gerou PIX", results }, null, 2),
      { headers: { ...corsHeaders, "content-type": "application/json" } },
    );
  }

  // Modo único / lista padrão
  const endpoints = endpoint ? [endpoint] : [
    "get_pix",
    ...TRIGGER_ENDPOINTS,
  ];
  const results: Record<string, any> = {};
  for (const ep of endpoints) {
    try {
      const payload = ep === "fn_areceber"
        ? { qtype: "fn_areceber.id", query: id, oper: "=", page: "1", rp: "1" }
        : { id };
      const listar = ep === "fn_areceber";
      results[ep] = await ixcPost(token, ep, payload, listar);
    } catch (e) {
      results[ep] = { error: (e as Error).message };
    }
  }
  return new Response(JSON.stringify(results, null, 2), {
    headers: { ...corsHeaders, "content-type": "application/json" },
  });
});
