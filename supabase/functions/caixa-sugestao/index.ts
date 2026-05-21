// Sugere até 3 caixas NAP alternativas próximas com capacidade disponível.
// Restrito durante desenvolvimento ao usuário edson@k2network.com.br.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const ALLOWED_EMAIL = "edson@k2network.com.br";
const RAIO_KM_DEFAULT = 3; // 3 km temporariamente para depuração
const MAX_SUGESTOES = 3;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;

    // ---- Auth ----
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace("Bearer ", "");
    const userClient = createClient(SUPABASE_URL, ANON);
    const { data: { user }, error: authError } = await userClient.auth.getUser(token);
    if (authError || !user || String(user.email || "").toLowerCase() !== ALLOWED_EMAIL) {
      return new Response(
        JSON.stringify({ erro: "Usuário não autorizado", detalhe: authError?.message ?? "e-mail não permitido" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // ---- Input ----
    const body = await req.json().catch(() => ({}));
    const idCliente = body?.id_cliente ? Number(body.id_cliente) : null;
    const caixaExcluir = body?.caixa_excluir ? Number(body.caixa_excluir) : null;
    const raioMetrosInput = body?.raio_metros ? Number(body.raio_metros) : null;
    const RAIO_KM = raioMetrosInput && Number.isFinite(raioMetrosInput) && raioMetrosInput > 0
      ? raioMetrosInput / 1000
      : RAIO_KM_DEFAULT;
    if (!idCliente || !Number.isFinite(idCliente)) {
      return new Response(JSON.stringify({ erro: "id_cliente inválido" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    console.log("[caixa-sugestao] INICIO", { id_cliente: idCliente, caixa_excluir: caixaExcluir, raio_km: RAIO_KM });

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

    // ---- Coordenadas do cliente ----
    const { data: geo, error: geoErr } = await admin
      .from("clientes_geolocalizacao")
      .select("latitude, longitude, endereco_completo, geocodificacao_status")
      .eq("id_cliente", idCliente)
      .maybeSingle();

    console.log("[caixa-sugestao] cliente/geo", {
      id_cliente: idCliente,
      geo_error: geoErr?.message,
      geo: geo ? {
        latitude: geo.latitude,
        longitude: geo.longitude,
        status: geo.geocodificacao_status,
        endereco: geo.endereco_completo,
      } : null,
    });

    if (!geo || !geo.latitude || !geo.longitude) {
      const fallback = await sugerirPorEndereco(admin, idCliente);
      return new Response(JSON.stringify({
        sugestoes: fallback.sugestoes,
        total_proximas: fallback.sugestoes.length,
        motivo: fallback.sugestoes.length ? "FALLBACK_ENDERECO" : (fallback.motivo || "CLIENTE_SEM_GEO"),
        detalhe: fallback.detalhe,
        id_cliente: idCliente,
        endereco_cliente: fallback.endereco_cliente,
        via: "endereco",
      }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ---- Caixas próximas ----
    console.log("[caixa-sugestao] busca caixas proximas", {
      id_cliente: idCliente,
      latitude: geo.latitude,
      longitude: geo.longitude,
      raio_km: RAIO_KM,
    });

    const { data: proximas, error: rpcErr } = await admin.rpc("caixas_proximas", {
      p_lat: Number(geo.latitude),
      p_lng: Number(geo.longitude),
      p_raio_km: RAIO_KM,
      p_excluir: caixaExcluir,
    });

    if (rpcErr) {
      console.error("[caixa-sugestao] erro busca caixas", { id_cliente: idCliente, error: rpcErr });
      return new Response(JSON.stringify({
        erro: "ERRO_BUSCA_CAIXAS",
        detalhe: rpcErr.message ?? String(rpcErr),
      }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const listaProximas: any[] = Array.isArray(proximas) ? proximas : [];
    const totalBruto = listaProximas.length;
    console.log("[caixa-sugestao] caixas encontradas (bruto)", { id_cliente: idCliente, totalBruto });

    const raioMetros = RAIO_KM * 1000;

    if (totalBruto === 0) {
      return new Response(JSON.stringify({
        sugestoes: [],
        total_proximas: 0,
        motivo: "SEM_CAIXAS_NO_RAIO",
        raio_metros: raioMetros,
        cliente_lat: Number(geo.latitude),
        cliente_lng: Number(geo.longitude),
        endereco_completo: geo.endereco_completo,
      }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ---- Para cada caixa próxima, consulta ocupação via caixa-ocupacao ----
    const ocupacaoUrl = `${SUPABASE_URL}/functions/v1/caixa-ocupacao`;
    const sugestoesRaw: any[] = [];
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
      for (const it of results) if (it) sugestoesRaw.push(it);
    }

    const filtradas = sugestoesRaw
      .sort((a, b) => (a.caixa.distancia_km ?? 0) - (b.caixa.distancia_km ?? 0))
      .slice(0, MAX_SUGESTOES)
      .map((s) => ({
        numero_caixa: s.caixa.numero_caixa,
        localizacao: s.caixa.localizacao,
        capacidade_portas: s.caixa.capacidade_portas,
        distancia_km: Math.round((s.caixa.distancia_km ?? 0) * 1000) / 1000,
        clientes_ativos: s.ocupacao?.clientes_ativos,
        percentual: s.ocupacao?.percentual,
        status: s.ocupacao?.status,
      }));


    console.log("[caixa-sugestao] filtros aplicados", {
      id_cliente: idCliente,
      totalBruto,
      totalAnalisadas: sugestoesRaw.length,
      totalAposFiltros: filtradas.length,
    });

    if (filtradas.length === 0) {
      return new Response(JSON.stringify({
        sugestoes: [],
        total_proximas: 0,
        motivo: "TODAS_FILTRADAS",
        total_bruto: totalBruto,
        total_analisadas: sugestoesRaw.length,
        raio_metros: raioMetros,
        cliente_lat: Number(geo.latitude),
        cliente_lng: Number(geo.longitude),
        endereco_completo: geo.endereco_completo,
      }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({
      sugestoes: filtradas,
      total_proximas: listaProximas.length,
      total_analisadas: sugestoesRaw.length,
      total_bruto: totalBruto,
      raio_metros: raioMetros,
      cliente_lat: Number(geo.latitude),
      cliente_lng: Number(geo.longitude),
      endereco_completo: geo.endereco_completo,
    }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("[caixa-sugestao]", e);
    return new Response(JSON.stringify({ erro: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
