// Helper temporário: lista grupos da instância Evolution e filtra por nome.
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { evoBaseUrl, resolveEvolutionInstance } from "../_shared/evolution.ts";

const URL_ = Deno.env.get("EVOLUTION_API_URL")!;
const KEY = Deno.env.get("EVOLUTION_API_KEY")!;
const HINT = Deno.env.get("EVOLUTION_INSTANCE");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { instance } = await resolveEvolutionInstance({ url: URL_, apiKey: KEY, hint: HINT });
    const url = new URL(req.url);
    const q = (url.searchParams.get("q") ?? "").toLowerCase();

    const res = await fetch(`${evoBaseUrl(URL_)}/group/fetchAllGroups/${instance}?getParticipants=false`, {
      headers: { apikey: KEY },
    });
    const data = await res.json().catch(() => ({}));
    const list = Array.isArray(data) ? data : (Array.isArray(data?.groups) ? data.groups : []);
    const filtrados = q
      ? list.filter((g: any) => String(g?.subject ?? g?.name ?? "").toLowerCase().includes(q))
      : list;
    const out = filtrados.map((g: any) => ({
      id: g?.id ?? g?.remoteJid,
      subject: g?.subject ?? g?.name,
      size: g?.size,
      owner: g?.owner,
    }));
    return new Response(JSON.stringify({ instance, total: list.length, encontrados: out }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String((e as any)?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
