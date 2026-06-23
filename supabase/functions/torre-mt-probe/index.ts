// Probe Mobiltracker endpoints to discover trail history path
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const KEY = Deno.env.get("MOBILTRACKER_API_KEY")!;
const ID = "527331";
const DAY = new Date().toISOString().slice(0, 10);
const DAY2 = "2026-06-22";
const paths = [
  `/trackers/${ID}/last-location?count=200`,
  `/trackers/${ID}/last-location?limit=200`,
  `/trackers/${ID}/last-location?n=200`,
  `/trackers/${ID}/last-location?start=${DAY2}&end=${DAY}`,
  `/tracker-day-summary?start=${DAY2}&end=${DAY}`,
  `/tracker-locations?trackerId=${ID}&start=${DAY2}&end=${DAY}`,
  `/tracker-events?trackerId=${ID}&start=${DAY2}&end=${DAY}`,
  `/trackers/${ID}/events?start=${DAY2}&end=${DAY}`,
  `/trackers/${ID}/alerts?start=${DAY2}&end=${DAY}`,
  `/events?trackerId=${ID}&start=${DAY2}&end=${DAY}`,
  `/alerts?trackerId=${ID}&start=${DAY2}&end=${DAY}`,
  `/trackers/${ID}/ignition?start=${DAY2}&end=${DAY}`,
  `/trackers/${ID}/stops?start=${DAY2}&end=${DAY}`,
  `/tracker-stops?trackerId=${ID}&start=${DAY2}&end=${DAY}`,
  `/tracker-trips?trackerId=${ID}&start=${DAY2}&end=${DAY}`,
  `/trackers/${ID}/trips?start=${DAY2}&end=${DAY}`,
  `/`,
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
      out.push({ path: p, status: r.status, sample: text.slice(0, 200) });
    } catch (e) {
      out.push({ path: p, error: (e as Error).message });
    }
  }
  return new Response(JSON.stringify(out, null, 2), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
