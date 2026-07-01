// lembrete-vencimento-sync
// =====================================================================
// Popula lembrete_vencimento_alvo com títulos que vencem AMANHÃ (D-1).
// Filtra contratos que já tenham título vencido em aberto (regra: pular
// clientes em atraso — quem já está atrasado é tratado pelo K2Cob).
// Enriquecimento de telefone e nome vem do IXC (fn_cliente).
// =====================================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const IXC_BASE = "https://sistemak2.com.br/webservice/v1";

async function ixcListar(token: string, endpoint: string, body: Record<string, string>) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(body)) params.append(k, v);
  const res = await fetch(`${IXC_BASE}/${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${btoa(token)}`,
      ixcsoft: "listar",
    },
    body: params.toString(),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`IXC ${endpoint} ${res.status}: ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

function pickPhone(rec: any): string {
  const cand = [rec?.telefone_celular, rec?.whatsapp, rec?.telefone_celular_2, rec?.telefone_fixo]
    .map((x) => String(x || "").replace(/\D/g, ""))
    .filter((x) => x.length >= 10);
  if (cand.length === 0) return "";
  const raw = cand[0];
  return raw.startsWith("55") ? raw : `55${raw}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const ixcToken = Deno.env.get("DEVLEM1_API_TOKEN");
  if (!ixcToken) {
    return new Response(JSON.stringify({ error: "DEVLEM1_API_TOKEN ausente" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
  const supa = createClient(supabaseUrl, serviceKey);

  // Data alvo: amanhã em America/Sao_Paulo
  const body = await req.json().catch(() => ({}));
  const dryRun = !!body?.dry_run;
  const overrideDate: string | null = typeof body?.date === "string" ? body.date : null;

  const now = new Date();
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const targetDate = overrideDate || tomorrow.toISOString().slice(0, 10);

  // Puxa títulos que vencem no dia alvo e ainda não foram pagos
  const { data: titulos, error: tErr } = await supa
    .from("k2cob_titulos_historico")
    .select("ixc_titulo_id, ixc_contract_id, ixc_cliente_id, valor, data_vencimento, data_pagamento, status")
    .eq("data_vencimento", targetDate)
    .is("data_pagamento", null);

  if (tErr) {
    return new Response(JSON.stringify({ error: tErr.message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const candidatos = (titulos ?? []).filter((t: any) => {
    const s = String(t.status ?? "").toUpperCase();
    // A = aberto/pendente, R = recebido, C = cancelado; considerar apenas 'A'
    return s === "" || s === "A" || s === "P";
  });

  // Regra: pular contratos que já têm outro título vencido em aberto (K2Cob cuida)
  const contractIds = Array.from(new Set(candidatos.map((c: any) => c.ixc_contract_id).filter(Boolean)));
  let contratosEmAtraso = new Set<string>();
  if (contractIds.length > 0) {
    const hoje = now.toISOString().slice(0, 10);
    for (let i = 0; i < contractIds.length; i += 500) {
      const chunk = contractIds.slice(i, i + 500);
      const { data: atrs } = await supa
        .from("k2cob_titulos_historico")
        .select("ixc_contract_id")
        .in("ixc_contract_id", chunk)
        .is("data_pagamento", null)
        .lt("data_vencimento", hoje);
      (atrs ?? []).forEach((r: any) => contratosEmAtraso.add(String(r.ixc_contract_id)));
    }
  }

  const elegiveis = candidatos.filter((t: any) => !contratosEmAtraso.has(String(t.ixc_contract_id)));

  // Enriquecimento (nome + telefone) via IXC — batch de clientes
  const clienteIds = Array.from(new Set(elegiveis.map((c: any) => c.ixc_cliente_id).filter(Boolean)));
  const clientesMap = new Map<string, { nome: string; phone: string }>();

  // Busca em lotes de 100 usando IN via grid_param
  for (let i = 0; i < clienteIds.length; i += 100) {
    const chunk = clienteIds.slice(i, i + 100);
    try {
      const data = await ixcListar(ixcToken, "cliente", {
        qtype: "cliente.id",
        query: chunk.join(","),
        oper: "IN",
        page: "1",
        rp: "200",
        sortname: "cliente.id",
        sortorder: "asc",
      });
      const regs: any[] = Array.isArray(data?.registros) ? data.registros : [];
      for (const r of regs) {
        clientesMap.set(String(r.id), {
          nome: String(r.razao ?? r.nome ?? "").trim(),
          phone: pickPhone(r),
        });
      }
    } catch (e) {
      console.warn(`[sync] chunk cliente falhou: ${(e as any)?.message}`);
    }
  }

  // Upsert alvo
  let inseridos = 0;
  let sem_phone = 0;
  const rows = elegiveis.map((t: any) => {
    const info = clientesMap.get(String(t.ixc_cliente_id)) || { nome: "", phone: "" };
    if (!info.phone) sem_phone++;
    return {
      ixc_client_id: String(t.ixc_cliente_id ?? ""),
      ixc_contract_id: String(t.ixc_contract_id ?? ""),
      ixc_titulo_id: String(t.ixc_titulo_id ?? ""),
      phone: info.phone,
      client_name: info.nome || null,
      valor: Number(t.valor) || 0,
      data_vencimento: t.data_vencimento,
      dispatch_status: info.phone ? "pending" : "skipped_no_phone",
    };
  }).filter((r) => r.ixc_contract_id);

  if (!dryRun && rows.length > 0) {
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500);
      const { error } = await supa
        .from("lembrete_vencimento_alvo")
        .upsert(chunk, { onConflict: "ixc_contract_id,data_vencimento" });
      if (error) {
        console.error("[sync] upsert error:", error.message);
        break;
      }
      inseridos += chunk.length;
    }
  }

  return new Response(
    JSON.stringify({
      ok: true,
      target_date: targetDate,
      total_titulos: candidatos.length,
      pulados_em_atraso: candidatos.length - elegiveis.length,
      elegiveis: elegiveis.length,
      sem_phone,
      upserted: inseridos,
      dry_run: dryRun,
    }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
});
