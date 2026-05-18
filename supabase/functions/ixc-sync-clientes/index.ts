// Sync de clientes do IXC para a tabela public.clientes_ixc.
// Estratégia: pagina radusuarios → enriquece com cliente_contrato + cliente.
// Aciona manual via supabase.functions.invoke("ixc-sync-clientes", { body: { max_paginas?, rp? } }).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";

async function ixcRequest(apiToken: string, endpoint: string, payload: Record<string, unknown>) {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${btoa(apiToken)}`,
    ixcsoft: "listar",
  };
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) params.append(k, String(v));
  const res = await fetch(`${IXC_BASE_URL}/${endpoint}`, { method: "POST", headers, body: params.toString() });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { throw new Error(`IXC ${endpoint} non-json: ${text.slice(0, 200)}`); }
  if (!res.ok) throw new Error(`IXC ${endpoint} HTTP ${res.status}: ${JSON.stringify(json).slice(0, 200)}`);
  return json;
}

const onlyDigits = (s: any) => String(s ?? "").replace(/\D+/g, "");
const cleanText = (v: unknown) => {
  const t = String(v ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return !t || t === "0" ? null : t;
};
const toDate = (v: unknown): string | null => {
  const t = cleanText(v);
  if (!t) return null;
  const d = t.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  if (d.startsWith("0000") || d === "0000-00-00") return null;
  const [y, m, day] = d.split("-").map(Number);
  if (!y || !m || !day) return null;
  return d;
};
const extractNap = (login: string | null): string | null => {
  if (!login) return null;
  const m = login.match(/^ca_(\d{3})/i);
  return m ? m[1] : null;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const t0 = Date.now();
  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const API_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN");
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  try {
    if (!API_TOKEN) throw new Error("DEVLEM1_API_TOKEN não configurado");

    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const rp = Math.max(50, Math.min(Number(body.rp ?? 500), 1000));
    const maxPaginas = Math.max(1, Math.min(Number(body.max_paginas ?? 50), 200));
    const paginaInicial = Math.max(1, Math.min(Number(body.pagina_inicial ?? 1), 10000));
    const CONCURRENCY = 8;

    console.log(`[ixc-sync-clientes] INICIO rp=${rp} max_paginas=${maxPaginas} pagina_inicial=${paginaInicial}`);

    // 1) Pagina radusuarios
    type Rad = { login: string | null; id_cliente: string | null; id_contrato: string | null };
    const radAll: Rad[] = [];
    let totalRad = 0;
    const paginaFim = paginaInicial + maxPaginas - 1;
    let page = paginaInicial;
    let ultimaPaginaProcessada = paginaInicial - 1;
    for (; page <= paginaFim; page++) {
      const r = await ixcRequest(API_TOKEN, "radusuarios", {
        qtype: "radusuarios.id",
        query: "",
        oper: ">",
        page: String(page),
        rp: String(rp),
        sortname: "radusuarios.id",
        sortorder: "asc",
      });
      const regs: any[] = Array.isArray(r?.registros) ? r.registros : [];
      totalRad = Number(r?.total ?? totalRad);
      for (const reg of regs) {
        radAll.push({
          login: cleanText(reg.login ?? reg.usuario),
          id_cliente: cleanText(reg.id_cliente),
          id_contrato: cleanText(reg.id_contrato),
        });
      }
      ultimaPaginaProcessada = page;
      console.log(`[ixc-sync-clientes] radusuarios page ${page}: ${regs.length} (acumulado ${radAll.length}/${totalRad})`);
      if (regs.length < rp) break;
    }

    // 2) Dedup por id_cliente: prefere login ca_*; depois mais recente (id_contrato maior)
    const byCliente = new Map<string, Rad>();
    for (const r of radAll) {
      if (!r.id_cliente) continue;
      const prev = byCliente.get(r.id_cliente);
      const isCa = (l: string | null) => !!l && /^ca_\d{3}@/i.test(l);
      if (!prev) { byCliente.set(r.id_cliente, r); continue; }
      if (isCa(r.login) && !isCa(prev.login)) { byCliente.set(r.id_cliente, r); continue; }
      if (isCa(r.login) === isCa(prev.login)) {
        const a = Number(r.id_contrato ?? 0); const b = Number(prev.id_contrato ?? 0);
        if (a > b) byCliente.set(r.id_cliente, r);
      }
    }
    const clienteIds = [...byCliente.keys()];
    console.log(`[ixc-sync-clientes] clientes distintos: ${clienteIds.length}`);

    // 3) Enriquece com cliente_contrato (status_internet, datas)
    const contratoInfo = new Map<string, { status_internet: string | null; data_ativacao: string | null; data_cancelamento: string | null }>();
    for (let i = 0; i < clienteIds.length; i += CONCURRENCY) {
      const batch = clienteIds.slice(i, i + CONCURRENCY);
      await Promise.all(batch.map(async (cid) => {
        const rad = byCliente.get(cid)!;
        if (!rad.id_contrato) return;
        try {
          const r = await ixcRequest(API_TOKEN, "cliente_contrato", {
            qtype: "cliente_contrato.id",
            query: rad.id_contrato,
            oper: "=",
            page: "1",
            rp: "1",
          });
          const reg = (r?.registros ?? [])[0];
          if (reg) contratoInfo.set(cid, {
            status_internet: cleanText(reg.status_internet),
            data_ativacao: toDate(reg.data_ativacao ?? reg.data_inicio ?? reg.data_inclusao),
            data_cancelamento: toDate(reg.data_cancelamento ?? reg.data_desativacao ?? reg.data_baixa),
          });
        } catch (e) { console.warn("contrato fail", cid, String(e).slice(0, 120)); }
      }));
    }
    console.log(`[ixc-sync-clientes] contratos enriquecidos: ${contratoInfo.size}`);

    // 4) Enriquece com cliente (nome, endereço)
    const clienteInfo = new Map<string, { nome: string | null; endereco: string | null; logradouro: string | null; numero: string | null; bairro: string | null; cidade_id: string | null; status_cliente: string | null }>();
    for (let i = 0; i < clienteIds.length; i += CONCURRENCY) {
      const batch = clienteIds.slice(i, i + CONCURRENCY);
      await Promise.all(batch.map(async (cid) => {
        try {
          const r = await ixcRequest(API_TOKEN, "cliente", {
            qtype: "cliente.id", query: cid, oper: "=", page: "1", rp: "1",
          });
          const reg = (r?.registros ?? [])[0];
          if (reg) clienteInfo.set(cid, {
            nome: cleanText(reg.razao ?? reg.fantasia ?? reg.nome),
            endereco: cleanText(reg.endereco),
            logradouro: cleanText(reg.endereco),
            numero: cleanText(reg.numero),
            bairro: cleanText(reg.bairro),
            cidade_id: cleanText(reg.cidade ?? reg.id_cidade),
            status_cliente: cleanText(reg.ativo ?? reg.status),
          });
        } catch (e) { console.warn("cliente fail", cid, String(e).slice(0, 120)); }
      }));
    }
    console.log(`[ixc-sync-clientes] clientes enriquecidos: ${clienteInfo.size}`);

    // 5) Resolve nomes de cidade
    const cidadeIds = [...new Set([...clienteInfo.values()].map(c => c.cidade_id).filter(Boolean) as string[])];
    const cidadeMap = new Map<string, string>();
    for (let i = 0; i < cidadeIds.length; i += CONCURRENCY) {
      const batch = cidadeIds.slice(i, i + CONCURRENCY);
      await Promise.all(batch.map(async (id) => {
        try {
          const r = await ixcRequest(API_TOKEN, "cidade", { qtype: "cidade.id", query: id, oper: "=", page: "1", rp: "1" });
          const reg = (r?.registros ?? [])[0];
          if (reg) cidadeMap.set(id, cleanText(reg.nome ?? reg.cidade) ?? "");
        } catch { /* ignore */ }
      }));
    }

    // 6) Monta linhas e upserta em lotes
    const rows = clienteIds.map((cid) => {
      const rad = byCliente.get(cid)!;
      const c = clienteInfo.get(cid);
      const ct = contratoInfo.get(cid);
      const cidade = c?.cidade_id ? cidadeMap.get(c.cidade_id) ?? null : null;
      const enderecoFull = [
        c?.logradouro,
        c?.numero ? `, ${c.numero}` : "",
        c?.bairro ? ` — ${c.bairro}` : "",
        cidade ? `, ${cidade}` : "",
      ].filter(Boolean).join("");
      return {
        id_cliente: Number(cid),
        nome: c?.nome ?? null,
        endereco: enderecoFull || null,
        logradouro: c?.logradouro ?? null,
        numero: c?.numero ?? null,
        bairro: c?.bairro ?? null,
        cidade: cidade,
        id_contrato: rad.id_contrato ? Number(rad.id_contrato) : null,
        login_pppoe: rad.login,
        prefixo_nap: extractNap(rad.login),
        status_internet: ct?.status_internet ?? null,
        status_cliente: c?.status_cliente ?? null,
        data_ativacao: ct?.data_ativacao ?? null,
        data_cancelamento: ct?.data_cancelamento ?? null,
        sync_em: new Date().toISOString(),
      };
    });

    let upserts = 0;
    const CHUNK = 500;
    for (let i = 0; i < rows.length; i += CHUNK) {
      const slice = rows.slice(i, i + CHUNK);
      const { error } = await admin.from("clientes_ixc").upsert(slice, { onConflict: "id_cliente" });
      if (error) throw new Error(`upsert chunk ${i}: ${error.message}`);
      upserts += slice.length;
    }

    const duracao_ms = Date.now() - t0;
    console.log(`[ixc-sync-clientes] FIM upserts=${upserts} duracao_ms=${duracao_ms}`);

    return new Response(JSON.stringify({
      ok: true,
      total_radusuarios: radAll.length,
      total_clientes_distintos: clienteIds.length,
      upserts,
      duracao_ms,
      pagina_inicial: paginaInicial,
      pagina_final: ultimaPaginaProcessada,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[ixc-sync-clientes] ERRO", msg);
    return new Response(JSON.stringify({ ok: false, erro: msg }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 500,
    });
  }
});
