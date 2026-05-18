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

function err(status: number, erro: string, detalhe?: unknown) {
  const log = status >= 500 ? console.error : console.warn;
  log(`[caixa-geocodificar] ${erro}`, detalhe ?? "");
  return new Response(
    JSON.stringify({ erro, detalhe: detalhe ? String(detalhe) : undefined }),
    { status, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
}

function normalizarBairroOuCidade(valor?: string | null): string | undefined {
  if (!valor) return undefined;
  const raw = valor.trim();
  if (!raw) return undefined;

  const substituicoes: Record<string, string> = {
    "VL S Pedro": "Vila São Pedro",
    "Vl S Pedro": "Vila São Pedro",
    "VL S. Pedro": "Vila São Pedro",
    "Vl S. Pedro": "Vila São Pedro",
  };
  if (substituicoes[raw]) return substituicoes[raw];

  if (/^VL\s+/i.test(raw)) return raw.replace(/^VL\s+/i, "Vila ");
  if (/^Vl\s+/i.test(raw)) return raw.replace(/^Vl\s+/i, "Vila ");
  return raw;
}

function limparCidade(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  let valor = raw.trim();
  if (!valor) return undefined;
  // remove sufixos tipo "- 4", "-4", " - 4" no fim
  valor = valor.replace(/\s*-\s*\d+$/, "").trim();
  return valor || undefined;
}

async function geocodificarNominatim(endereco: string) {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", endereco);
  url.searchParams.set("format", "json");
  url.searchParams.set("limit", "1");
  url.searchParams.set("countrycodes", "br");

  const resp = await fetch(url.toString(), {
    headers: { "User-Agent": "K2Network-Intranet/1.0" },
  });
  if (!resp.ok) {
    throw new Error(`Erro ao chamar Nominatim: HTTP ${resp.status}`);
  }
  const json = await resp.json();
  return json as Array<{ lat: string; lon: string; display_name: string }>;
}

// fetch com retry para lidar com "tls handshake eof" intermitente do IXC
async function fetchComRetry(url: string, init: RequestInit, tentativas = 3): Promise<Response> {
  let ultimoErro: unknown = null;
  for (let i = 0; i < tentativas; i++) {
    try {
      return await fetch(url, init);
    } catch (e) {
      ultimoErro = e;
      const msg = e instanceof Error ? e.message : String(e);
      console.warn(`[caixa-geocodificar] fetch falhou (tentativa ${i + 1}/${tentativas}) ${url}: ${msg}`);
      if (i < tentativas - 1) {
        await new Promise((r) => setTimeout(r, 400 * (i + 1)));
      }
    }
  }
  throw ultimoErro instanceof Error ? ultimoErro : new Error(String(ultimoErro));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
    const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN");
    if (!IXC_TOKEN) return err(500, "DEVLEM1_API_TOKEN não configurado");

    // ---- Auth ----
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return err(401, "Usuário não autorizado", "Authorization header ausente");
    }
    const token = authHeader.replace("Bearer ", "");
    const userClient = createClient(SUPABASE_URL, ANON);
    const { data: { user }, error: authError } = await userClient.auth.getUser(token);
    if (authError || !user || String(user.email || "").toLowerCase() !== ALLOWED_EMAIL) {
      console.error("[caixa-geocodificar] usuário não autorizado", { authError, email: user?.email });
      return err(403, "Usuário não autorizado", authError?.message ?? "e-mail não permitido");
    }

    // ---- Input ----
    const body = await req.json().catch(() => ({}));
    const idCliente = body?.id_cliente ? Number(body.id_cliente) : null;
    if (!idCliente || !Number.isFinite(idCliente)) {
      return err(400, "id_cliente obrigatório");
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
    const marcarFalha = async (motivo: string) => {
      try {
        const { data: atual } = await admin
          .from("clientes_geolocalizacao")
          .select("geocodificacao_tentativas")
          .eq("id_cliente", idCliente)
          .maybeSingle();
        const tentativasAtuais = Number(atual?.geocodificacao_tentativas ?? 0);
        await admin.from("clientes_geolocalizacao").upsert({
          id_cliente: idCliente,
          geocodificacao_status: "falhou",
          geocodificacao_erro: motivo.slice(0, 500),
          geocodificacao_tentativas: tentativasAtuais + 1,
          atualizado_em: new Date().toISOString(),
        }, { onConflict: "id_cliente" });
      } catch (e) {
        console.error("[caixa-geocodificar] falha ao marcar status=falhou", e);
      }
    };

    console.log("[caixa-geocodificar] chamada recebida", {
      id_cliente: idCliente,
      user_email: user?.email,
      timestamp: new Date().toISOString(),
    });

    // ---- Busca cliente no IXC (POST listar) ----
    const ixcHeaders = {
      "ixcsoft": "listar",
      "Authorization": `Basic ${btoa(IXC_TOKEN)}`,
      "Content-Type": "application/json",
    };
    const cliRes = await fetch(`${IXC_BASE}/cliente`, {
      method: "POST",
      headers: ixcHeaders,
      body: JSON.stringify({
        qtype: "cliente.id",
        query: String(idCliente),
        oper: "=",
        page: "1",
        rp: "1",
      }),
    });
    if (!cliRes.ok) {
      const txt = await cliRes.text().catch(() => "");
      return err(502, `Erro ao buscar cliente no IXC: ${cliRes.status}`, txt.slice(0, 300));
    }
    const cliJson = await cliRes.json();
    const cliente = Array.isArray(cliJson?.registros) ? cliJson.registros[0] : null;
    let cliRes: Response;
    try {
      cliRes = await fetchComRetry(`${IXC_BASE}/cliente`, {
        method: "POST",
        headers: ixcHeaders,
        body: JSON.stringify({
          qtype: "cliente.id",
          query: String(idCliente),
          oper: "=",
          page: "1",
          rp: "1",
        }),
      });
    } catch (e) {
      const motivo = e instanceof Error ? e.message : String(e);
      console.warn("[caixa-geocodificar] falha de rede ao buscar cliente no IXC", { id_cliente: idCliente, motivo });
      await marcarFalha(`IXC indisponível: ${motivo}`);
      return new Response(
        JSON.stringify({ ok: false, erro: "IXC indisponível", detalhe: motivo }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    if (!cliRes.ok) {
      const txt = await cliRes.text().catch(() => "");
      return err(502, `Erro ao buscar cliente no IXC: ${cliRes.status}`, txt.slice(0, 300));
    }
    const cliJson = await cliRes.json();
    const cliente = Array.isArray(cliJson?.registros) ? cliJson.registros[0] : null;
    if (!cliente) {
      return err(404, `Cliente ${idCliente} não encontrado no IXC`);
    }

    const endereco = String(cliente?.endereco ?? "").trim();
    const numero = String(cliente?.numero ?? "").trim();
    const bairro = String(cliente?.bairro ?? "").trim();
    const cep = String(cliente?.cep ?? "").trim();
    const uf = String(cliente?.uf ?? "").trim();
    const cidadeId = String(cliente?.cidade ?? "").trim();

    if (!cep || !uf) {
      const presentes = { endereco: !!endereco, numero: !!numero, bairro: !!bairro, cep: !!cep, uf: !!uf };
      return err(400, "Endereço incompleto para geocodificação", JSON.stringify(presentes));
    }

    // Tenta resolver nome da cidade (best-effort)
    let cidadeNome = "";
    if (cidadeId && /^\d+$/.test(cidadeId)) {
      try {
        const cidRes = await fetchComRetry(`${IXC_BASE}/cidade`, {
          method: "POST",
          headers: ixcHeaders,
          body: JSON.stringify({ qtype: "cidade.id", query: cidadeId, oper: "=", page: "1", rp: "1" }),
        });
        if (cidRes.ok) {
          const cidJson = await cidRes.json();
          const cid = Array.isArray(cidJson?.registros) ? cidJson.registros[0] : null;
          cidadeNome = String(cid?.nome ?? "").trim();
        }
      } catch (e) {
        console.warn("[caixa-geocodificar] cidade não resolvida", cidadeId, e);
      }
    }

    const bairroNormalizado = normalizarBairroOuCidade(bairro);
    const cidadeNormalizada = limparCidade(normalizarBairroOuCidade(cidadeNome) ?? cidadeNome);
    const cidadeFinal = cidadeNormalizada;
    const bairroFinal = bairroNormalizado ?? bairro;
    const enderecoRua = [endereco, numero].filter(Boolean).join(", ").trim();

    // 1) Completo
    const enderecoCompleto = [
      enderecoRua || null,
      bairroFinal || null,
      cidadeFinal ? `${cidadeFinal} - ${uf}` : (uf || null),
      cep || null,
      "Brasil",
    ].filter(Boolean).join(", ");

    // 2) CEP + cidade + UF
    const enderecoCepCidade = [
      cep || null,
      cidadeFinal ? `${cidadeFinal} - ${uf}` : (uf || null),
      "Brasil",
    ].filter(Boolean).join(", ");

    // 3) Só CEP
    const enderecoCepApenas = cep ? `${cep}, Brasil` : null;

    // ---- Nominatim em cascata ----
    let resultadoUsado: { lat: string; lon: string; display_name: string } | null = null;
    let enderecoUsado: string | null = null;
    const tentativas: string[] = [];

    try {
      const candidatos = [enderecoCompleto, enderecoCepCidade, enderecoCepApenas].filter(
        (c): c is string => !!c && !tentativas.includes(c),
      );
      for (const cand of candidatos) {
        tentativas.push(cand);
        const r = await geocodificarNominatim(cand);
        if (r[0]) {
          resultadoUsado = r[0];
          enderecoUsado = cand;
          break;
        }
      }
    } catch (e) {
      const motivo = e instanceof Error ? e.message : String(e);
      console.warn("[caixa-geocodificar] falha Nominatim", {
        id_cliente: idCliente,
        tentativas,
        motivo,
      });
      await marcarFalha(`Nominatim: ${motivo}`);
      // Retornamos 200 com ok=false para não poluir o overlay do Lovable com RUNTIME_ERROR.
      return new Response(
        JSON.stringify({ ok: false, erro: `Erro ao chamar Nominatim: ${motivo}` }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (!resultadoUsado || !enderecoUsado) {
      console.warn("[caixa-geocodificar] endereço não encontrado em nenhuma tentativa", {
        id_cliente: idCliente,
        tentativas,
      });
      const detalhe = `Tentativas: ${tentativas.map((t) => `"${t}"`).join(" | ")}`;
      await marcarFalha(`Endereço não encontrado. ${detalhe}`);
      // Retornamos 200 com ok=false para evitar que o overlay do Lovable trate como RUNTIME_ERROR.
      return new Response(
        JSON.stringify({ ok: false, erro: "Endereço não encontrado no OpenStreetMap", detalhe }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const latitude = Number(resultadoUsado.lat);
    const longitude = Number(resultadoUsado.lon);

    // ---- Upsert ----
    const { data: atualOk } = await admin
      .from("clientes_geolocalizacao")
      .select("geocodificacao_tentativas")
      .eq("id_cliente", idCliente)
      .maybeSingle();
    const tentativasAtuaisOk = Number(atualOk?.geocodificacao_tentativas ?? 0);
    const { error: upErr } = await admin
      .from("clientes_geolocalizacao")
      .upsert({
        id_cliente: idCliente,
        endereco_completo: enderecoUsado,
        latitude,
        longitude,
        geocodificacao_status: "ok",
        geocodificacao_erro: null,
        geocodificacao_tentativas: tentativasAtuaisOk + 1,
        atualizado_em: new Date().toISOString(),
      }, { onConflict: "id_cliente" });
    if (upErr) {
      return err(500, `Erro ao salvar geolocalização: ${upErr.message}`, upErr.details);
    }

    return new Response(JSON.stringify({
      id_cliente: idCliente,
      latitude,
      longitude,
      endereco_completo: enderecoUsado,
    }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return err(500, "Erro inesperado", e instanceof Error ? e.message : String(e));
  }
});
