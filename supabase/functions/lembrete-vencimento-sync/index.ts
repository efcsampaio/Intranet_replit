// lembrete-vencimento-sync
// =====================================================================
// Popula lembrete_vencimento_alvo para as 5 datas de vencimento da K2
// Network (5, 10, 15, 23, 30) considerando janela dos próximos 10 dias.
//
// Regra de disparo (data_disparo):
//   - data_disparo = data_vencimento - 1 dia
//   - se cair no domingo (weekday=0) → subtrai mais 1 dia (sábado)
//   - resultado: seg–sáb (nunca domingo)
//   - ex.: venc 05/07 (domingo) → dispatch 04/07 (sábado)
//
// Filtros:
//   - Ignora contratos que já tenham título em atraso em aberto (K2Cob cuida).
//   - Ignora vencimentos fora dos 5 dias fixos.
//   - Enriquecimento de nome/telefone via IXC (endpoint cliente).
// =====================================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const IXC_BASE = "https://sistemak2.com.br/webservice/v1";
const DIAS_VENCIMENTO_K2 = new Set([5, 10, 15, 23, 30]);
const HORIZONTE_DIAS = 10;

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

// Weekday em SP: Intl para robustez em UTC vs local. 0=Dom..6=Sáb
function weekdaySP(dateISO: string): number {
  const d = new Date(`${dateISO}T12:00:00-03:00`);
  return d.getUTCDay(); // OK: 12:00 SP = 15:00 UTC, mesma data
}

