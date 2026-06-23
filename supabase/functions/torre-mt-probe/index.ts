// Probe Mobiltracker endpoints to discover trail history path
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const KEY = Deno.env.get("MOBILTRACKER_API_KEY")!;
const ID = "527331";
const DAY = new Date().toISOString().slice(0, 10);
const paths = [
  `/trackers/${ID}/positions`,
  `/trackers/${ID}/locations`,
  `/trackers/${ID}/route`,
  `/trackers/${ID}/history`,
  `/trackers/${ID}/trail`,
  `/trackers/${ID}/last-locations`,
  `/trackers/${ID}/last-locations?count=50`,
  `/trackers/${ID}/last-locations?limit=50`,
  `/trackers/${ID}/locations?start=${DAY}&end=${DAY}`,
  `/trackers/${ID}/positions?start=${DAY}&end=${DAY}`,
  `/tracker-locations?trackerId=${ID}&start=${DAY}&end=${DAY}`,
  `/tracker-positions?trackerId=${ID}&start=${DAY}&end=${DAY}`,
  `/tracker-history?trackerId=${ID}&start=${DAY}&end=${DAY}`,
  `/tracker-route?trackerId=${ID}&start=${DAY}&end=${DAY}`,
  `/locations?trackerId=${ID}&start=${DAY}&end=${DAY}`,
  `/positions?trackerId=${ID}&start=${DAY}&end=${DAY}`,
  `/trackers/${ID}/day-locations?date=${DAY}`,
  `/tracker-day-locations?trackerId=${ID}&date=${DAY}`,
  `/trackers/${ID}/day-summary?start=${DAY}&end=${DAY}`,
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
