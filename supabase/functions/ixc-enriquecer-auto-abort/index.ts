// Auto-abort: qualquer registro em ixc_enriquecer pendente com
// error_count >= 5 é considerado inviável — encerramos os alvos
// correspondentes nas filas de disparo para não continuarem
// aparecendo como "fila restante" e não consumirem quota Meta.
//
// Fontes tratadas:
//   • lembrete_vencimento_alvo  (Lembrete D-1 e Sorte Última Chamada)
//
// Outras filas (k2cob_contratos_alvo, contratos_renovacao,
// retencao_final_alvo) NÃO são alteradas aqui por ora — o guard
// enriquecer-guard.ts continua bloqueando o disparo em tempo real.
//
// Cron sugerido: a cada 30 minutos.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MIN_ERROR_COUNT = 5;
const MOTIVO = "ixc_enriquecer_auto_abort";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const startedAt = Date.now();
  const stats = {
    scanned_enriquecer: 0,
    phones_distintos: 0,
    lembrete_vencimento_alvo_encerrados: 0,
    ixc_enriquecer_flagged: 0,
    errors: [] as string[],
  };

  try {
    // 1) Buscar todos os candidatos (pagina 1k)
    const candidatos: { id: string; phone: string }[] = [];
    const PAGE = 1000;
    for (let offset = 0; offset < 50000; offset += PAGE) {
      const { data, error } = await admin
        .from("ixc_enriquecer")
        .select("id, phone, error_count, enriched_at, auto_aborted_at")
        .is("enriched_at", null)
        .is("auto_aborted_at", null)
        .gte("error_count", MIN_ERROR_COUNT)
        .order("id")
        .range(offset, offset + PAGE - 1);
      if (error) throw new Error(`select ixc_enriquecer: ${error.message}`);
      const batch = (data ?? []) as any[];
      for (const r of batch) candidatos.push({ id: r.id, phone: r.phone });
      if (batch.length < PAGE) break;
    }
    stats.scanned_enriquecer = candidatos.length;

    if (candidatos.length === 0) {
      return json({ ok: true, elapsed_ms: Date.now() - startedAt, stats });
    }

    // 2) Normalizar telefones distintos
    const phonesSet = new Set<string>();
    for (const c of candidatos) {
      const p = (c.phone ?? "").replace(/\D/g, "");
      if (p) phonesSet.add(p);
    }
    const phones = Array.from(phonesSet);
    stats.phones_distintos = phones.length;

    // 3) Encerrar em lembrete_vencimento_alvo (batches de 500)
    let encerrados = 0;
    for (let i = 0; i < phones.length; i += 500) {
      const chunk = phones.slice(i, i + 500);
      const { data, error } = await admin
        .from("lembrete_vencimento_alvo")
        .update({
          encerrado_bot: true,
          motivo_encerramento: MOTIVO,
        })
        .in("phone", chunk)
        .eq("encerrado_bot", false)
        .is("motivo_encerramento", null)
        .select("id");
      if (error) {
        stats.errors.push(`update lembrete_vencimento_alvo: ${error.message}`);
      } else {
        encerrados += (data ?? []).length;
      }
    }
    stats.lembrete_vencimento_alvo_encerrados = encerrados;

    // 4) Marcar ixc_enriquecer como auto_aborted (evita reprocesso)
    const ids = candidatos.map((c) => c.id);
    let flagged = 0;
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      const { data, error } = await admin
        .from("ixc_enriquecer")
        .update({ auto_aborted_at: new Date().toISOString() })
        .in("id", chunk)
        .select("id");
      if (error) {
        stats.errors.push(`update ixc_enriquecer auto_aborted_at: ${error.message}`);
      } else {
        flagged += (data ?? []).length;
      }
    }
    stats.ixc_enriquecer_flagged = flagged;

    return json({ ok: true, elapsed_ms: Date.now() - startedAt, stats });
  } catch (e: any) {
    console.error("[ixc-enriquecer-auto-abort] fatal", e?.message ?? e);
    return json({ ok: false, error: e?.message ?? String(e), stats }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
