const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const token = Deno.env.get("WHATSAPP_ACCESS_TOKEN")!;
  const waba = Deno.env.get("WHATSAPP_BUSINESS_ACCOUNT_ID")!;
  const names = ["retencaofinalespecial1", "retencaofinalespecial3", "retencaofinalespecial22"];
  const out: any = {};
  for (const n of names) {
    const url = `https://graph.facebook.com/v21.0/${waba}/message_templates?name=${n}&fields=name,status,language,components`;
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    out[n] = await r.json();
  }
  return new Response(JSON.stringify(out, null, 2), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
