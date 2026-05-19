import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const USER_AGENT = "k2-intranet-nap-geocoder/1.0 (contato@k2telecom.com.br)";
const BATCH_SIZE = 50;
const DELAY_MS = 1100;

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

// Extrai logradouro do campo endereco do IXC.
// Ex: "Rua Beija-Flor, 08 — Alvarenga, São Bernardo do Campo" -> "Rua Beija-Flor"
// Remove também sufixos entre parênteses (ex: "(Vl S Pedro)") que confundem o Nominatim.
function extrairLogradouro(endereco: string | null): string | null {
  if (!endereco) return null;
  const limpo = endereco.replace(/—/g, "-").trim();
  let primeiro = limpo.split(/[,-]/)[0]?.trim();
  if (!primeiro) return null;
  primeiro = primeiro.replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
  if (primeiro.length < 3) return null;
  return primeiro;
}

async function geocodificar(logradouro: string): Promise<{ lat: number; lng: number } | null> {
  const url = new URL(NOMINATIM_URL);
  url.searchParams.set("format", "json");
  url.searchParams.set("street", logradouro);
  url.searchParams.set("city", "São Bernardo do Campo");
  url.searchParams.set("state", "SP");
  url.searchParams.set("country", "Brasil");
  url.searchParams.set("limit", "1");

  const res = await fetch(url.toString(), {
    headers: { "User-Agent": USER_AGENT, "Accept-Language": "pt-BR" },
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (!Array.isArray(data) || data.length === 0) return null;
  const first = data[0];
  const lat = parseFloat(first.lat);
  const lng = parseFloat(first.lon);
  if (Number.isNaN(lat) || Number.isNaN(lng)) return null;
  return { lat, lng };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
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
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const userId = claims.claims.sub as string;

    const admin = createClient(supabaseUrl, service);

    const { data: isAdmin } = await admin.rpc("has_role", {
      _user_id: userId,
      _role: "admin",
    });
    if (!isAdmin) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Buscar lote de NAPs ainda não geocodificadas
    const { data: jaFeitos } = await admin
      .from("nap_geocode")
      .select("prefixo_nap");
    const feitosSet = new Set((jaFeitos || []).map((r: any) => r.prefixo_nap));

    const { data: clientes, error: cliErr } = await admin
      .from("clientes_ixc")
      .select("prefixo_nap, endereco, id_cliente")
      .eq("status_internet", "A")
      .not("prefixo_nap", "is", null)
      .neq("prefixo_nap", "")
      .order("prefixo_nap", { ascending: true })
      .order("id_cliente", { ascending: true })
      .limit(20000);
    if (cliErr) throw cliErr;

    // DISTINCT ON prefixo_nap (primeiro da ordenação)
    const lote: { prefixo_nap: string; endereco: string }[] = [];
    const vistos = new Set<string>();
    for (const c of clientes || []) {
      const p = c.prefixo_nap;
      if (!p || vistos.has(p) || feitosSet.has(p)) continue;
      vistos.add(p);
      lote.push({ prefixo_nap: p, endereco: c.endereco || "" });
      if (lote.length >= BATCH_SIZE) break;
    }

    // Total restante = NAPs distintas ativas - já feitas
    const todosPrefixos = new Set<string>();
    for (const c of clientes || []) if (c.prefixo_nap) todosPrefixos.add(c.prefixo_nap);
    const totalRestanteAntes = [...todosPrefixos].filter((p) => !feitosSet.has(p)).length;

    let geocodificados = 0;
    let semResultado = 0;

    for (const item of lote) {
      const logradouro = extrairLogradouro(item.endereco);
      let coord: { lat: number; lng: number } | null = null;
      let enderecoUsado = "";

      if (logradouro) {
        enderecoUsado = `${logradouro}, São Bernardo do Campo, SP, Brasil`;
        try {
          coord = await geocodificar(logradouro);
        } catch (_e) {
          coord = null;
        }
      }

      await admin.from("nap_geocode").upsert({
        prefixo_nap: item.prefixo_nap,
        latitude: coord?.lat ?? null,
        longitude: coord?.lng ?? null,
        endereco_usado: enderecoUsado || item.endereco,
        fonte: "nominatim",
        geocodificado_em: new Date().toISOString(),
      });

      if (coord) geocodificados++;
      else semResultado++;

      await sleep(DELAY_MS);
    }

    return new Response(
      JSON.stringify({
        processados: lote.length,
        geocodificados,
        sem_resultado: semResultado,
        total_restante: Math.max(0, totalRestanteAntes - lote.length),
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
