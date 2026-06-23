// Probe Mobiltracker endpoints to discover trail history path
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const KEY = Deno.env.get("MOBILTRACKER_API_KEY")!;
const ID = "527331";
const DAY = new Date().toISOString().slice(0, 10);
const paths = [
  `/trackers/${ID}/last-location`,
  `/tracker-day-summary?start=${DAY}&end=${DAY}`,
  `/tracker-day-summary?start=${DAY}&end=${DAY}&trackerId=${ID}`,
  `/tracker-location-history?trackerId=${ID}&start=${DAY}&end=${DAY}`,
  `/trackers/${ID}/location-history?start=${DAY}&end=${DAY}`,
  `/trackers/${ID}/locations-history?start=${DAY}&end=${DAY}`,
  `/tracker-locations-history?trackerId=${ID}&start=${DAY}&end=${DAY}`,
  `/location-history?trackerId=${ID}&start=${DAY}&end=${DAY}`,
  `/historico?trackerId=${ID}&start=${DAY}&end=${DAY}`,
  `/historico-localizacao?trackerId=${ID}&start=${DAY}&end=${DAY}`,
  `/tracker-historic?trackerId=${ID}&start=${DAY}&end=${DAY}`,
  `/tracker-historico?trackerId=${ID}&start=${DAY}&end=${DAY}`,
  `/trackers/${ID}/historic?start=${DAY}&end=${DAY}`,
  `/trackers/${ID}/historico?start=${DAY}&end=${DAY}`,
  `/tracker-locations?trackerId=${ID}&startDate=${DAY}T00:00:00&endDate=${DAY}T23:59:59`,
  `/tracker-day-locations?trackerId=${ID}&day=${DAY}`,
  `/tracker-day-route?trackerId=${ID}&day=${DAY}`,
  `/tracker-day-route?start=${DAY}&end=${DAY}&trackerId=${ID}`,
  `/tracker-route?start=${DAY}&end=${DAY}&trackerId=${ID}`,
  `/tracker-day-positions?trackerId=${ID}&day=${DAY}`,
  `/trackers/${ID}`,
  `/trackers`,
  `/swagger`,
  `/swagger.json`,
  `/openapi.json`,
  `/api-docs`,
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
