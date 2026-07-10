// ixc-enriquecer-ingest
// Varre falhas de disparo em várias fontes e faz UPSERT em public.ixc_enriquecer.
// Nunca insere duplicatas (chave: phone + ixc_client_id).
// Roda a cada 30 minutos via pg_cron.
//
// Fontes:
//   - lembrete_vencimento_outreach (wa_status in failed/error)
//   - whatsapp_messages (status in failed/error) — cruza com whatsapp_conversations
//   - k2cob_conversations (status in falha_envio/failed/erro_envio)
//   - renovacao_outreach (status='failed' OR failure_category is not null)
//
// Só considera falhas dos últimos N dias (default 7) para não repopular
// histórico antigo já enriquecido.
//
// POST { days?: number, dry_run?: boolean }

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { normalizeBlacklistPhone } from "../_shared/blacklist.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type Candidate = {
  phone: string;
  ixc_client_id: string | null;
  ixc_contract_id: string | null;
  client_name: string | null;
  status_cliente: string | null;
  source_queue: string;
  last_error_reason: string | null;
  last_error_at: string;
};

// Só um motivo de falha realmente indica número de WhatsApp inválido/mudou:
// [131026] Message undeliverable. Os demais erros (131049 engagement,
// 130472 experimento, 131053 mídia, 131050 opt-out, HTTP 500, ixc_live_check)
// não têm relação com enriquecimento de número — não devem entrar na fila.
function shouldEnqueue(reason: string | null | undefined): boolean {
  if (!reason) return false;
  return reason.startsWith("[131026]");
}

