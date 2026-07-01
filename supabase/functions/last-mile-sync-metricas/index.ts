// last-mile-sync-metricas — enriquece com dados do cliente (nome/telefone/contrato)
// e conta OS/atendimentos a partir das tabelas já sincronizadas no Supabase.
// Roda depois do sync do parque.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";

async function ixcListar(token: string, endpoint: string, payload: Record<string, string>) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) params.append(k, v);
  const res = await fetch(`${IXC_BASE_URL}/${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${btoa(token)}`,
      ixcsoft: "listar",
    },
    body: params.toString(),
  });
  const t = await res.text();
  try { return JSON.parse(t); } catch { return { registros: [] }; }
}

function onlyDigits(s: unknown) { return String(s ?? "").replace(/\D/g, ""); }

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const TOKEN = Deno.env.get("DEVLEM1_API_TOKEN")!;
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  const body = await req.json().catch(() => ({}));
  const limit = Number(body?.limit ?? 5000);

  const { data: runRow } = await admin
    .from("last_mile_sync_runs").insert({ tipo: "metricas", status: "running" }).select("id").single();
  const runId = runRow?.id;

  let atualizados = 0, erros = 0;
  const now = new Date();
  const d30 = new Date(now.getTime() - 30 * 86400e3).toISOString().slice(0, 10);
  const d90 = new Date(now.getTime() - 90 * 86400e3).toISOString().slice(0, 10);

  try {
    // pega equipamentos que precisam de refresh (mais antigos primeiro)
    const { data: equips } = await admin
      .from("last_mile_equipamento")
      .select("id, ixc_cliente_id, ixc_contrato_id")
      .eq("status_comodato", "E")
      .order("metricas_synced_at", { ascending: true, nullsFirst: true })
      .limit(limit);

    const clientes = Array.from(new Set((equips ?? []).map(e => e.ixc_cliente_id).filter(Boolean))) as string[];
    const contratos = Array.from(new Set((equips ?? []).map(e => e.ixc_contrato_id).filter(Boolean))) as string[];

    // Busca dados dos clientes de clientes_ixc (nome, telefone)
    const clienteMap = new Map<string, { nome: string | null; telefone: string | null }>();
    for (let i = 0; i < clientes.length; i += 500) {
      const batch = clientes.slice(i, i + 500);
      const { data: cliRows } = await admin
        .from("clientes_ixc")
        .select("id_ixc, cliente_nome, cliente_telefone_celular, cliente_telefone_primario")
        .in("id_ixc", batch);
      for (const c of cliRows ?? []) {
        clienteMap.set(String((c as any).id_ixc), {
          nome: (c as any).cliente_nome ?? null,
          telefone: onlyDigits((c as any).cliente_telefone_celular || (c as any).cliente_telefone_primario) || null,
        });
      }
    }

    // Busca status do contrato no IXC (batched via contratos_renovacao ou via API)
    // Para simplicidade usamos contratos_renovacao (já sincronizado) para status.
    const contratoMap = new Map<string, { status: string | null; statusInternet: string | null }>();
    for (let i = 0; i < contratos.length; i += 500) {
      const batch = contratos.slice(i, i + 500);
      const { data: ctRows } = await admin
        .from("contratos_renovacao")
        .select("ixc_contrato_id, contrato_status, contrato_status_internet")
        .in("ixc_contrato_id", batch);
      for (const c of ctRows ?? []) {
        contratoMap.set(String((c as any).ixc_contrato_id), {
          status: (c as any).contrato_status ?? null,
          statusInternet: (c as any).contrato_status_internet ?? null,
        });
      }
    }

    // Conta OS por contrato via IXC (uma chamada por contrato — batch caro; limitamos)
    const osStats = new Map<string, { abertas30: number; totais90: number; ultima: string | null }>();
    for (const contratoId of contratos) {
      try {
        const resp = await ixcListar(TOKEN, "su_oss_chamado", {
          qtype: "su_oss_chamado.id_contrato",
          query: contratoId,
          oper: "=",
          page: "1",
          rp: "200",
          sortname: "su_oss_chamado.data_abertura",
          sortorder: "desc",
        });
        const regs: any[] = resp?.registros ?? [];
        let abertas30 = 0, totais90 = 0;
        let ultima: string | null = null;
        for (const r of regs) {
          const dt = String(r.data_abertura ?? "").slice(0, 10);
          if (!dt) continue;
          if (!ultima || dt > ultima) ultima = dt;
          if (dt >= d90) totais90++;
          if (dt >= d30 && (r.status === "A" || r.status === "EN" || !r.data_final)) abertas30++;
        }
        osStats.set(contratoId, { abertas30, totais90, ultima });
      } catch (e) {
        erros++;
      }
    }

    // Update em lote
    for (const eq of equips ?? []) {
      const cli = clienteMap.get(String(eq.ixc_cliente_id ?? ""));
      const ct = contratoMap.get(String(eq.ixc_contrato_id ?? ""));
      const os = osStats.get(String(eq.ixc_contrato_id ?? ""));
      const cancel = ct?.status === "D" || ct?.status === "I" || ct?.statusInternet === "D";
      const { error } = await admin.from("last_mile_equipamento").update({
        cliente_nome: cli?.nome ?? null,
        cliente_telefone: cli?.telefone ?? null,
        contrato_status: ct?.status ?? null,
        contrato_status_internet: ct?.statusInternet ?? null,
        os_abertas_30d: os?.abertas30 ?? 0,
        os_totais_90d: os?.totais90 ?? 0,
        ultima_os_at: os?.ultima ? new Date(os.ultima).toISOString() : null,
        cancelamento_flag: cancel,
        metricas_synced_at: new Date().toISOString(),
      }).eq("id", eq.id);
      if (error) erros++; else atualizados++;
    }

    await admin.from("last_mile_sync_runs").update({
      status: "success", finished_at: new Date().toISOString(),
      processados: (equips ?? []).length, atualizados, erros,
      mensagem: `clientes: ${clientes.length}, contratos: ${contratos.length}`,
    }).eq("id", runId);

    return new Response(JSON.stringify({ ok: true, atualizados, erros }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    await admin.from("last_mile_sync_runs").update({
      status: "error", finished_at: new Date().toISOString(),
      erros, mensagem: (e as Error).message,
    }).eq("id", runId);
    return new Response(JSON.stringify({ error: (e as Error).message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
