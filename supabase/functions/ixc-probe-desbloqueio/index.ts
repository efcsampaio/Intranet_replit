// Probe endpoints IXC para "Desbloqueio de confiança" (equivalente API).
// GET (safe discovery): POST { discover: true }
// POST tentativas por contrato: POST { ixc_contrato_id: "..." }
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const IXC_BASE = "https://sistemak2.com.br/webservice/v1";

async function call(token: string, method: string, path: string, body: any, ixcHeader?: string, form = false) {
  const headers: Record<string, string> = {
    "Authorization": `Basic ${btoa(token)}`,
    "Content-Type": form ? "application/x-www-form-urlencoded" : "application/json",
  };
  if (ixcHeader) headers["ixcsoft"] = ixcHeader;
  let sent: string | undefined;
  if (body != null) {
    if (form) {
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(body)) p.append(k, String(v));
      sent = p.toString();
    } else {
      sent = JSON.stringify(body);
    }
  }
  const r = await fetch(`${IXC_BASE}${path}`, { method, headers, body: sent });
  const txt = await r.text();
  let parsed: any = null;
  try { parsed = JSON.parse(txt); } catch {}
  return { path, method, ixcHeader, form, status: r.status, body: parsed ?? txt.slice(0, 500) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") || Deno.env.get("IXC_API_TOKEN")!;
  const { ixc_contrato_id, discover } = await req.json().catch(() => ({}));
  const attempts: any[] = [];

  // 1) Discovery: explorar /desbloqueio_confianca (existe) com vários formatos
  if (discover) {
    const cid = String(ixc_contrato_id ?? "");
    const tries: Array<[string, string, any, string?]> = [
      // GET puro
      ["GET",  "/desbloqueio_confianca", null],
      // Listar sem filtro
      ["POST", "/desbloqueio_confianca", { page: "1", rp: "5" }, "listar"],
      // Listar com qtype (padrão IXC)
      ["POST", "/desbloqueio_confianca", { qtype: "id_cliente_contrato", query: cid || "1", oper: "=", page: "1", rp: "5" }, "listar"],
      ["POST", "/desbloqueio_confianca", { qtype: "id_contrato", query: cid || "1", oper: "=", page: "1", rp: "5" }, "listar"],
      ["POST", "/desbloqueio_confianca", { qtype: "id", query: "1", oper: "=", page: "1", rp: "5" }, "listar"],
      // Sem ixcsoft header = criar?
      ["POST", "/desbloqueio_confianca", {}],
      // Descobrir campos (IXC costuma responder com estrutura em erro)
      ["POST", "/desbloqueio_confianca", { grid_param: "[]", page: "1", rp: "5" }, "listar"],
    ];
    for (const [m, p, b, h] of tries) {
      try { attempts.push(await call(TOKEN, m, p, b, h)); }
      catch (e: any) { attempts.push({ method: m, path: p, error: e?.message ?? String(e) }); }
    }
    return new Response(JSON.stringify({ mode: "discover", attempts }, null, 2), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // 2) POST candidates (mutações) — só rodam com contrato de teste
  if (!ixc_contrato_id) {
    return new Response(
      JSON.stringify({ error: "informe ixc_contrato_id ou { discover: true }" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
  const id = String(ixc_contrato_id);
  const candidates: Array<[string, string, any, string?]> = [
    ["POST", `/desbloqueio_confianca`, { id_cliente_contrato: id }],
    ["POST", `/desbloqueio_confianca`, { id_contrato: id }],
    ["POST", `/cliente_contrato_desbloqueio_confianca`, { id_cliente_contrato: id }],
    ["POST", `/liberacao_confianca`, { id_cliente_contrato: id }],
    ["POST", `/cliente_contrato`, { id, acao: "desbloqueio_confianca" }, "desbloqueio_confianca"],
    ["POST", `/cliente_contrato/${id}`, { acao: "desbloqueio_confianca" }],
    ["POST", `/cliente_contrato`, { id }, "desbloqueio_confianca"],
    ["POST", `/cliente_contrato_acesso`, { id_cliente_contrato: id, acao: "desbloqueio_confianca" }],
    ["POST", `/mk_liberacao`, { id_cliente_contrato: id, tipo: "confianca" }],
    ["POST", `/desbloqueio_temporario`, { id_cliente_contrato: id }],
  ];
  for (const [m, p, b, h] of candidates) {
    try { attempts.push(await call(TOKEN, m, p, b, h)); }
    catch (e: any) { attempts.push({ path: p, error: e?.message ?? String(e) }); }
  }
  return new Response(JSON.stringify({ mode: "mutate", ixc_contrato_id: id, attempts }, null, 2), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
