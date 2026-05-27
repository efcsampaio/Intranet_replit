import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const USER_AGENT = "k2-intranet-nap-geocoder/2.0 (contato@k2telecom.com.br)";
const BATCH_SIZE = 25;
const DELAY_MS = 1100;
const TIME_BUDGET_MS = 120_000; // sai antes do timeout de 150s
// Bounding box do ABC paulista (SBC + Santo André + S.Caetano + Diadema + Mauá)
const VIEWBOX = "-46.75,-23.55,-46.30,-23.90";

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

// Limpa nome de rua: remove sufixos entre parênteses (ex: "(Vl S Pedro)") e espaços extras.
function limparRua(rua: string): string {
  return rua.replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
}

async function geocodificarEndereco(q: string): Promise<{ lat: number; lng: number } | null> {
  const url = new URL(NOMINATIM_URL);
  url.searchParams.set("q", q);
  url.searchParams.set("format", "json");
  url.searchParams.set("limit", "1");
  url.searchParams.set("countrycodes", "br");
  url.searchParams.set("viewbox", VIEWBOX);
  url.searchParams.set("bounded", "1");

  const res = await fetch(url.toString(), {
    headers: { "User-Agent": USER_AGENT, "Accept-Language": "pt-BR" },
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (!Array.isArray(data) || data.length === 0) return null;
  const lat = parseFloat(data[0].lat);
  const lng = parseFloat(data[0].lon);
  if (Number.isNaN(lat) || Number.isNaN(lng)) return null;
  return { lat, lng };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const authed = createClient(supabaseUrl, anon, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: claims, error: claimsErr } = await authed.auth.getClaims(
      authHeader.replace("Bearer ", "")
    );
    if (claimsErr || !claims?.claims) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const userId = claims.claims.sub as string;

    const admin = createClient(supabaseUrl, service);

    const { data: isAdmin } = await admin.rpc("has_role", { _user_id: userId, _role: "admin" });
    if (!isAdmin) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Lote de NAPs para geocodificar (com rua principal + número mediano)
    const { data: lote, error: loteErr } = await admin
      .rpc("get_naps_para_geocodificar", { p_limit: BATCH_SIZE });
    if (loteErr) throw loteErr;

    // Contagem de quanto sobra após este lote
    const { count: totalNaps } = await admin
      .from("nap_ruas")
      .select("prefixo_nap", { count: "exact", head: true });
    const { count: totalFeitas } = await admin
      .from("nap_geocode")
      .select("prefixo_nap", { count: "exact", head: true });
    const totalRestante = Math.max(0, (totalNaps ?? 0) - (totalFeitas ?? 0) - (lote?.length ?? 0));

    let comNumero = 0;
    let comFallback = 0;
    let semResultado = 0;

    const t0 = Date.now();
    let processados = 0;
    for (const row of (lote ?? []) as Array<{ prefixo_nap: string; rua: string; bairro: string | null; numero_mediano: number | null }>) {
      if (Date.now() - t0 > TIME_BUDGET_MS) break;
      processados++;
      const rua = limparRua(row.rua || "");
      const bairro = (row.bairro || "").trim();
      const numero = row.numero_mediano ?? 1;

      // Descobre a cidade real consultando um cliente da NAP (CTO_0 = Santo André, demais variam)
      const { data: cliRow } = await admin
        .from("clientes_ixc")
        .select("cidade")
        .eq("prefixo_nap", row.prefixo_nap)
        .not("cidade", "is", null)
        .limit(1)
        .maybeSingle();
      const cidade = (cliRow?.cidade || "São Bernardo do Campo").trim();

      const enderecoCompleto = `${rua}, ${numero}${bairro ? `, ${bairro}` : ""}, ${cidade}, SP, Brasil`;
      const enderecoFallback = `${rua}, ${cidade}, SP, Brasil`;

      let coord: { lat: number; lng: number } | null = null;
      let usado = enderecoCompleto;

      try { coord = await geocodificarEndereco(enderecoCompleto); } catch { coord = null; }

      if (!coord) {
        await sleep(DELAY_MS);
        try { coord = await geocodificarEndereco(enderecoFallback); } catch { coord = null; }
        if (coord) { usado = enderecoFallback; comFallback++; }
        else { semResultado++; }
      } else {
        comNumero++;
      }

      await admin.from("nap_geocode").upsert({
        prefixo_nap: row.prefixo_nap,
        latitude: coord?.lat ?? null,
        longitude: coord?.lng ?? null,
        endereco_usado: usado,
        fonte: "nominatim",
        geocodificado_em: new Date().toISOString(),
      });

      await sleep(DELAY_MS);
    }

    return new Response(
      JSON.stringify({
        processados,
        geocodificados_com_numero: comNumero,
        geocodificados_fallback: comFallback,
        sem_resultado: semResultado,
        total_restante: totalRestante,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
    );
  } catch (e) {
    return new Response(
      JSON.stringify({ error: (e as Error).message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
