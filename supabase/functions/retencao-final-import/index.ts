// retencao-final-import: recebe rows [{ nome, motivo }] vindas de um XLSX
// processado no client, classifica o motivo nas 4 categorias e tenta enriquecer
// dados a partir de clientes_ixc (mesma cidade/contrato/telefone/plano).
// Requer admin OU cobranca.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type Motivo = "inadimplencia" | "mudanca_endereco" | "insatisfacao" | "outros";

function classifyMotivo(raw: string): Motivo {
  const s = (raw || "").toLowerCase();
  if (!s.trim()) return "outros";
  if (/(inad|d[ií]vid|atras|fatur|boleto|pix|pagamento|pgto|d[ée]bito|cobran)/i.test(s)) return "inadimplencia";
  if (/(mud|endere|cidade|outra cidade|outro endere|mor[ae] em outro|trocou de end)/i.test(s)) return "mudanca_endereco";
  if (/(insat|reclam|p[eé]ssim|ruim|lent|cai|qued|problema|suporte|atendimento|n[aã]o resolve)/i.test(s)) return "insatisfacao";
  return "outros";
}

function normalizeName(n: string): string {
  return (n || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toUpperCase().replace(/\s+/g, " ").trim();
}

function digits(s?: string | null): string {
  return (s || "").replace(/\D/g, "");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) {
      return new Response(JSON.stringify({ error: "unauthenticated" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const { data: roles } = await admin
      .from("user_roles").select("role").eq("user_id", user.id);
    const allowed = (roles ?? []).some((r: any) =>
      ["admin", "cobranca"].includes(String(r.role)),
    );
    if (!allowed) {
      return new Response(JSON.stringify({ error: "forbidden" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const rows: Array<{ nome?: string; motivo?: string; telefone?: string }> = Array.isArray(body?.rows) ? body.rows : [];
    const autoDispatch: boolean = Boolean(body?.auto_dispatch ?? true);

    if (rows.length === 0) {
      return new Response(JSON.stringify({ error: "no_rows" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (rows.length > 2000) {
      return new Response(JSON.stringify({ error: "too_many_rows", max: 2000 }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const batchId = crypto.randomUUID();
    const inserted: any[] = [];
    const skipped: any[] = [];

    for (const r of rows) {
      const nome = (r.nome || "").trim();
      const motivoRaw = (r.motivo || "").trim();
      const phoneOverride = digits(r.telefone);
      if (!nome) { skipped.push({ row: r, reason: "nome_vazio" }); continue; }

      const motivo = classifyMotivo(motivoRaw);
      const nomeNorm = normalizeName(nome);

      // Enrichment via clientes_ixc — busca exata por nome normalizado;
      // fallback ilike. Prefere status_internet != 'C' (não cancelado de fato).
      let ixc: any = null;
      const { data: exact } = await admin
        .from("clientes_ixc")
        .select("id_cliente, id_contrato, nome, cidade, endereco, status_internet, status_cliente")
        .ilike("nome", nome)
        .limit(5);
      const exactRows = (exact ?? []).filter((x: any) => normalizeName(x.nome) === nomeNorm);
      if (exactRows.length) {
        ixc = exactRows.find((x: any) => x.status_internet !== "C") ?? exactRows[0];
      } else {
        const { data: fuzzy } = await admin
          .from("clientes_ixc")
          .select("id_cliente, id_contrato, nome, cidade, endereco, status_internet, status_cliente")
          .ilike("nome", `%${nome.split(/\s+/)[0]}%`)
          .limit(20);
        const candidates = (fuzzy ?? []).filter((x: any) => {
          const cand = normalizeName(x.nome);
          // simples sobreposição de tokens: 60%+
          const tA = new Set(nomeNorm.split(" "));
          const tB = cand.split(" ");
          const hits = tB.filter((t) => tA.has(t)).length;
          return tB.length >= 2 && hits / tB.length >= 0.6;
        });
        ixc = candidates.find((x: any) => x.status_internet !== "C") ?? candidates[0] ?? null;
      }

      // Telefone: prefere override do XLSX. Senão tenta tabela whatsapp_conversations recente.
      let phone = phoneOverride;
      if (!phone && ixc?.id_cliente) {
        const { data: conv } = await admin
          .from("whatsapp_conversations")
          .select("phone")
          .order("last_message_at", { ascending: false })
          .limit(1);
        if (conv?.[0]?.phone) phone = digits(conv[0].phone);
      }

      const payload: any = {
        client_name: nome,
        motivo_categoria: motivo,
        motivo_raw: motivoRaw || null,
        import_batch_id: batchId,
        imported_by: user.id,
        ixc_client_id: ixc?.id_cliente ? String(ixc.id_cliente) : null,
        ixc_contract_id: ixc?.id_contrato ? String(ixc.id_contrato) : null,
        city: ixc?.cidade ?? null,
        phone: phone || null,
        status: phone ? "ready" : "pending_enrichment",
        scheduled_send_at: phone && autoDispatch ? new Date().toISOString() : null,
        enrichment_error: ixc ? null : "cliente_nao_encontrado_no_ixc",
      };

      const { data: ins, error: insErr } = await admin
        .from("retencao_final_alvo")
        .insert(payload)
        .select("id, client_name, status")
        .single();
      if (insErr) {
        skipped.push({ row: r, reason: insErr.message });
        continue;
      }
      inserted.push(ins);
    }

    // Dispara o drain de forma fire-and-forget se houver auto_dispatch
    if (autoDispatch) {
      try {
        fetch(`${SUPABASE_URL}/functions/v1/retencao-final-dispatch`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${SERVICE_ROLE}`,
            apikey: SERVICE_ROLE,
          },
          body: JSON.stringify({ limit: 20, force: false }),
        }).catch(() => {});
      } catch { /* noop */ }
    }

    return new Response(
      JSON.stringify({
        ok: true,
        batch_id: batchId,
        inserted_count: inserted.length,
        skipped_count: skipped.length,
        inserted,
        skipped: skipped.slice(0, 50),
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("[retencao-final-import] error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
