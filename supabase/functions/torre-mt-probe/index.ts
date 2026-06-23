// Probe Mobiltracker endpoints to discover trail history path
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const KEY = Deno.env.get("MOBILTRACKER_API_KEY")!;
const ID = "527331";
const DAY = new Date().toISOString().slice(0, 10);
const paths = [
  `/tracker-day-summary?start=2026-06-22&end=2026-06-23`,
];
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const out: any[] = [];
  for (const p of paths) {
    try {
      const r = await fetch(`https://api.mobiltracker.com.br${p}`, {
        headers: { Authorization: `AuthDevice ${KEY}` },
      });
      const text = await r.text();
      out.push({ path: p, status: r.status, sample: text.slice(0, 8000) });
    } catch (e) {
      out.push({ path: p, error: (e as Error).message });
    }
  }
  return new Response(JSON.stringify(out, null, 2), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
