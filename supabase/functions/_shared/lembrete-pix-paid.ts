// Helper compartilhado — checagem de PIX pago no IXC para "Sorte em Dia".
//
// Fix Sprint (fix relatório PIX pagos):
//  - Consulta o TÍTULO ESPECÍFICO do vencimento do alvo (data_vencimento = alvo.data_vencimento),
//    quando não temos o ixc_titulo_id. Se temos ixc_titulo_id, usamos ele diretamente.
//  - Timeout de 8s + 1 retry por chamada ao IXC.
//  - Retorna 3 estados: "paid" | "unpaid" | "unknown"  (erro/timeout => unknown).
//  - Cache monotônico: quando confirma "paid", grava pix_pago_confirmed_at no alvo
//    para que o valor não recue por falha transitória do IXC.

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";
const IXC_TOKEN =
  Deno.env.get("IXC_API_TOKEN") || Deno.env.get("DEVLEM1_API_TOKEN") || "";

export type PaidStatus = "paid" | "unpaid" | "unknown";

export interface AlvoPixInput {
  id: string;
  ixc_contract_id: string | null;
  ixc_titulo_id: string | null;
  data_vencimento: string | null; // YYYY-MM-DD
  pix_pago_confirmed_at: string | null;
}

export interface PixPagosResult {
  pagos: number;
  aguardando: number; // desconhecido (falha/timeout IXC)
  nao_pagos: number;
  detalhes: Array<{ alvo_id: string; status: PaidStatus; source: "cache" | "titulo_id" | "contract+venc" }>;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

async function queryIxc(grid: unknown[], qtype: string, query: string): Promise<any | null> {
  if (!IXC_TOKEN) return null;
  const body = new URLSearchParams({
    qtype,
    query,
    oper: "=", page: "1", rp: "50",
    sortname: "fn_areceber.data_vencimento", sortorder: "asc",
    grid_param: JSON.stringify(grid),
  }).toString();

  const doOne = async () => fetchWithTimeout(
    `${IXC_BASE_URL}/fn_areceber`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${btoa(IXC_TOKEN)}`,
        ixcsoft: "listar",
      },
      body,
    },
    8_000,
  );

  let res: Response | null = null;
  try {
    res = await doOne();
  } catch {
    // 1 retry
    try { res = await doOne(); } catch { return null; }
  }
  if (!res || !res.ok) return null;
  return await res.json().catch(() => null);
}

// Título específico → status = 'A' significa aberto (não pago). Ausência ou status != 'A' = pago.
async function isTituloPaid(alvo: AlvoPixInput): Promise<{ status: PaidStatus; source: "titulo_id" | "contract+venc" }> {
  // 1) Se temos o ID do título, consulta direto.
  if (alvo.ixc_titulo_id) {
    const grid = [
      { TB: "fn_areceber.id", OP: "=", P: String(alvo.ixc_titulo_id) },
    ];
    const j = await queryIxc(grid, "fn_areceber.id", String(alvo.ixc_titulo_id));
    if (!j) return { status: "unknown", source: "titulo_id" };
    const regs = Array.isArray(j?.registros) ? j.registros : [];
    if (regs.length === 0) {
      // Título "sumiu" da listagem de abertos → considerar pago.
      return { status: "paid", source: "titulo_id" };
    }
    const status = String(regs[0]?.status ?? "").toUpperCase();
    return { status: status === "A" ? "unpaid" : "paid", source: "titulo_id" };
  }

  // 2) Fallback: contrato + data_vencimento exata do alvo + status A.
  if (!alvo.ixc_contract_id || !alvo.data_vencimento) {
    return { status: "unknown", source: "contract+venc" };
  }
  const grid = [
    { TB: "fn_areceber.id_contrato", OP: "=", P: String(alvo.ixc_contract_id) },
    { TB: "fn_areceber.data_vencimento", OP: "=", P: alvo.data_vencimento },
    { TB: "fn_areceber.status", OP: "=", P: "A" },
  ];
  const j = await queryIxc(grid, "fn_areceber.id_contrato", String(alvo.ixc_contract_id));
  if (!j) return { status: "unknown", source: "contract+venc" };
  const regs = Array.isArray(j?.registros) ? j.registros : [];
  // regs vazios com status='A' na grid ⇒ não existe título em aberto para aquele venc = pago.
  return { status: regs.length === 0 ? "paid" : "unpaid", source: "contract+venc" };
}

export async function countPixPagosByAlvo(
  admin: { from: (t: string) => any },
  alvos: AlvoPixInput[],
): Promise<PixPagosResult> {
  const detalhes: PixPagosResult["detalhes"] = [];
  let pagos = 0, aguardando = 0, nao_pagos = 0;

  // Cache monotônico primeiro: quem já foi confirmado no passado permanece pago.
  const pendentes: AlvoPixInput[] = [];
  for (const a of alvos) {
    if (a.pix_pago_confirmed_at) {
      pagos++;
      detalhes.push({ alvo_id: a.id, status: "paid", source: "cache" });
    } else {
      pendentes.push(a);
    }
  }

  const paidIds: string[] = [];
  const CONC = 6;
  for (let i = 0; i < pendentes.length; i += CONC) {
    const slice = pendentes.slice(i, i + CONC);
    const results = await Promise.all(slice.map(async (a) => {
      const r = await isTituloPaid(a);
      return { alvo: a, ...r };
    }));
    for (const r of results) {
      detalhes.push({ alvo_id: r.alvo.id, status: r.status, source: r.source });
      if (r.status === "paid") {
        pagos++;
        paidIds.push(r.alvo.id);
      } else if (r.status === "unpaid") {
        nao_pagos++;
      } else {
        aguardando++;
      }
    }
  }

  // Persistência do cache monotônico em BATCH, com await — antes o update era
  // disparado como fire-and-forget (.then sem await) e o runtime do edge encerrava
  // a promise antes do INSERT, fazendo a marcação de "pago" nunca persistir para
  // a maioria dos alvos. Bug identificado ao ver títulos com status='R' no IXC
  // ainda contados como "não pagos" nos relatórios da hora seguinte.
  if (paidIds.length) {
    const nowIso = new Date().toISOString();
    const CHUNK = 200;
    for (let i = 0; i < paidIds.length; i += CHUNK) {
      const slice = paidIds.slice(i, i + CHUNK);
      const { error } = await admin
        .from("lembrete_vencimento_alvo")
        .update({ pix_pago_confirmed_at: nowIso })
        .in("id", slice);
      if (error) console.warn("[pix-cache] batch update falhou", error?.message);
    }
  }

  return { pagos, aguardando, nao_pagos, detalhes };
}
