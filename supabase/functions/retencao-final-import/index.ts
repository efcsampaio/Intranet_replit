// retencao-final-import: recebe rows [{ nome, motivo, telefone? }] vindas de XLSX
// processado no client, classifica o motivo, enriquece via clientes_ixc em LOTE
// (1 query agrupada por primeiro nome) e faz insert em lote.
// Requer admin OU cobranca.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type Motivo = "inadimplencia" | "mudanca_endereco" | "insatisfacao" | "outros";

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";

async function ixcRequest(apiToken: string, endpoint: string, payload: Record<string, unknown>): Promise<any> {
  const url = `${IXC_BASE_URL}/${endpoint}`;
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${btoa(apiToken)}`,
    ixcsoft: "listar",
  };
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) {
    params.append(k, typeof v === "string" ? v : JSON.stringify(v));
  }
  const res = await fetch(url, { method: "POST", headers, body: params.toString() });
  const text = await res.text();
  try { return JSON.parse(text); } catch { return null; }
}

function onlyDigits(s?: string | null): string {
  return (s || "").toString().replace(/\D/g, "");
}

async function fetchPhoneFromIxc(apiToken: string, clientId: string): Promise<string | null> {
  try {
    const r = await ixcRequest(apiToken, "cliente", {
      qtype: "cliente.id", query: String(clientId), oper: "=", page: "1", rp: "1",
    });
    const rec = Array.isArray(r?.registros) ? r.registros[0] : null;
    if (!rec) return null;
    const p = onlyDigits(rec.telefone_celular) || onlyDigits(rec.whatsapp) || onlyDigits(rec.telefone_primario) || onlyDigits(rec.fone);
    return p && p.length >= 10 ? p : null;
  } catch {
    return null;
  }
}

function classifyMotivo(raw: string): Motivo {
  const s = (raw || "").toLowerCase();
  if (!s.trim()) return "outros";

  // 1) "Outros" tem prioridade: motivos pessoais/alheios à qualidade do serviço
  //    (problemas pessoais, financeiros, familiares, falecimento, desemprego,
  //     concorrência, sem uso, viagem, etc.) NÃO devem virar insatisfação.
  if (/(problema[s]?\s*pessoa|pessoal|particular|fam[ií]li|doen|sa[úu]de|faleci|[óo]bito|morte|desemprego|sem\s*condi|financeir|dificuldade financeira|concorr|outro\s*provedor|outra\s*operadora|trocou\s*de\s*provedor|trocou\s*de\s*operadora|sem\s*uso|n[aã]o\s*usa|n[aã]o\s*utiliza|pouco\s*uso|viagem|temporari|aposentad|reforma|obra|venda\s*do\s*im[óo]vel|vendeu\s*a\s*casa|desocup|desistiu|cancelamento\s*a\s*pedido|a\s*pedido\s*do\s*cliente|motivo\s*pessoal)/i.test(s)) {
    return "outros";
  }

  if (/(inad|d[ií]vid|atras|fatur|boleto|pix|pagamento|pgto|d[ée]bito|cobran)/i.test(s)) return "inadimplencia";
  if (/(mud|endere|cidade|outra cidade|outro endere|mor[ae] em outro|trocou de end)/i.test(s)) return "mudanca_endereco";
  if (/(insat|reclam|p[eé]ssim|ruim|lent|cai|qued|instabil|oscil|suporte|atendimento|n[aã]o resolve|sem sinal|sem internet|wifi|wi-fi|velocidade|conex[aã]o)/i.test(s)) return "insatisfacao";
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
    const rows: Array<{ nome?: string; motivo?: string; telefone?: string; ixc_id?: string; cpf?: string; contatos?: string[] }> = Array.isArray(body?.rows) ? body.rows : [];
    const autoDispatch: boolean = Boolean(body?.auto_dispatch ?? true);

    if (rows.length === 0) {
      return new Response(JSON.stringify({ error: "no_rows" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (rows.length > 5000) {
      return new Response(JSON.stringify({ error: "too_many_rows", max: 5000 }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const batchId = crypto.randomUUID();

    // Resolve campanha ativa (cria uma se não existir)
    let activeCampaignId: string | null = null;
    {
      const { data: camp } = await admin
        .from("retencao_final_campaigns")
        .select("id")
        .is("encerrada_em", null)
        .order("aberta_em", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (camp?.id) {
        activeCampaignId = camp.id;
      } else {
        const { data: novo } = await admin
          .from("retencao_final_campaigns")
          .insert({ nome: `Campanha ${new Date().toISOString().slice(0, 10)}`, aberta_por: user.id })
          .select("id")
          .single();
        activeCampaignId = novo?.id ?? null;
      }
    }

    // Normaliza linhas, coleta primeiros nomes únicos
    const normalized = rows.map((r) => {
      const nome = (r.nome || "").trim();
      const motivoRaw = (r.motivo || "").trim();
      const contatos = Array.isArray(r.contatos) && r.contatos.length
        ? r.contatos.map((c) => digits(c)).filter((p) => p.length >= 10)
        : (digits(r.telefone) ? [digits(r.telefone)] : []);
      return {
        nome,
        motivoRaw,
        ixcIdHint: digits(r.ixc_id) || null,
        cpf: digits(r.cpf) || null,
        contatos,
        phoneOverride: contatos[0] || "",
        fallbackPhones: contatos.slice(1),
        nomeNorm: normalizeName(nome),
        firstName: normalizeName(nome).split(" ")[0] || "",
        motivo: classifyMotivo(motivoRaw),
      };
    });

    const validRows = normalized.filter((n) => n.nome);
    const skipped: any[] = normalized
      .filter((n) => !n.nome)
      .map((n) => ({ row: n, reason: "nome_vazio" }));

    // === Enrichment: prioriza ID IXC da planilha (resolve homônimos) ===
    // Linhas com ixc_id viram lookup direto. Linhas sem ixc_id caem no fuzzy por nome.
    const rowsWithId = validRows.filter((r) => r.ixcIdHint);
    const rowsWithoutId = validRows.filter((r) => !r.ixcIdHint);
    const ixcByClientId = new Map<string, any>();

    // Lookup direto por id_cliente (chunks grandes; in-list)
    const uniqueIds = Array.from(new Set(rowsWithId.map((r) => r.ixcIdHint!).filter(Boolean)));
    const ID_CHUNK = 500;
    for (let i = 0; i < uniqueIds.length; i += ID_CHUNK) {
      const chunk = uniqueIds.slice(i, i + ID_CHUNK);
      const { data: byIdRows, error: byIdErr } = await admin
        .from("clientes_ixc")
        .select("id_cliente, id_contrato, nome, cidade, endereco, status_internet, status_cliente")
        .in("id_cliente", chunk);
      if (byIdErr) {
        console.warn("[retencao-final-import] id lookup error:", byIdErr.message);
        continue;
      }
      for (const c of byIdRows ?? []) {
        const key = String(c.id_cliente);
        const prev = ixcByClientId.get(key);
        // Para múltiplos contratos do mesmo cliente: preferir ativo
        if (!prev || (prev.status_internet === "C" && c.status_internet !== "C")) {
          ixcByClientId.set(key, c);
        }
      }
    }

    // Fuzzy por nome apenas para linhas sem ixc_id
    const firstNames = Array.from(new Set(rowsWithoutId.map((r) => r.firstName).filter(Boolean)));
    const ixcByNorm = new Map<string, any>();
    const ixcByFirst = new Map<string, any[]>();

    const FETCH_CHUNK = 15;
    for (let i = 0; i < firstNames.length; i += FETCH_CHUNK) {
      const chunk = firstNames
        .slice(i, i + FETCH_CHUNK)
        .map((f) => f.replace(/[^A-Z0-9]/g, ""))
        .filter(Boolean);
      if (!chunk.length) continue;
      const pattern = `^(${chunk.join("|")})( |$)`;
      const { data: candidates, error: candErr } = await admin
        .from("clientes_ixc")
        .select("id_cliente, id_contrato, nome, cidade, endereco, status_internet, status_cliente")
        .filter("nome", "imatch", pattern)
        .limit(10000);

      if (candErr) {
        console.warn("[retencao-final-import] enrichment chunk error:", candErr.message);
        continue;
      }

      for (const c of candidates ?? []) {
        const norm = normalizeName(c.nome);
        const first = norm.split(" ")[0];
        const prev = ixcByNorm.get(norm);
        if (!prev || (prev.status_internet === "C" && c.status_internet !== "C")) {
          ixcByNorm.set(norm, c);
        }
        if (first) {
          const arr = ixcByFirst.get(first) ?? [];
          arr.push(c);
          ixcByFirst.set(first, arr);
        }
      }
    }

    // Resolve ixc para cada linha
    const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") || "";
    type Pending = { r: typeof validRows[number]; ixc: any | null };
    const pendings: Pending[] = [];
    for (const r of validRows) {
      let ixc: any = null;
      if (r.ixcIdHint) {
        ixc = ixcByClientId.get(r.ixcIdHint) ?? null;
      }
      if (!ixc) {
        ixc = ixcByNorm.get(r.nomeNorm) ?? null;
      }
      if (!ixc) {
        const candidates = ixcByFirst.get(r.firstName) ?? [];
        const tA = new Set(r.nomeNorm.split(" "));
        const scored = candidates
          .map((c) => {
            const tB = normalizeName(c.nome).split(" ");
            const hits = tB.filter((t) => tA.has(t)).length;
            return { c, score: tB.length >= 2 ? hits / tB.length : 0 };
          })
          .filter((x) => x.score >= 0.6)
          .sort((a, b) => b.score - a.score);
        const preferred = scored.find((x) => x.c.status_internet !== "C") ?? scored[0];
        ixc = preferred?.c ?? null;
      }
      pendings.push({ r, ixc });
    }

    // Enriquecimento de TELEFONE via IXC API somente quando a planilha NÃO trouxe contato.
    // (Se veio CONTATO 1, ele tem prioridade absoluta — instrução do usuário.)
    const phoneByClientId = new Map<string, string | null>();
    if (IXC_TOKEN) {
      const idsNeedingPhone = Array.from(new Set(
        pendings
          .filter((p) => !p.r.phoneOverride && p.ixc?.id_cliente)
          .map((p) => String(p.ixc.id_cliente)),
      ));
      const CONCURRENCY = 6;
      for (let i = 0; i < idsNeedingPhone.length; i += CONCURRENCY) {
        const slice = idsNeedingPhone.slice(i, i + CONCURRENCY);
        const results = await Promise.all(slice.map((id) => fetchPhoneFromIxc(IXC_TOKEN, id)));
        slice.forEach((id, idx) => phoneByClientId.set(id, results[idx]));
      }
    }

    const payloads: any[] = [];
    for (const { r, ixc } of pendings) {
      const clientIdStr = ixc?.id_cliente ? String(ixc.id_cliente) : (r.ixcIdHint || null);
      const ixcPhone = clientIdStr ? (phoneByClientId.get(clientIdStr) ?? null) : null;
      const phone = r.phoneOverride || ixcPhone || "";

      payloads.push({
        client_name: r.nome,
        cpf_cnpj: r.cpf,
        motivo_categoria: r.motivo,
        motivo_raw: r.motivoRaw || null,
        import_batch_id: batchId,
        campaign_id: activeCampaignId,
        imported_by: user.id,
        ixc_client_id: clientIdStr,
        ixc_contract_id: ixc?.id_contrato ? String(ixc.id_contrato) : null,
        city: ixc?.cidade ?? null,
        phone: phone || null,
        fallback_phones: r.fallbackPhones,
        status: phone ? "ready" : "pending_enrichment",
        scheduled_send_at: phone && autoDispatch ? new Date().toISOString() : null,
        enrichment_error: ixc
          ? (phone ? null : "telefone_nao_encontrado")
          : (r.ixcIdHint ? "id_ixc_nao_encontrado" : "cliente_nao_encontrado_no_ixc"),
      });
    }

    // Insert em LOTE (chunks de 500)
    const inserted: any[] = [];
    const INSERT_CHUNK = 500;
    for (let i = 0; i < payloads.length; i += INSERT_CHUNK) {
      const chunk = payloads.slice(i, i + INSERT_CHUNK);
      const { data: ins, error: insErr } = await admin
        .from("retencao_final_alvo")
        .insert(chunk)
        .select("id, client_name, status");
      if (insErr) {
        console.error("[retencao-final-import] insert chunk error:", insErr.message);
        for (const p of chunk) skipped.push({ row: { nome: p.client_name }, reason: insErr.message });
        continue;
      }
      inserted.push(...(ins ?? []));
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
