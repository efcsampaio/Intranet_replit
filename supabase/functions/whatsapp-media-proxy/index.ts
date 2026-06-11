// Faz proxy autenticado de mídia inbound do WhatsApp Cloud (Meta).
// O cliente passa media_id (ou message_id) e recebe os bytes do áudio/imagem.
// Necessário porque as URLs do Meta exigem Bearer token e expiram rápido.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, range",
  "Access-Control-Expose-Headers": "content-type, content-length, accept-ranges",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const GRAPH = "https://graph.facebook.com/v21.0";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
    const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "missing_auth" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const userClient = createClient(SUPABASE_URL, ANON, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) {
      return new Response(JSON.stringify({ error: "unauthenticated" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Permite qualquer usuário autenticado (operadores). Filtragem por papel
    // é feita no frontend; o conteúdo são mídias recebidas no número oficial.
    const admin = createClient(SUPABASE_URL, SERVICE);
    const { data: roles } = await admin
      .from("user_roles").select("role").eq("user_id", user.id);
    const allowed = (roles ?? []).some((r: any) =>
      ["admin", "supervisor", "cobranca", "suporte", "comercial"].includes(String(r.role)),
    );
    if (!allowed) {
      return new Response(JSON.stringify({ error: "forbidden" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const url = new URL(req.url);
    const mediaId = url.searchParams.get("media_id");
    if (!mediaId) {
      return new Response(JSON.stringify({ error: "missing_media_id" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ error: "cloud_not_configured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Passo 1: descobre a URL real e mime_type
    const metaResp = await fetch(`${GRAPH}/${encodeURIComponent(mediaId)}`, {
      headers: { Authorization: `Bearer ${creds.token}` },
    });
    if (!metaResp.ok) {
      const text = await metaResp.text();
      return new Response(JSON.stringify({ error: "meta_lookup_failed", details: text }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const meta = await metaResp.json();
    const mediaUrl: string | undefined = meta?.url;
    const mime: string = meta?.mime_type || "application/octet-stream";
    if (!mediaUrl) {
      return new Response(JSON.stringify({ error: "no_media_url" }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Passo 2: baixa o binário (precisa do mesmo bearer)
    const fileResp = await fetch(mediaUrl, {
      headers: { Authorization: `Bearer ${creds.token}` },
    });
    if (!fileResp.ok) {
      const text = await fileResp.text();
      return new Response(JSON.stringify({ error: "media_download_failed", details: text.slice(0, 300) }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const buf = await fileResp.arrayBuffer();
    return new Response(buf, {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": mime,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: "internal", details: String(e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
