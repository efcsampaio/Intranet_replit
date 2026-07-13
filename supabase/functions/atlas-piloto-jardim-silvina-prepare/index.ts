// atlas-piloto-jardim-silvina-prepare
// Passo 2 do piloto Jardim Silvina (09/07).
// Seleciona até 100 oportunidades dos 8 NAPs, aplica filtros (blacklist,
// sem outreach 30d, telefone válido, dedup), distribui em 5 buckets (20 cada)
// e cria 5 campanhas em pilot_mode (uma por template), prontas para o cron
// disparar em 09/07 09:00 SP.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { loadBlacklist, normalizeBlacklistPhone } from "../_shared/blacklist.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const NAPS = ["3704", "3708", "3711", "3713", "3714", "3720", "3721", "3724"];
const DEFAULT_MAX_LEADS = 100;
const HARD_CAP_MAX_LEADS = 200;

const TEMPLATES: Array<{ id: string; meta_name: string }> = [
  { id: "08ea5bda-bccd-460b-9101-4260ca07ab8e", meta_name: "e_desperta_curiosidade" },
  { id: "293836ad-18fd-4bda-bc42-c8c57cbff160", meta_name: "a__60_dias" },
  { id: "a75ae60e-6e4e-4a0b-8361-fc405d1a2c01", meta_name: "b__chega_de_esperar" },
  { id: "163ff6d0-3aee-4353-b4d2-f380965a737b", meta_name: "c__internet_sem_dor_de_cabea" },
  { id: "8c5938e0-cd08-49cd-90ea-087576d9e576", meta_name: "d__empresa_da_regio" },
];

function normStr(s: unknown) {
  return String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase().replace(/\s+/g, " ");
}
function normNumero(s: unknown) {
  const raw = String(s ?? "").trim().toUpperCase();
  if (!raw || raw === "SN" || raw === "S/N") return "SN";
  return raw.replace(/\s+/g, "");
}
function normCep(s: unknown) { return String(s ?? "").replace(/\D+/g, "").padStart(8, "0").slice(-8); }
function addressKey(a: { cep?: string | null; logradouro?: string | null; numero?: string | null; complemento?: string | null }) {
  return [normCep(a.cep), normStr(a.logradouro), normNumero(a.numero), normStr((a as any).complemento ?? "").replace(/[.,;]/g, "")].join("|");
}

