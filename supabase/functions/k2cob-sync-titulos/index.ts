// Sincroniza títulos do IXC (fn_areceber) para k2cob_titulos_historico.
// Carrega os últimos N meses (default 12) com base em data_vencimento.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const IXC_BASE = "https://sistemak2.com.br/webservice/v1";

const num = (v: unknown): number => {
  if (v === null || v === undefined || v === "") return 0;
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  let s = String(v).trim();
  const hasComma = s.includes(",");
  const hasDot = s.includes(".");
  if (hasComma && hasDot) s = s.replace(/\./g, "").replace(",", ".");
  else if (hasComma) s = s.replace(",", ".");
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
};

const parseDate = (v: unknown): string | null => {
  if (!v) return null;
  const s = String(v).trim();
  if (!s || s === "0000-00-00" || s === "0000-00-00 00:00:00") return null;
  // espera YYYY-MM-DD ou YYYY-MM-DD HH:MM:SS
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
};

const grupoDia = (d: number): number => {
  // 5, 10, 15, 23, 30 — escolhe o mais próximo
  const grupos = [5, 10, 15, 23, 30];
  let melhor = grupos[0];
  let dist = Math.abs(d - melhor);
  for (const g of grupos) {
    const x = Math.abs(d - g);
    if (x < dist) { dist = x; melhor = g; }
  }
  return melhor;
};

async function ixcListar(apiToken: string, body: Record<string, string>) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(body)) params.append(k, v);
  const res = await fetch(`${IXC_BASE}/fn_areceber`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${btoa(apiToken)}`,
      ixcsoft: "listar",
    },
    body: params.toString(),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`IXC ${res.status}: ${text.substring(0, 200)}`);
  return JSON.parse(text);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const apiToken = Deno.env.get("DEVLEM1_API_TOKEN");
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  if (!apiToken) {
    return new Response(JSON.stringify({ error: "DEVLEM1_API_TOKEN ausente" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
  const supa = createClient(supabaseUrl, serviceKey);

  let months = 12;
  let fromOverride: string | null = null;
  let toOverride: string | null = null;
  try {
    const body = await req.json().catch(() => ({}));
    if (body?.months && Number.isFinite(+body.months)) months = +body.months;
    if (typeof body?.from === "string") fromOverride = body.from;
    if (typeof body?.to === "string") toOverride = body.to;
  } catch { /* sem body */ }

  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth() - (months - 1), 1);
  // Estende janela padrão até o fim do mês seguinte para pegar títulos já faturados
  // com vencimento futuro (ex.: dias 23/30) — o lembrete D-1 depende disso.
  const endDefault = new Date(today.getFullYear(), today.getMonth() + 2, 0);
  const startISO = fromOverride
    ? `${fromOverride} 00:00:00`
    : `${start.toISOString().slice(0, 10)} 00:00:00`;
  const endISO = toOverride
    ? `${toOverride} 23:59:59`
    : `${endDefault.toISOString().slice(0, 10)} 23:59:59`;

  const grid = JSON.stringify([
    { TB: "fn_areceber.data_vencimento", OP: ">=", P: startISO },
    { TB: "fn_areceber.data_vencimento", OP: "<=", P: endISO },
  ]);

  const rp = 2000;
  let pagina = 1;
  let totalGeral = Number.POSITIVE_INFINITY;
  let processados = 0;
  let inseridos = 0;
  const startedAt = Date.now();

  try {
    while (processados < totalGeral && pagina <= 200) {
      const data = await ixcListar(apiToken, {
        qtype: "fn_areceber.id",
        query: "",
        session: "1",
        sortname: "fn_areceber.data_vencimento",
        sortorder: "asc",
        rp: String(rp),
        page: String(pagina),
        grid_param: grid,
      });
      const registros = Array.isArray(data?.registros) ? data.registros : [];
      if (pagina === 1) {
        const t = parseInt(String(data?.total ?? registros.length), 10);
        totalGeral = Number.isFinite(t) && t > 0 ? t : registros.length;
        console.log(`[sync-titulos] total IXC: ${totalGeral}`);
      }
      if (registros.length === 0) break;

      const rows = registros.map((r: any) => {
        const dv = parseDate(r.data_vencimento);
        const dp = parseDate(r.data_pagamento) || parseDate(r.pagamento_data);
        const diaV = dv ? parseInt(dv.slice(8, 10), 10) : null;
        const status = String(r.status ?? "").trim().toUpperCase() || null;
        let diasAtraso: number | null = null;
        if (dv) {
          const refDate = dp ? new Date(dp) : new Date();
          diasAtraso = Math.floor((refDate.getTime() - new Date(dv).getTime()) / (1000 * 60 * 60 * 24));
        }
        return {
          ixc_titulo_id: String(r.id),
          ixc_contract_id: String(r.id_contrato ?? "") || null,
          ixc_cliente_id: String(r.id_cliente ?? "") || null,
          valor: num(r.valor),
          data_vencimento: dv,
          data_pagamento: dp,
          data_baixa: parseDate(r.baixa_data),
          status,
          dia_vencimento: diaV,
          dia_vencimento_grupo: diaV ? grupoDia(diaV) : null,
          filial_id: String(r.filial_id ?? r.id_filial ?? "") || null,
          pago_em_dia: dp && dv ? dp <= dv : null,
          dias_atraso: diasAtraso,
          synced_at: new Date().toISOString(),
        };
      });

      // upsert em chunks
      for (let i = 0; i < rows.length; i += 500) {
        const chunk = rows.slice(i, i + 500);
        const { error } = await supa
          .from("k2cob_titulos_historico")
          .upsert(chunk, { onConflict: "ixc_titulo_id" });
        if (error) {
          console.error("[sync-titulos] upsert error:", error.message);
          throw error;
        }
        inseridos += chunk.length;
      }

      processados += registros.length;
      console.log(`[sync-titulos] página ${pagina}: +${registros.length} (total ${processados}/${totalGeral})`);
      if (registros.length < rp) break;
      pagina += 1;
    }

    const elapsedMs = Date.now() - startedAt;
    return new Response(
      JSON.stringify({ ok: true, months, total_ixc: totalGeral, upserted: inseridos, paginas: pagina, elapsed_ms: elapsedMs }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : String(e), processados, inseridos }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
