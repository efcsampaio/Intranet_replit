// Sincroniza public.nap_faixa_numeracao a partir da tabela public.naps
// (ou faz upsert de um único prefixo, se "prefixo_nap" vier no body).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

type NapRow = {
  prefixo_nap: string;
  logradouro_base: string | null;
  bairro_base: string | null;
  num_min: number | null;
  num_max: number | null;
  descricao: string | null;
  logradouros: string[] | null;
};

// Faz parse da descrição quando logradouro_base/num_min/num_max vierem nulos.
// Ex.: "NAP 405 - Rua Augusto Dário Tonizza, Ferrazópolis, atende atualmente dos números 114 ao 236"
function parseDescricao(desc: string | null): {
  rua?: string;
  bairro?: string;
  numero_ini?: number;
  numero_fim?: number;
} {
  if (!desc) return {};
  const out: ReturnType<typeof parseDescricao> = {};

  const ruaMatch = desc.match(/NAP\s+\d+\s*-\s*([^,]+?)\s*,/i);
  if (ruaMatch) out.rua = ruaMatch[1].trim();

  const bairroMatch = desc.match(/,\s*([^,]+?)\s*,\s*atende\s+atualmente/i);
  if (bairroMatch) out.bairro = bairroMatch[1].trim();

  const numMatch = desc.match(/n[úu]meros?\s+(\d+)\s+ao\s+(\d+)/i);
  if (numMatch) {
    out.numero_ini = Number(numMatch[1]);
    out.numero_fim = Number(numMatch[2]);
  }
  return out;
}

function buildRow(n: NapRow) {
  const parsed = parseDescricao(n.descricao);
  const rua = (n.logradouro_base ?? parsed.rua ?? "").trim();
  const bairro = (n.bairro_base ?? parsed.bairro ?? null);
  const numero_ini = n.num_min ?? parsed.numero_ini ?? null;
  const numero_fim = n.num_max ?? parsed.numero_fim ?? null;
  if (!n.prefixo_nap || !rua || numero_ini == null || numero_fim == null) return null;
  return {
    prefixo_nap: String(n.prefixo_nap).trim(),
    rua,
    bairro,
    numero_ini,
    numero_fim,
    origem: "monitor_nap",
    criado_em: new Date().toISOString(),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  let body: { prefixo_nap?: string } = {};
  try { body = await req.json(); } catch { /* ok */ }

  let q = supabase
    .from("naps")
    .select("prefixo_nap,logradouro_base,bairro_base,num_min,num_max,descricao,logradouros");
  if (body.prefixo_nap) q = q.eq("prefixo_nap", String(body.prefixo_nap).trim());

  const { data, error } = await q;
  if (error) {
    return new Response(JSON.stringify({ ok: false, error: error.message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const rows = ((data as NapRow[]) || []).map(buildRow).filter(Boolean) as any[];
  let upserted = 0;
  const skipped = (data?.length ?? 0) - rows.length;

  // Upsert em lotes
  const chunkSize = 500;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const { error: upErr } = await supabase
      .from("nap_faixa_numeracao")
      .upsert(chunk, { onConflict: "prefixo_nap,rua" });
    if (upErr) {
      return new Response(JSON.stringify({ ok: false, error: upErr.message, upserted }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    upserted += chunk.length;
  }

  return new Response(JSON.stringify({ ok: true, total: data?.length ?? 0, upserted, skipped }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