function isValidPhone(raw?: string | null): boolean {
  const d = String(raw ?? "").replace(/\D+/g, "");
  // aceita 10 ou 11 dígitos (BR sem DDI) ou 12/13 (com 55)
  if (d.length === 10 || d.length === 11) return true;
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) return true;
  return false;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "missing authorization" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SUPABASE_ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
    const admin = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // valida admin
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData } = await userClient.auth.getUser();
    const uid = userData?.user?.id;
    if (!uid) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    const { data: role } = await admin.from("user_roles").select("role").eq("user_id", uid).eq("role", "admin").maybeSingle();
    if (!role) return new Response(JSON.stringify({ error: "admin only" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const body = await req.json().catch(() => ({}));
    const dryRun = !!body?.dry_run;
    const MAX_LEADS = Math.min(
      HARD_CAP_MAX_LEADS,
      Math.max(1, Number(body?.max_leads) || DEFAULT_MAX_LEADS),
    );

    // 1) puxa oportunidades NOVO dos 8 NAPs
    const { data: opps, error: oErr } = await admin
      .from("atlas_opportunities" as any)
      .select("id, nap_id, cpf, nome, idade, telefone, whatsapp, logradouro, numero, bairro, cidade, cep, score, confidence, campaign_id, status")
      .in("nap_id", NAPS)
      .eq("status", "NOVO")
      .is("campaign_id", null)
      .order("score", { ascending: false, nullsFirst: false })
      .limit(500);
    if (oErr) throw oErr;

    const oppsArr = (opps ?? []) as any[];
    if (oppsArr.length === 0) {
      return new Response(JSON.stringify({ error: "sem_oportunidades_novo", hint: "rode atlas-piloto-jardim-silvina-refresh antes" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 2) blacklist
    const bl = await loadBlacklist(admin as any);

    // 3) últimos 30d de outreach por telefone
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const { data: recent } = await admin
      .from("client_outreach_log" as any)
      .select("phone")
      .gte("created_at", since);
    const recentPhones = new Set<string>();
    for (const r of (recent ?? []) as any[]) {
      const p = normalizeBlacklistPhone(r?.phone);
      if (p) recentPhones.add(p);
    }

    // 3.1) CPFs já clientes K2 (ativos ou históricos no IXC)
    const cpfs = Array.from(new Set(
      oppsArr.map((o: any) => String(o.cpf ?? "").replace(/\D+/g, "")).filter((c: string) => c.length >= 11)
    ));
    const clientCpfs = new Set<string>();
    const CHUNK = 500;
    for (let i = 0; i < cpfs.length; i += CHUNK) {
      const slice = cpfs.slice(i, i + CHUNK);
      const { data } = await admin.from("clientes_ixc").select("cnpj_cpf").in("cnpj_cpf", slice);
      for (const c of (data ?? []) as any[]) {
        const n = String(c.cnpj_cpf ?? "").replace(/\D+/g, "");
        if (n) clientCpfs.add(n);
      }
    }

    // 4) filtra + dedup por telefone
    const seenPhone = new Set<string>();
    const filtered: any[] = [];
    const stats = { total: oppsArr.length, sem_telefone: 0, telefone_invalido: 0, blacklist: 0, ja_cliente: 0, outreach_recente: 0, dup_telefone: 0, aceitos: 0 };
    for (const o of oppsArr) {
      const raw = o.whatsapp ?? o.telefone;
      if (!raw) { stats.sem_telefone++; continue; }
      if (!isValidPhone(raw)) { stats.telefone_invalido++; continue; }
      const p = normalizeBlacklistPhone(raw);
      if (bl.has({ phone: p })) { stats.blacklist++; continue; }
      const cpfNorm = String(o.cpf ?? "").replace(/\D+/g, "");
      if (cpfNorm && clientCpfs.has(cpfNorm)) { stats.ja_cliente++; continue; }
      if (recentPhones.has(p)) { stats.outreach_recente++; continue; }
      if (seenPhone.has(p)) { stats.dup_telefone++; continue; }
      seenPhone.add(p);
      filtered.push({ ...o, _phone_norm: p });
      if (filtered.length >= MAX_LEADS) break;
    }
    stats.aceitos = filtered.length;

    // idade média + distribuição por NAP
    const idades = filtered.map((f) => Number(f.idade)).filter((n) => Number.isFinite(n) && n > 0);
    const idade_media = idades.length ? Number((idades.reduce((a, b) => a + b, 0) / idades.length).toFixed(1)) : null;
    const per_nap: Record<string, number> = {};
    for (const f of filtered) per_nap[f.nap_id] = (per_nap[f.nap_id] ?? 0) + 1;

    if (dryRun) {
      return new Response(JSON.stringify({
        ok: true, dry_run: true, stats, idade_media, per_nap, total_selecionados: filtered.length,
        distribuicao_prevista: TEMPLATES.map((t, i) => ({
          template: t.meta_name,
          leads: Math.floor(filtered.length / 5) + (i < (filtered.length % 5) ? 1 : 0),
        })),
      }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (filtered.length === 0) {
      return new Response(JSON.stringify({ error: "nenhum_lead_apos_filtros", stats }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 5) round-robin distribuindo entre 5 buckets
    const buckets: any[][] = [[], [], [], [], []];
    for (let i = 0; i < filtered.length; i++) buckets[i % 5].push(filtered[i]);

    // 6) cria 5 campanhas
    const created: Array<Record<string, unknown>> = [];
    for (let i = 0; i < TEMPLATES.length; i++) {
      const tpl = TEMPLATES[i];
      const bucket = buckets[i];
      if (bucket.length === 0) {
        created.push({ template: tpl.meta_name, campaign_id: null, skipped: true, reason: "sem_leads" });
        continue;
      }
      const { data: campaign, error: cErr } = await admin
        .from("atlas_campaigns")
        .insert({
          name: `Piloto Jardim Silvina ${new Date().toISOString().slice(0,10)} — ${tpl.meta_name}`,
          source: "piloto_jardim_silvina",
          source_nap_id: null,
          template_id: tpl.id,
          rules: { napIds: NAPS, age_range: [35, 65], piloto: "jardim_silvina", run_date: new Date().toISOString().slice(0,10) },
          dry_run: false,
          status: "draft",
          created_by: uid,
          metrics_cache: { leads_selecionados: bucket.length },
          pilot_mode: true,
          batch_size: Math.max(20, bucket.length),
          batch_interval_minutes: 10,
          max_leads: bucket.length,
          pilot_confirmed_at: new Date().toISOString(),
          pilot_confirmed_by: uid,
        })
        .select()
        .single();
      if (cErr) throw cErr;

      const leadRows = bucket.map((o) => ({
        campaign_id: campaign.id,
        address_key: addressKey({ cep: o.cep, logradouro: o.logradouro, numero: o.numero, complemento: null }),
        lead_ref: {
          cpf: o.cpf, nome: o.nome, idade: o.idade,
          logradouro: o.logradouro, numero: o.numero, bairro: o.bairro, cidade: o.cidade, cep: o.cep,
          score: o.score, confidence: o.confidence, nap_id: o.nap_id,
          opportunity_id: o.id,
        },
        phone: o._phone_norm,
        whatsapp: o._phone_norm,
        current_stage: "selecionado" as const,
        status: "pending" as const,
      }));
      const { data: leads, error: lErr } = await admin
        .from("atlas_campaign_leads")
        .insert(leadRows)
        .select("id");
      if (lErr) throw lErr;

      await admin.from("atlas_campaign_events").insert({
        campaign_id: campaign.id,
        campaign_lead_id: null,
        event_type: "created",
        payload: { total: leads?.length ?? 0, source: "piloto_jardim_silvina", template: tpl.meta_name },
        created_by: uid,
      });

      // Marca opportunities
      const oppIds = bucket.map((o) => o.id);
      await admin.from("atlas_opportunities" as any)
        .update({ campaign_id: campaign.id, updated_by: uid })
        .in("id", oppIds);

      created.push({
        template: tpl.meta_name, template_id: tpl.id,
        campaign_id: campaign.id, leads: leads?.length ?? 0,
      });
    }

    return new Response(JSON.stringify({
      ok: true,
      stats,
      idade_media,
      per_nap,
      total_selecionados: filtered.length,
      campanhas: created,
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("piloto-jardim-silvina-prepare error:", msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
