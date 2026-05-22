import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import rows from "./rows.json" with { type: "json" };

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );
    const CHUNK = 500;
    let upserted = 0;
    for (let i = 0; i < rows.length; i += CHUNK) {
      const batch = (rows as any[]).slice(i, i + CHUNK).map((r) => ({
        ...r,
        atualizado_em: new Date().toISOString(),
        atualizado_por: "import_capacidade",
      }));
      const { error, count } = await supabase
        .from("caixas_nap")
        .upsert(batch, { onConflict: "prefixo_login", count: "exact" });
      if (error) {
        return new Response(
          JSON.stringify({ error: error.message, at: i }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      upserted += count ?? batch.length;
    }
    // cleanup placeholder row if present
    await supabase.from("caixas_nap").delete().eq("prefixo_login", "placeholder");
    return new Response(JSON.stringify({ ok: true, upserted, total: rows.length }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: String(e?.message ?? e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
