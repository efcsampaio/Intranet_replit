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

    console.log(`[DEVLEM1 Proxy] ${method} ${url}`);

    // Build form-urlencoded body for IXC API (it does NOT accept JSON)
    let fetchBody: string | undefined;
    const contentType = body
      ? "application/x-www-form-urlencoded"
      : "application/json";

    if (body && typeof body === "object") {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(body)) {
        params.append(key, String(value));
      }
      fetchBody = params.toString();
      console.log(`[DEVLEM1 Proxy] Body (form): ${fetchBody.substring(0, 300)}`);
    }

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
    console.log(`[DEVLEM1 Proxy] Response: ${response.status}`);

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