function addDaysISO(dateISO: string, days: number): string {
  const d = new Date(`${dateISO}T12:00:00-03:00`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function calcularDataDisparo(vencISO: string): string {
  let disparo = addDaysISO(vencISO, -1);
  if (weekdaySP(disparo) === 0) {
    // domingo → recua pra sábado
    disparo = addDaysISO(disparo, -1);
  }
  return disparo;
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

  const body = await req.json().catch(() => ({}));
  const dryRun = !!body?.dry_run;
  const horizonte = Number(body?.horizonte_dias) > 0 ? Number(body.horizonte_dias) : HORIZONTE_DIAS;

  // Janela: hoje até hoje+horizonte (SP)
  const nowSP = new Date();
  const hoje = nowSP.toISOString().slice(0, 10);
  const limite = addDaysISO(hoje, horizonte);

  // Puxa títulos em aberto no intervalo
  // Paginação explícita pra evitar limite default de 1000 do PostgREST
  const PAGE = 1000;
  let titulos: any[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data: page, error: tErr } = await supa
      .from("k2cob_titulos_historico")
      .select("ixc_titulo_id, ixc_contract_id, ixc_cliente_id, valor, data_vencimento, data_pagamento, status, dia_vencimento_grupo")
      .gte("data_vencimento", hoje)
      .lte("data_vencimento", limite)
      .is("data_pagamento", null)
      .range(offset, offset + PAGE - 1);
    if (tErr) {
      return new Response(JSON.stringify({ error: tErr.message }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const rows = page ?? [];
    titulos = titulos.concat(rows);
    if (rows.length < PAGE) break;
    if (offset > 200_000) break; // safety
  }

  // Filtra pelos 5 grupos fixos (usa dia_vencimento_grupo pra cobrir vencimentos
  // deslocados p/ próximo dia útil quando o dia original cai em fim de semana/feriado).
  const candidatos = (titulos ?? []).filter((t: any) => {
    const s = String(t.status ?? "").toUpperCase();
    if (s && s !== "A" && s !== "P") return false;
    const grupo = Number(t.dia_vencimento_grupo);
    if (!Number.isFinite(grupo)) return false;
    return DIAS_VENCIMENTO_K2.has(grupo);
  });

  // Pula quem já tem título vencido em aberto (K2Cob) OU já pagou algum
  // título com vencimento no mês corrente (não faz sentido lembrar quem pagou).
  const contractIds = Array.from(new Set(candidatos.map((c: any) => c.ixc_contract_id).filter(Boolean)));
  const contratosEmAtraso = new Set<string>();
  const contratosPagosMes = new Set<string>();
  const iniMesSP = `${hoje.slice(0, 7)}-01`;
  const proxMesSP = (() => {
    const [y, m] = hoje.split("-").map(Number);
    const nm = m === 12 ? 1 : m + 1;
    const ny = m === 12 ? y + 1 : y;
    return `${ny}-${String(nm).padStart(2, "0")}-01`;
  })();
  if (contractIds.length > 0) {
    for (let i = 0; i < contractIds.length; i += 500) {
      const chunk = contractIds.slice(i, i + 500);
      const { data: atrs } = await supa
        .from("k2cob_titulos_historico")
        .select("ixc_contract_id")
        .in("ixc_contract_id", chunk)
        .is("data_pagamento", null)
        .lt("data_vencimento", hoje);
      (atrs ?? []).forEach((r: any) => contratosEmAtraso.add(String(r.ixc_contract_id)));

      const { data: pagos } = await supa
        .from("k2cob_titulos_historico")
        .select("ixc_contract_id")
        .in("ixc_contract_id", chunk)
        .not("data_pagamento", "is", null)
        .gte("data_vencimento", iniMesSP)
        .lt("data_vencimento", proxMesSP);
      (pagos ?? []).forEach((r: any) => contratosPagosMes.add(String(r.ixc_contract_id)));
    }
  }
  const elegiveis = candidatos.filter((t: any) => {
    const cid = String(t.ixc_contract_id);
    return !contratosEmAtraso.has(cid) && !contratosPagosMes.has(cid);
  });

  // Enriquecimento IXC
  const clienteIds = Array.from(new Set(elegiveis.map((c: any) => c.ixc_cliente_id).filter(Boolean)));
  const clientesMap = new Map<string, { nome: string; phone: string }>();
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

  let inseridos = 0;
  let sem_phone = 0;
  const rows = elegiveis.map((t: any) => {
    const info = clientesMap.get(String(t.ixc_cliente_id)) || { nome: "", phone: "" };
    if (!info.phone) sem_phone++;
    const dispISO = calcularDataDisparo(String(t.data_vencimento));
    return {
      ixc_client_id: String(t.ixc_cliente_id ?? ""),
      ixc_contract_id: String(t.ixc_contract_id ?? ""),
      ixc_titulo_id: String(t.ixc_titulo_id ?? ""),
      phone: info.phone,
      client_name: info.nome || null,
      valor: Number(t.valor) || 0,
      data_vencimento: t.data_vencimento,
      data_disparo: dispISO,
      dispatch_status: info.phone ? "pending" : "skipped_no_phone",
    };
  }).filter((r) => r.ixc_contract_id);

  // Dedup: mesmo (ixc_contract_id, data_vencimento) — mantém 1º (menor titulo_id normalmente)
  const seen = new Set<string>();
  const dedupRows = rows.filter((r) => {
    const k = `${r.ixc_contract_id}|${r.data_vencimento}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const dupes = rows.length - dedupRows.length;

  if (!dryRun && dedupRows.length > 0) {
    // Split entre alvos novos e existentes para preservar dispatch_status
    // (e demais estados) dos que já foram processados por dispatches
    // anteriores. Sem isto, o upsert reverte 'sent' → 'pending' e o
    // dispatch envia o mesmo template 2x pro mesmo cliente.
    const contractIds = Array.from(new Set(dedupRows.map((r) => r.ixc_contract_id)));
    const existingKeys = new Set<string>();
    for (let i = 0; i < contractIds.length; i += 500) {
      const chunk = contractIds.slice(i, i + 500);
      const { data: exist, error: selErr } = await supa
        .from("lembrete_vencimento_alvo")
        .select("ixc_contract_id, data_vencimento")
        .in("ixc_contract_id", chunk);
      if (selErr) { console.error("[sync] select existing error:", selErr.message); break; }
      (exist ?? []).forEach((e: any) => existingKeys.add(`${e.ixc_contract_id}|${e.data_vencimento}`));
    }

    const newRows = dedupRows.filter((r) => !existingKeys.has(`${r.ixc_contract_id}|${r.data_vencimento}`));
    const updRows = dedupRows
      .filter((r) => existingKeys.has(`${r.ixc_contract_id}|${r.data_vencimento}`))
      .map(({ dispatch_status, ...rest }) => rest);

    // 1) INSERT dos novos alvos (dispatch_status vem do payload: pending/skipped_no_phone)
    for (let i = 0; i < newRows.length; i += 500) {
      const chunk = newRows.slice(i, i + 500);
      const { error } = await supa.from("lembrete_vencimento_alvo").insert(chunk);
      if (error) { console.error("[sync] insert new error:", error.message); break; }
      inseridos += chunk.length;
    }

    // 2) UPSERT dos existentes SEM dispatch_status (preserva estado atual:
    //    sent, failed, motivo_encerramento, encerrado_bot, etc.)
    for (let i = 0; i < updRows.length; i += 500) {
      const chunk = updRows.slice(i, i + 500);
      const { error } = await supa
        .from("lembrete_vencimento_alvo")
        .upsert(chunk, { onConflict: "ixc_contract_id,data_vencimento" });
      if (error) { console.error("[sync] upsert existing error:", error.message); break; }
    }
  }


  return new Response(
    JSON.stringify({
      ok: true,
      janela: { hoje, limite },
      total_titulos: candidatos.length,
      pulados_em_atraso: candidatos.length - elegiveis.length,
      elegiveis: elegiveis.length,
      sem_phone,
      dedup_dupes: dupes,
      upserted: inseridos,
      dry_run: dryRun,
    }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
});
