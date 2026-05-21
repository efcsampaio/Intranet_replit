// Roda em batch geocodificando clientes pendentes (sem registro em
// clientes_geolocalizacao ou com status 'falhou' e tentativas < 3).
// Pensado para ser invocado via pg_cron a cada poucos minutos.
// Não exige auth de usuário (service role).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const BATCH = 25;
const MAX_TENTATIVAS = 3;
const NOMINATIM_DELAY_MS = 1100; // respeitar 1 req/s

function montarEndereco(c: any): string | null {
  const rua = (c.logradouro || c.endereco || "").toString().trim();
  if (!rua) return null;
  const partes = [
    c.numero ? `${rua}, ${c.numero}` : rua,
    c.bairro || null,
    c.cidade || null,
    "Brasil",
  ].filter(Boolean);
  return partes.join(", ");
}

async function geocodificar(endereco: string) {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", endereco);
  url.searchParams.set("format", "json");
  url.searchParams.set("limit", "1");
  url.searchParams.set("countrycodes", "br");
  const resp = await fetch(url.toString(), {
    headers: { "User-Agent": "K2Network-Intranet/1.0 (geo-batch)" },
  });
  if (!resp.ok) throw new Error(`Nominatim HTTP ${resp.status}`);
  const json = await resp.json();
  if (!Array.isArray(json) || json.length === 0) return null;
  return { lat: Number(json[0].lat), lng: Number(json[0].lon), display: json[0].display_name as string };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

    const body = await req.json().catch(() => ({}));
    const limite = Math.min(Number(body?.limite) || BATCH, 50);
    const idsForcados: number[] | null = Array.isArray(body?.ids) ? body.ids.map(Number).filter(Number.isFinite) : null;

    // ---- Seleciona candidatos ----
    let candidatos: any[] = [];

    if (idsForcados && idsForcados.length) {
      const { data } = await admin
        .from("clientes_ixc")
        .select("id_cliente, endereco, logradouro, numero, bairro, cidade")
        .in("id_cliente", idsForcados);
      candidatos = data ?? [];
    } else {
      // 1) Clientes ativos sem registro em clientes_geolocalizacao
      const { data: ativos } = await admin
        .from("clientes_ixc")
        .select("id_cliente, endereco, logradouro, numero, bairro, cidade")
        .eq("status_internet", "A")
        .limit(2000);
      const ids = (ativos ?? []).map((r: any) => Number(r.id_cliente));
      const { data: jaTem } = await admin
        .from("clientes_geolocalizacao")
        .select("id_cliente, geocodificacao_status, geocodificacao_tentativas")
        .in("id_cliente", ids);
      const mapaGeo = new Map<number, any>();
      for (const g of (jaTem ?? [])) mapaGeo.set(Number(g.id_cliente), g);

      const pendentes = (ativos ?? []).filter((c: any) => {
        const g = mapaGeo.get(Number(c.id_cliente));
        if (!g) return true; // nunca tentado
        if (g.geocodificacao_status === "ok") return false;
        if (g.geocodificacao_status === "falhou" && (g.geocodificacao_tentativas ?? 0) >= MAX_TENTATIVAS) return false;
        return true;
      });

      candidatos = pendentes.slice(0, limite);
    }

    if (candidatos.length === 0) {
      return new Response(JSON.stringify({ ok: true, processed: 0, motivo: "nenhum pendente" }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let ok = 0, falhou = 0, semEndereco = 0;
    const detalhes: any[] = [];

    for (const c of candidatos) {
      const id = Number(c.id_cliente);
      const endereco = montarEndereco(c);
      if (!endereco) {
        semEndereco++;
        await admin.from("clientes_geolocalizacao").upsert({
          id_cliente: id,
          geocodificacao_status: "falhou",
          geocodificacao_erro: "endereço vazio",
          geocodificacao_tentativas: 99,
          atualizado_em: new Date().toISOString(),
        }, { onConflict: "id_cliente" });
        detalhes.push({ id, status: "sem_endereco" });
        continue;
      }

      try {
        const r = await geocodificar(endereco);
        if (!r) {
          falhou++;
          const { data: atual } = await admin
            .from("clientes_geolocalizacao")
            .select("geocodificacao_tentativas")
            .eq("id_cliente", id)
            .maybeSingle();
          await admin.from("clientes_geolocalizacao").upsert({
            id_cliente: id,
            endereco_completo: endereco,
            geocodificacao_status: "falhou",
            geocodificacao_erro: "Nominatim sem resultado",
            geocodificacao_tentativas: Number(atual?.geocodificacao_tentativas ?? 0) + 1,
            atualizado_em: new Date().toISOString(),
          }, { onConflict: "id_cliente" });
          detalhes.push({ id, status: "sem_resultado" });
        } else {
          ok++;
          await admin.from("clientes_geolocalizacao").upsert({
            id_cliente: id,
            endereco_completo: r.display ?? endereco,
            latitude: r.lat,
            longitude: r.lng,
            geocodificacao_status: "ok",
            geocodificacao_erro: null,
            geocodificacao_tentativas: 0,
            atualizado_em: new Date().toISOString(),
          }, { onConflict: "id_cliente" });
          detalhes.push({ id, status: "ok", lat: r.lat, lng: r.lng });
        }
      } catch (e) {
        falhou++;
        const msg = e instanceof Error ? e.message : String(e);
        const { data: atual } = await admin
          .from("clientes_geolocalizacao")
          .select("geocodificacao_tentativas")
          .eq("id_cliente", id)
          .maybeSingle();
        await admin.from("clientes_geolocalizacao").upsert({
          id_cliente: id,
          endereco_completo: endereco,
          geocodificacao_status: "falhou",
          geocodificacao_erro: msg.slice(0, 500),
          geocodificacao_tentativas: Number(atual?.geocodificacao_tentativas ?? 0) + 1,
          atualizado_em: new Date().toISOString(),
        }, { onConflict: "id_cliente" });
        detalhes.push({ id, status: "erro", erro: msg });
      }

      await new Promise((r) => setTimeout(r, NOMINATIM_DELAY_MS));
    }

    return new Response(JSON.stringify({
      ok: true,
      processed: candidatos.length,
      ok_count: ok,
      falhou,
      sem_endereco: semEndereco,
      detalhes,
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error("[geocodificar-clientes-pendentes]", e);
    return new Response(JSON.stringify({ ok: false, erro: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