function pushCand(map: Map<string, Candidate>, c: Candidate) {
  if (!shouldEnqueue(c.last_error_reason)) return;
  const phone = normalizeBlacklistPhone(c.phone);
  if (!phone) return;
  const key = `${phone}|${c.ixc_client_id ?? ""}`;
  const existing = map.get(key);
  if (!existing) {
    map.set(key, { ...c, phone });
    return;
  }
  if (c.last_error_at > existing.last_error_at) {
    map.set(key, {
      ...c,
      phone,
      client_name: c.client_name ?? existing.client_name,
      status_cliente: c.status_cliente ?? existing.status_cliente,
      ixc_contract_id: c.ixc_contract_id ?? existing.ixc_contract_id,
      ixc_client_id: c.ixc_client_id ?? existing.ixc_client_id,
    });
  } else {
    existing.client_name ??= c.client_name;
    existing.status_cliente ??= c.status_cliente;
    existing.ixc_contract_id ??= c.ixc_contract_id;
    existing.ixc_client_id ??= c.ixc_client_id;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const body = await req.json().catch(() => ({}));
    const days = Math.max(1, Math.min(30, Number(body?.days ?? 7)));
    const dryRun: boolean = body?.dry_run === true;
    const sinceIso = new Date(Date.now() - days * 86400_000).toISOString();

    const candMap = new Map<string, Candidate>();

    // 1) lembrete_vencimento_outreach
    try {
      const { data } = await admin
        .from("lembrete_vencimento_outreach")
        .select("phone, ixc_contract_id, ixc_client_id, wa_error, created_at, alvo_id")
        .in("wa_status", ["failed", "error"])
        .gte("created_at", sinceIso)
        .limit(5000);
      const alvoIds = Array.from(new Set((data ?? []).map((r: any) => r.alvo_id).filter(Boolean)));
      const nameMap = new Map<string, string>();
      if (alvoIds.length) {
        for (let i = 0; i < alvoIds.length; i += 500) {
          const slice = alvoIds.slice(i, i + 500);
          const { data: alvos } = await admin
            .from("lembrete_vencimento_alvo")
            .select("id, client_name")
            .in("id", slice);
          (alvos ?? []).forEach((a: any) => a.client_name && nameMap.set(a.id, a.client_name));
        }
      }
      for (const r of data ?? []) {
        pushCand(candMap, {
          phone: r.phone,
          ixc_client_id: r.ixc_client_id ? String(r.ixc_client_id) : null,
          ixc_contract_id: r.ixc_contract_id ? String(r.ixc_contract_id) : null,
          client_name: nameMap.get(r.alvo_id) ?? null,
          status_cliente: null,
          source_queue: "lembrete_d1",
          last_error_reason: r.wa_error ?? null,
          last_error_at: r.created_at,
        });
      }
    } catch (e) {
      console.warn("[ingest] lembrete source failed:", e instanceof Error ? e.message : String(e));
    }

    // 2) whatsapp_messages failed → cruza com whatsapp_conversations
    try {
      const { data: msgs } = await admin
        .from("whatsapp_messages")
        .select("conversation_id, error_detail, created_at")
        .in("status", ["failed", "error"])
        .gte("created_at", sinceIso)
        .limit(10000);
      const convIds = Array.from(new Set((msgs ?? []).map((m: any) => m.conversation_id).filter(Boolean)));
      const convMap = new Map<string, any>();
      for (let i = 0; i < convIds.length; i += 500) {
        const slice = convIds.slice(i, i + 500);
        const { data: convs } = await admin
          .from("whatsapp_conversations")
          .select("id, phone, client_name, queue_key")
          .in("id", slice);
        (convs ?? []).forEach((c: any) => convMap.set(c.id, c));
      }
      for (const m of msgs ?? []) {
        const c = convMap.get(m.conversation_id);
        if (!c?.phone) continue;
        pushCand(candMap, {
          phone: c.phone,
          ixc_client_id: null,
          ixc_contract_id: null,
          client_name: c.client_name ?? null,
          status_cliente: null,
          source_queue: c.queue_key ?? "whatsapp",
          last_error_reason: m.error_detail ?? null,
          last_error_at: m.created_at,
        });
      }
    } catch (e) {
      console.warn("[ingest] whatsapp source failed:", e instanceof Error ? e.message : String(e));
    }

    // 3) k2cob_conversations
    try {
      const { data } = await admin
        .from("k2cob_conversations")
        .select("phone, client_name, status, updated_at")
        .in("status", ["falha_envio", "failed", "erro_envio"])
        .gte("updated_at", sinceIso)
        .limit(5000);
      for (const r of data ?? []) {
        pushCand(candMap, {
          phone: r.phone,
          ixc_client_id: null,
          ixc_contract_id: null,
          client_name: r.client_name ?? null,
          status_cliente: null,
          source_queue: "k2cob",
          last_error_reason: r.status ?? null,
          last_error_at: r.updated_at,
        });
      }
    } catch (e) {
      console.warn("[ingest] k2cob source failed:", e instanceof Error ? e.message : String(e));
    }

    // 4) renovacao_outreach failures (colunas: ixc_cliente_id / ixc_contrato_id)
    try {
      const { data } = await admin
        .from("renovacao_outreach")
        .select("phone, ixc_cliente_id, ixc_contrato_id, failure_reason, failure_category, sent_at, status")
        .eq("status", "failed")
        .gte("sent_at", sinceIso)
        .limit(5000);
      for (const r of data ?? []) {
        pushCand(candMap, {
          phone: r.phone,
          ixc_client_id: r.ixc_cliente_id ? String(r.ixc_cliente_id) : null,
          ixc_contract_id: r.ixc_contrato_id ? String(r.ixc_contrato_id) : null,
          client_name: null,
          status_cliente: null,
          source_queue: "renov_ia",
          last_error_reason: r.failure_reason ?? r.failure_category ?? null,
          last_error_at: r.sent_at,
        });
      }
    } catch (e) {
      console.warn("[ingest] renovacao source failed:", e instanceof Error ? e.message : String(e));
    }

    // 5) lembrete_sorte_ultima_chamada_outreach (Sorte em Dia — Última Chamada)
    try {
      const { data } = await admin
        .from("lembrete_sorte_ultima_chamada_outreach")
        .select("phone, wa_error, created_at, alvo_id, wa_status")
        .in("wa_status", ["failed", "error"])
        .gte("created_at", sinceIso)
        .limit(5000);
      const alvoIds = Array.from(new Set((data ?? []).map((r: any) => r.alvo_id).filter(Boolean)));
      const alvoMap = new Map<string, { nome: string | null; cli: string | null; cont: string | null }>();
      for (let i = 0; i < alvoIds.length; i += 500) {
        const slice = alvoIds.slice(i, i + 500);
        const { data: alvos } = await admin
          .from("lembrete_vencimento_alvo")
          .select("id, client_name, ixc_client_id, ixc_contract_id")
          .in("id", slice);
        (alvos ?? []).forEach((a: any) => alvoMap.set(a.id, {
          nome: a.client_name ?? null,
          cli: a.ixc_client_id ? String(a.ixc_client_id) : null,
          cont: a.ixc_contract_id ? String(a.ixc_contract_id) : null,
        }));
      }
      for (const r of data ?? []) {
        const info = alvoMap.get(r.alvo_id) ?? { nome: null, cli: null, cont: null };
        pushCand(candMap, {
          phone: r.phone,
          ixc_client_id: info.cli,
          ixc_contract_id: info.cont,
          client_name: info.nome,
          status_cliente: null,
          source_queue: "sorte_ultima_chamada",
          last_error_reason: r.wa_error ?? r.wa_status ?? null,
          last_error_at: r.created_at,
        });
      }
    } catch (e) {
      console.warn("[ingest] sorte_em_dia source failed:", e instanceof Error ? e.message : String(e));
    }

    // 6) retencao_final_alvo (Retenção Final — Elis)
    try {
      const { data } = await admin
        .from("retencao_final_alvo")
        .select("phone, client_name, ixc_client_id, ixc_contract_id, enrichment_error, updated_at, status")
        .eq("status", "failed")
        .gte("updated_at", sinceIso)
        .limit(5000);
      for (const r of data ?? []) {
        pushCand(candMap, {
          phone: r.phone,
          ixc_client_id: r.ixc_client_id ? String(r.ixc_client_id) : null,
          ixc_contract_id: r.ixc_contract_id ? String(r.ixc_contract_id) : null,
          client_name: r.client_name ?? null,
          status_cliente: null,
          source_queue: "retencao_final",
          last_error_reason: r.enrichment_error ?? null,
          last_error_at: r.updated_at,
        });
      }
    } catch (e) {
      console.warn("[ingest] retencao_final source failed:", e instanceof Error ? e.message : String(e));
    }

    // Enriquecimento via clientes_ixc: preenche client_name + status_cliente
    // (a) por ixc_client_id quando disponível
    // (b) por telefone (contains) como fallback
    try {
      const candArr = Array.from(candMap.values());
      const clientIds = Array.from(new Set(candArr
        .map((c) => c.ixc_client_id)
        .filter(Boolean) as string[]));
      const byClient = new Map<string, { nome: string | null; status: string | null }>();
      for (let i = 0; i < clientIds.length; i += 500) {
        const slice = clientIds.slice(i, i + 500).map((s) => Number(s)).filter(Number.isFinite);
        if (!slice.length) continue;
        const { data: cli } = await admin
          .from("clientes_ixc")
          .select("id_cliente, nome, status_cliente, status_internet")
          .in("id_cliente", slice);
        (cli ?? []).forEach((r: any) => {
          const st = r.status_cliente || r.status_internet || null;
          byClient.set(String(r.id_cliente), { nome: r.nome ?? null, status: st });
        });
      }
      const phones = Array.from(new Set(candArr.map((c) => c.phone).filter(Boolean)));
      const byPhone = new Map<string, { nome: string | null; status: string | null; id_cliente: string | null; id_contrato: string | null }>();
      // Busca por telefone via raw_ixc contém — usa endpoint por id_cliente é caro; aqui usamos ilike em cnpj_cpf indispon.
      // Estratégia simples: buscar contratos_renovacao com esse telefone (já tem cliente_nome + status_contrato)
      for (let i = 0; i < phones.length; i += 200) {
        const slice = phones.slice(i, i + 200);
        const { data: cr } = await admin
          .from("contratos_renovacao")
          .select("cliente_telefone, cliente_nome, status_contrato, status_internet, ixc_cliente_id, ixc_contrato_id")
          .in("cliente_telefone", slice);
        (cr ?? []).forEach((r: any) => {
          if (!r.cliente_telefone) return;
          const st = r.status_contrato || r.status_internet || null;
          const prev = byPhone.get(r.cliente_telefone);
          if (!prev || (!prev.nome && r.cliente_nome)) {
            byPhone.set(r.cliente_telefone, {
              nome: r.cliente_nome ?? prev?.nome ?? null,
              status: st ?? prev?.status ?? null,
              id_cliente: r.ixc_cliente_id ? String(r.ixc_cliente_id) : (prev?.id_cliente ?? null),
              id_contrato: r.ixc_contrato_id ? String(r.ixc_contrato_id) : (prev?.id_contrato ?? null),
            });
          }
        });
      }
      for (const c of candArr) {
        if (c.ixc_client_id) {
          const hit = byClient.get(c.ixc_client_id);
          if (hit) {
            c.client_name ??= hit.nome;
            c.status_cliente ??= hit.status;
          }
        }
        if ((!c.client_name || !c.status_cliente || !c.ixc_client_id) && c.phone) {
          const hit = byPhone.get(c.phone);
          if (hit) {
            c.client_name ??= hit.nome;
            c.status_cliente ??= hit.status;
            c.ixc_client_id ??= hit.id_cliente;
            c.ixc_contract_id ??= hit.id_contrato;
          }
        }
      }
    } catch (e) {
      console.warn("[ingest] ixc enrichment failed:", e instanceof Error ? e.message : String(e));
    }

    const candidates = Array.from(candMap.values());

    if (dryRun) {
      return new Response(JSON.stringify({
        ok: true, dry_run: true, total_candidatos: candidates.length,
        by_source: candidates.reduce((acc: any, c) => {
          acc[c.source_queue] = (acc[c.source_queue] ?? 0) + 1; return acc;
        }, {}),
        sample: candidates.slice(0, 20),
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // UPSERT em lotes. onConflict usa índice único (phone, ixc_client_id) NULLS NOT DISTINCT.
    // Estratégia: para cada candidato, tenta INSERT; se conflitar, faz UPDATE incrementando
    // error_count e atualizando last_error_at/last_error_reason. Não sobrescreve enriched_at.
    let inserted = 0, updated = 0, skippedResolved = 0, errors = 0;
    const CHUNK = 200;
    for (let i = 0; i < candidates.length; i += CHUNK) {
      const slice = candidates.slice(i, i + CHUNK);
      // Busca existentes desse lote
      const phones = slice.map((c) => c.phone);
      const { data: existing } = await admin
        .from("ixc_enriquecer")
        .select("id, phone, ixc_client_id, error_count, enriched_at, first_error_at")
        .in("phone", phones)
        .limit(2000);
      const existMap = new Map<string, any>();
      (existing ?? []).forEach((e: any) => {
        existMap.set(`${e.phone}|${e.ixc_client_id ?? ""}`, e);
      });
      for (const c of slice) {
        const key = `${c.phone}|${c.ixc_client_id ?? ""}`;
        const found = existMap.get(key);
        if (found) {
          if (found.enriched_at) { skippedResolved++; continue; }
          const { error } = await admin
            .from("ixc_enriquecer")
            .update({
              error_count: (found.error_count ?? 1) + 1,
              last_error_at: c.last_error_at,
              last_error_reason: c.last_error_reason,
              source_queue: c.source_queue,
              client_name: c.client_name ?? undefined,
              status_cliente: c.status_cliente ?? undefined,
              ixc_contract_id: c.ixc_contract_id ?? undefined,
            })
            .eq("id", found.id);
          if (error) { errors++; console.warn("[ingest] update err", error.message); }
          else updated++;
        } else {
          const { error } = await admin.from("ixc_enriquecer").insert({
            phone: c.phone,
            ixc_client_id: c.ixc_client_id,
            ixc_contract_id: c.ixc_contract_id,
            client_name: c.client_name,
            status_cliente: c.status_cliente,
            source_queue: c.source_queue,
            first_error_at: c.last_error_at,
            last_error_at: c.last_error_at,
            last_error_reason: c.last_error_reason,
            error_count: 1,
          });
          if (error) {
            // Conflito raro (race): trata como update
            if (String(error.code) === "23505") {
              const { data: again } = await admin
                .from("ixc_enriquecer")
                .select("id, error_count, enriched_at")
                .eq("phone", c.phone)
                .is("ixc_client_id", c.ixc_client_id === null ? null : undefined)
                .eq("ixc_client_id", c.ixc_client_id ?? "")
                .maybeSingle();
              if (again && !again.enriched_at) {
                await admin.from("ixc_enriquecer")
                  .update({
                    error_count: (again.error_count ?? 1) + 1,
                    last_error_at: c.last_error_at,
                    last_error_reason: c.last_error_reason,
                  })
                  .eq("id", again.id);
                updated++;
              } else if (again?.enriched_at) skippedResolved++;
            } else {
              errors++;
              console.warn("[ingest] insert err", error.message);
            }
          } else inserted++;
        }
      }
    }

    // Backfill: enriquece linhas existentes sem client_name/status_cliente
    let backfilled = 0;
    try {
      const { data: gaps } = await admin
        .from("ixc_enriquecer")
        .select("id, phone, ixc_client_id, client_name, status_cliente")
        .or("client_name.is.null,status_cliente.is.null")
        .is("enriched_at", null)
        .limit(3000);
      const list = (gaps ?? []) as any[];
      const cliIds = Array.from(new Set(list.map((r) => r.ixc_client_id).filter(Boolean)));
      const byCli = new Map<string, { nome: string | null; status: string | null }>();
      for (let i = 0; i < cliIds.length; i += 500) {
        const slice = cliIds.slice(i, i + 500).map((s) => Number(s)).filter(Number.isFinite);
        if (!slice.length) continue;
        const { data: cli } = await admin
          .from("clientes_ixc")
          .select("id_cliente, nome, status_cliente, status_internet")
          .in("id_cliente", slice);
        (cli ?? []).forEach((r: any) => byCli.set(String(r.id_cliente), {
          nome: r.nome ?? null,
          status: r.status_cliente ?? r.status_internet ?? null,
        }));
      }
      const phones = Array.from(new Set(list.map((r) => r.phone).filter(Boolean)));
      const byPh = new Map<string, { nome: string | null; status: string | null }>();
      for (let i = 0; i < phones.length; i += 200) {
        const slice = phones.slice(i, i + 200);
        const { data: cr } = await admin
          .from("contratos_renovacao")
          .select("cliente_telefone, cliente_nome, status_contrato, status_internet")
          .in("cliente_telefone", slice);
        (cr ?? []).forEach((r: any) => {
          if (!r.cliente_telefone) return;
          const prev = byPh.get(r.cliente_telefone);
          if (!prev || (!prev.nome && r.cliente_nome)) {
            byPh.set(r.cliente_telefone, {
              nome: r.cliente_nome ?? prev?.nome ?? null,
              status: r.status_contrato ?? r.status_internet ?? prev?.status ?? null,
            });
          }
        });
      }
      for (const row of list) {
        const hit = (row.ixc_client_id && byCli.get(row.ixc_client_id)) || byPh.get(row.phone) || null;
        if (!hit) continue;
        const patch: any = {};
        if (!row.client_name && hit.nome) patch.client_name = hit.nome;
        if (!row.status_cliente && hit.status) patch.status_cliente = hit.status;
        if (Object.keys(patch).length === 0) continue;
        const { error } = await admin.from("ixc_enriquecer").update(patch).eq("id", row.id);
        if (!error) backfilled++;
      }
    } catch (e) {
      console.warn("[ingest] backfill failed:", e instanceof Error ? e.message : String(e));
    }

    return new Response(JSON.stringify({
      ok: true, days, total_candidatos: candidates.length,
      inserted, updated, skipped_resolved: skippedResolved, errors, backfilled,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e: any) {
    console.error("[ixc-enriquecer-ingest]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
