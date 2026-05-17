// Geocodifica endereço do cliente (via IXC) usando OpenStreetMap Nominatim
// e salva em clientes_geolocalizacao.
// Restrito durante desenvolvimento ao usuário edson@k2network.com.br.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const IXC_BASE = "https://sistemak2.com.br/webservice/v1";
const ALLOWED_EMAIL = "edson@k2network.com.br";

async function ixcGet(token: string, endpoint: string) {
  const res = await fetch(`${IXC_BASE}/${endpoint}`, {
    method: "GET",
    headers: {
      "Authorization": `Basic ${token}`,
      "Content-Type": "application/json",
    },
  });
  if (!res.ok) throw new Error(`IXC GET ${endpoint} ${res.status}`);
  return await res.json();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
    const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN");
    if (!IXC_TOKEN) {
      return new Response(JSON.stringify({ error: "DEVLEM1_API_TOKEN missing" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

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
    if (!idCliente || !Number.isFinite(idCliente)) {
      return new Response(JSON.stringify({ error: "id_cliente inválido" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ---- Busca cliente no IXC ----
    const cliente = await ixcGet(IXC_TOKEN, `cliente/${idCliente}`);
    const endereco = String(cliente?.endereco ?? "").trim();
    const numero = String(cliente?.numero ?? "").trim();
    const bairro = String(cliente?.bairro ?? "").trim();
    const cep = String(cliente?.cep ?? "").trim();
    const uf = String(cliente?.uf ?? "").trim();
    const cidadeId = String(cliente?.cidade ?? "").trim();

    // Tenta resolver nome da cidade
    let cidadeNome = "";
    if (cidadeId && /^\d+$/.test(cidadeId)) {
      try {
        const cid = await ixcGet(IXC_TOKEN, `cidade/${cidadeId}`);
        cidadeNome = String(cid?.nome ?? "").trim();
      } catch (e) {
        console.warn("[caixa-geocodificar] cidade não resolvida", cidadeId, e);
      }
    }

    // Monta endereço — se cidadeNome não disponível, usa apenas CEP+UF
    let enderecoFormatado: string;
    if (cidadeNome) {
      enderecoFormatado = [endereco, numero, bairro, `${cidadeNome} - ${uf}`, cep, "Brasil"]
        .filter(Boolean).join(", ");
    } else {
      enderecoFormatado = [endereco, numero, bairro, cep, uf, "Brasil"]
        .filter(Boolean).join(", ");
    }

    if (!enderecoFormatado || (!cep && !endereco)) {
      return new Response(JSON.stringify({ error: "Endereço do cliente incompleto no IXC" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ---- Nominatim ----
    const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(enderecoFormatado)}&format=json&limit=1&countrycodes=br`;
    const nomRes = await fetch(url, {
      headers: { "User-Agent": "K2Network-Intranet/1.0" },
    });
    if (!nomRes.ok) {
      throw new Error(`Nominatim ${nomRes.status}`);
    }
    const nomData = await nomRes.json();
    if (!Array.isArray(nomData) || nomData.length === 0) {
      return new Response(JSON.stringify({
        error: "Endereço não encontrado no OpenStreetMap",
        endereco_tentado: enderecoFormatado,
      }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const latitude = Number(nomData[0].lat);
    const longitude = Number(nomData[0].lon);

    // ---- Upsert ----
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
    const { error: upErr } = await admin
      .from("clientes_geolocalizacao")
      .upsert({
        id_cliente: idCliente,
        endereco_completo: enderecoFormatado,
        latitude,
        longitude,
        atualizado_em: new Date().toISOString(),
      }, { onConflict: "id_cliente" });
    if (upErr) throw upErr;

    return new Response(JSON.stringify({
      id_cliente: idCliente,
      latitude,
      longitude,
      endereco_completo: enderecoFormatado,
    }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("[caixa-geocodificar]", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
