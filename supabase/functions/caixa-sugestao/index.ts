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

    // ---- 1) PRIORIDADE: match por endereço (rua + faixa de numeração) ----
    // A correspondência de rua/faixa em `naps` é mais confiável do que a
    // distância geográfica pura, pois uma caixa pode estar a 200m do cliente
    // mas atender outra rua. Só caímos no raio quando o endereço não casa.
    const enderecoMatch = await sugerirPorEndereco(admin, idCliente, { exigirFaixa: true });
    if (enderecoMatch.sugestoes.length > 0) {
      console.log("[caixa-sugestao] match por endereço", {
        id_cliente: idCliente,
        total: enderecoMatch.sugestoes.length,
        top_prefixo: enderecoMatch.sugestoes[0]?.prefixo_nap,
      });
      return new Response(JSON.stringify({
        sugestoes: enderecoMatch.sugestoes,
        total_proximas: enderecoMatch.sugestoes.length,
        motivo: "MATCH_ENDERECO",
        via: "endereco",
        endereco_cliente: enderecoMatch.endereco_cliente,
        id_cliente: idCliente,
      }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // ---- 2) Coordenadas do cliente (fallback por distância) ----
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
      // Sem geo e sem match de endereço estrito → tenta endereço sem exigir faixa
      const fallback = await sugerirPorEndereco(admin, idCliente, { exigirFaixa: false });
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

// ============ Fallback por endereço ============
function normalize(s: string | null | undefined): string {
  if (!s) return "";
  return s
    .toString()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b(rua|r|avenida|av|alameda|al|travessa|tv|estrada|est|rodovia|rod|praca|pca|largo|viela|servidao)\b\.?/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function sugerirPorEndereco(admin: any, idCliente: number, opts: { exigirFaixa?: boolean } = {}): Promise<{
  sugestoes: any[];
  motivo?: string;
  detalhe?: string;
  endereco_cliente?: any;
}> {
  const exigirFaixa = !!opts.exigirFaixa;
  const { data: cli, error: cliErr } = await admin
    .from("clientes_ixc")
    .select("endereco, numero, bairro, cidade, logradouro")
    .eq("id_cliente", idCliente)
    .maybeSingle();

  if (cliErr || !cli) {
    return { sugestoes: [], motivo: "CLIENTE_SEM_GEO", detalhe: "Cliente não encontrado em clientes_ixc." };
  }

  const ruaRaw = cli.logradouro || cli.endereco || "";
  const ruaNorm = normalize(ruaRaw);
  const bairroNorm = normalize(cli.bairro);
  const numCli = Number(String(cli.numero || "").replace(/\D/g, "")) || null;

  console.log("[caixa-sugestao] fallback endereço", { idCliente, ruaNorm, bairroNorm, numCli, exigirFaixa });

  if (!ruaNorm) {
    return {
      sugestoes: [],
      motivo: "CLIENTE_SEM_GEO",
      detalhe: "Cliente sem endereço/logradouro para fallback.",
      endereco_cliente: { rua: ruaRaw, numero: cli.numero, bairro: cli.bairro, cidade: cli.cidade },
    };
  }

  // Busca todas as naps (4k linhas) – ok para fallback ocasional
  const { data: naps, error: napsErr } = await admin
    .from("naps")
    .select("prefixo_nap, logradouro_base, bairro_base, num_min, num_max, logradouros, lat, lng, nome_exibido");

  if (napsErr || !naps) {
    return { sugestoes: [], motivo: "ERRO_NAPS", detalhe: napsErr?.message };
  }

  type Cand = { nap: any; score: number; distNum: number; dentroFaixa: boolean };
  const cands: Cand[] = [];
  for (const n of naps as any[]) {
    const ruasNap = [n.logradouro_base, ...(Array.isArray(n.logradouros) ? n.logradouros : [])]
      .filter(Boolean)
      .map((x) => normalize(x));
    // Match de rua mais rígido: exige igualdade exata após normalização
    // (evita "Ituá" casar com "Itumbiara" via includes).
    const matchRua = ruasNap.some((r) => r === ruaNorm);
    if (!matchRua) continue;

    const bNap = normalize(n.bairro_base);
    const matchBairro = bairroNorm && bNap && (bNap === bairroNorm || bNap.includes(bairroNorm) || bairroNorm.includes(bNap));

    let score = 100;
    if (matchBairro) score += 50;

    let distNum = 999999;
    let dentroFaixa = false;
    if (numCli != null && n.num_min != null && n.num_max != null) {
      if (numCli >= n.num_min && numCli <= n.num_max) {
        score += 200; // peso alto para faixa exata
        distNum = 0;
        dentroFaixa = true;
      } else {
        distNum = Math.min(Math.abs(numCli - n.num_min), Math.abs(numCli - n.num_max));
        score += Math.max(0, 60 - Math.min(60, distNum / 5));
      }
    }
    cands.push({ nap: n, score, distNum, dentroFaixa });
  }

  cands.sort((a, b) => b.score - a.score || a.distNum - b.distNum);

  // Se exigirFaixa: só aceita se o melhor candidato tem rua + (faixa exata
  // OU está a no máximo 50 números de distância) — evita ruído.
  let top = cands.slice(0, MAX_SUGESTOES);
  if (exigirFaixa) {
    top = top.filter((c) => c.dentroFaixa || c.distNum <= 50);
  }

  if (top.length === 0) {
    return {
      sugestoes: [],
      motivo: "FALLBACK_SEM_MATCH",
      detalhe: "Nenhuma NAP encontrada para o endereço informado.",
      endereco_cliente: { rua: ruaRaw, numero: cli.numero, bairro: cli.bairro, cidade: cli.cidade },
    };
  }

  // Tenta enriquecer com caixas_nap (numero_caixa/capacidade/localizacao)
  const prefixos = top.map((t) => String(t.nap.prefixo_nap));
  const { data: caixas } = await admin
    .from("caixas_nap")
    .select("numero_caixa, prefixo_login, capacidade_portas, localizacao")
    .in("prefixo_login", prefixos);
  const byPrefix: Record<string, any> = {};
  for (const c of (caixas || [])) byPrefix[String(c.prefixo_login)] = c;


  const sugestoes = top.map((t) => {
    const c = byPrefix[String(t.nap.prefixo_nap)];
    const numeroCaixa = c?.numero_caixa ?? (Number(t.nap.prefixo_nap) || t.nap.prefixo_nap);
    return {
      numero_caixa: numeroCaixa,
      prefixo_nap: t.nap.prefixo_nap,
      localizacao: c?.localizacao || `${t.nap.logradouro_base ?? ""} (${t.nap.bairro_base ?? ""})`,
      capacidade_portas: c?.capacidade_portas ?? null,
      distancia_km: null,
      via: "endereco",
      faixa: t.nap.num_min != null ? `${t.nap.num_min}-${t.nap.num_max}` : null,
      score: t.score,
    };
  });

  return {
    sugestoes,
    endereco_cliente: { rua: ruaRaw, numero: cli.numero, bairro: cli.bairro, cidade: cli.cidade },
  };
}
