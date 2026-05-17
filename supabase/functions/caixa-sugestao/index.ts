// Sugere até 3 caixas NAP alternativas próximas com capacidade disponível.
// Restrito durante desenvolvimento ao usuário edson@k2network.com.br.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const ALLOWED_EMAIL = "edson@k2network.com.br";
const RAIO_KM = 2;
const MAX_SUGESTOES = 3;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;

    // ---- Auth ----
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const userClient = createClient(SUPABASE_URL, ANON, {
      global: { headers: { Authorization: authHeader } },
    });
    const token = authHeader.replace("Bearer ", "");
    const { data: claimsData, error: claimsErr } = await userClient.auth.getClaims(token);
    if (claimsErr || !claimsData?.claims) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const email = String(claimsData.claims.email || "").toLowerCase();
    if (email !== ALLOWED_EMAIL) {
      return new Response(JSON.stringify({ error: "Forbidden - feature em desenvolvimento" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ---- Input ----
    const body = await req.json().catch(() => ({}));
    const idCliente = body?.id_cliente ? Number(body.id_cliente) : null;
    const caixaExcluir = body?.caixa_excluir ? Number(body.caixa_excluir) : null;
    if (!idCliente || !Number.isFinite(idCliente)) {
      return new Response(JSON.stringify({ error: "id_cliente inválido" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

    // ---- Coordenadas do cliente ----
    const { data: geo } = await admin
      .from("clientes_geolocalizacao")
      .select("latitude, longitude, endereco_completo")
      .eq("id_cliente", idCliente)
      .maybeSingle();

    if (!geo?.latitude || !geo?.longitude) {
      return new Response(JSON.stringify({
        error: "Cliente sem geolocalização. Execute a geocodificação primeiro.",
      }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ---- Caixas próximas ----
    const { data: proximas, error: rpcErr } = await admin.rpc("caixas_proximas", {
      p_lat: Number(geo.latitude),
      p_lng: Number(geo.longitude),
      p_raio_km: RAIO_KM,
      p_excluir: caixaExcluir,
    });
    if (rpcErr) throw rpcErr;

    const listaProximas: any[] = Array.isArray(proximas) ? proximas : [];
    if (listaProximas.length === 0) {
      return new Response(JSON.stringify({ sugestoes: [], total_proximas: 0 }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ---- Para cada caixa próxima, consulta ocupação via caixa-ocupacao ----
    const ocupacaoUrl = `${SUPABASE_URL}/functions/v1/caixa-ocupacao`;
    const sugestoes: any[] = [];
    const CONCURRENCY = 4;

    for (let i = 0; i < listaProximas.length; i += CONCURRENCY) {
      const batch = listaProximas.slice(i, i + CONCURRENCY);
      const results = await Promise.all(batch.map(async (cx: any) => {
        try {
          const r = await fetch(ocupacaoUrl, {
            method: "POST",
            headers: {
              "Authorization": authHeader,
              "Content-Type": "application/json",
              "apikey": ANON,
            },
            body: JSON.stringify({ numero_caixa: cx.numero_caixa }),
          });
          if (!r.ok) return null;
          const ocup = await r.json();
          return { caixa: cx, ocupacao: ocup };
        } catch (e) {
          console.error("[caixa-sugestao] ocupacao erro", cx.numero_caixa, e);
          return null;
        }
      }));
      for (const it of results) if (it) sugestoes.push(it);
    }

    const filtradas = sugestoes
      .filter((s) => s.ocupacao?.status?.codigo && s.ocupacao.status.codigo !== "critico")
      .sort((a, b) => (a.caixa.distancia_km ?? 0) - (b.caixa.distancia_km ?? 0))
      .slice(0, MAX_SUGESTOES)
      .map((s) => ({
        numero_caixa: s.caixa.numero_caixa,
        localizacao: s.caixa.localizacao,
        capacidade_portas: s.caixa.capacidade_portas,
        distancia_km: Math.round((s.caixa.distancia_km ?? 0) * 1000) / 1000,
        clientes_ativos: s.ocupacao.clientes_ativos,
        percentual: s.ocupacao.percentual,
        status: s.ocupacao.status,
      }));

    return new Response(JSON.stringify({
      sugestoes: filtradas,
      total_proximas: listaProximas.length,
      total_analisadas: sugestoes.length,
    }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("[caixa-sugestao]", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
