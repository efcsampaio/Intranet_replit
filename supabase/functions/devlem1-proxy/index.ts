const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DEVLEM1_BASE_URL = "https://sistemak2.com.br/webservice/v1";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const apiToken = Deno.env.get("DEVLEM1_API_TOKEN");
  const tokenPreview = apiToken
    ? `${apiToken.substring(0, 6)}...${apiToken.substring(apiToken.length - 4)}`
    : "NÃO CONFIGURADO";
  console.log(`[DEVLEM1 Proxy] Token: ${tokenPreview}`);

  if (!apiToken) {
    return new Response(
      JSON.stringify({ error: "DEVLEM1_API_TOKEN not configured" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  try {
    const { endpoint, method = "POST", body, headers: extraHeaders = {} } = await req.json();

    if (!endpoint || typeof endpoint !== "string" || !endpoint.startsWith("/")) {
      return new Response(
        JSON.stringify({ error: "Invalid endpoint. Must start with /" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const url = `${DEVLEM1_BASE_URL}${endpoint}`;
    const authHeader = `Basic ${btoa(apiToken)}`;

    // Build form-urlencoded body for IXC API
    let fetchBody: string | undefined;
    const contentType = body
      ? "application/x-www-form-urlencoded"
      : "application/json";

    if (body && typeof body === "object") {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(body)) {
        const strValue = typeof value === "string" ? value : JSON.stringify(value);
        params.append(key, strValue);
      }
      fetchBody = params.toString();
      console.log(`[DEVLEM1 Proxy] Body serializado: ${fetchBody.substring(0, 500)}`);
    }

    console.log(`[DEVLEM1 Proxy] ${method} ${url}`);
    console.log(`[DEVLEM1 Proxy] Params enviados ao IXC: ${fetchBody}`);
    console.log(`[DEVLEM1 Proxy] Auth header: ${authHeader.substring(0, 20)}...`);
    console.log(`[DEVLEM1 Proxy] URL final: ${url}`);
    console.log(`[DEVLEM1 Proxy] Content-Type: ${contentType}`);

    const response = await fetch(url, {
      method,
      headers: {
        "Content-Type": contentType,
        Authorization: authHeader,
        ...extraHeaders,
      },
      body: fetchBody,
    });

    const data = await response.text();
    console.log(`[DEVLEM1 Proxy] Status: ${response.status}`);
    if (response.status !== 200) {
      console.error(`[DEVLEM1 Proxy] Resposta de erro COMPLETA: ${data.substring(0, 1000)}`);
    } else {
      console.log(`[DEVLEM1 Proxy] Resposta OK (200 chars): ${data.substring(0, 200)}`);
    }

    // Se falhou, tentar GET simples para diagnóstico
    if (response.status !== 200) {
      console.warn(`[DEVLEM1 Proxy] Tentando GET simples no endpoint para diagnóstico...`);
      const testGet = await fetch(url, {
        method: "GET",
        headers: { Authorization: authHeader },
      });
      const testData = await testGet.text();
      console.log(`[DEVLEM1 Proxy] GET simples status: ${testGet.status}`);
      console.log(`[DEVLEM1 Proxy] GET simples resposta: ${testData.substring(0, 300)}`);
    }

    return new Response(data, {
      status: response.status,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
      },
    });
  } catch (error: unknown) {
    console.error("[DEVLEM1 Proxy] Error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
