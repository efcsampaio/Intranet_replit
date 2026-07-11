// atlas-kommo-pilot-enqueue — seleciona leads Kommo frios e enfileira como
// campanha Atlas em modo piloto (kommo_reengaje).
//
// Regras:
//   - canal = 'whatsapp'
//   - first_seen_at < now() - 15 dias
//   - status_elis NOT IN ('vendido','handoff','pronto_para_venda')
//   - lead.name/telefone não bate com cliente já existente na base
//   - telefone sem conversa ativa em aberto no WhatsApp
//   - telefone válido (E.164 BR)
//   - não está na crm_blacklist / crm_optout
//   - cooldown 60d: sem envio anterior em crm_outbound_log com queue_key='kommo_reengaje'
//   - cap max_leads (default 50)
//
// Modos:
//   mode='preview' → retorna contagens + amostra sem gravar nada.
//   mode='arm'     → cria atlas_campaign(pilot_mode, dry_run=true) e insere
//                    atlas_campaign_leads com template A/B por lead.
//                    A confirmação real fica no fluxo já existente
//                    (atlas-maestro-pilot-confirm / dispatch-batch).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { loadBlacklist, normalizeBlacklistPhone } from "../_shared/blacklist.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface Payload {
  mode: "preview" | "arm";
  max_leads?: number;
  template_a_id?: string | null; // com {{1}} = nome
  template_b_id?: string | null; // sem variável ("Oi!")
  campaign_name?: string;
}

const COOLDOWN_DAYS = 60;
const COLD_DAYS = 15;
const DEFAULT_MAX = 50;

function normName(s: string | null | undefined) {
  return (s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

function firstNameOk(name: string | null | undefined): string | null {
  const n = (name ?? "").trim();
  if (!n) return null;
  const first = n.split(/\s+/)[0];
  // considera "nome de verdade" só se >=3 chars e alfabético
  if (first.length < 3) return null;
  if (!/^[A-Za-zÀ-ÿ'’-]+$/.test(first)) return null;
  return first;
}

function phoneVariants(phone: string | null | undefined) {
  const digits = String(phone ?? "").replace(/\D+/g, "");
  const variants = new Set<string>();
  if (!digits) return variants;
  variants.add(digits);
  if (digits.startsWith("55") && digits.length > 11) variants.add(digits.slice(2));
  else variants.add(`55${digits}`);
  return variants;
}

function isClosedConversation(status: string | null | undefined) {
  return ["closed", "encerrada", "encerrado", "finalizada", "finalizado", "finished", "resolved", "resolvida", "resolvido"]
    .includes(String(status ?? "").trim().toLowerCase());
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const body = (await req.json()) as Payload;
    const mode = body.mode ?? "preview";
    const maxLeads = Math.max(1, Math.min(500, body.max_leads ?? DEFAULT_MAX));

    // 1) Puxa oportunidades candidatas (whatsapp, frias, status não fechado)
    const cutoffIso = new Date(Date.now() - COLD_DAYS * 24 * 3600 * 1000).toISOString();
    const { data: opps, error: oppErr } = await admin
      .from("kommo_opportunities")
      .select("id, lead_id, channel, status_elis, first_seen_at")
      .eq("channel", "whatsapp")
      .lt("first_seen_at", cutoffIso)
      .not("status_elis", "in", "(vendido,handoff,pronto_para_venda)")
      .order("first_seen_at", { ascending: true })
      .limit(2000);
    if (oppErr) throw oppErr;
    const opportunities = opps ?? [];

    if (opportunities.length === 0) {
      return new Response(JSON.stringify({
        mode, kept: 0, sample: [],
        counts: { candidates: 0, no_phone: 0, invalid_phone: 0, is_client: 0, is_client_phone: 0, active_conversation: 0, active_renovacao: 0, blacklist: 0, cooldown: 0, kept: 0 },
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // 2) Carrega contatos (nome+telefone) e leads (nome fallback)
    const leadIds = Array.from(new Set(opportunities.map((o) => o.lead_id).filter(Boolean)));
    const [{ data: contacts }, { data: leads }] = await Promise.all([
      admin.from("kommo_contacts").select("lead_id, name, first_name, phone, phone_e164").in("lead_id", leadIds),
      admin.from("kommo_leads").select("id, name").in("id", leadIds),
    ]);
    const contactByLead = new Map<number, any>();
    (contacts ?? []).forEach((c: any) => contactByLead.set(c.lead_id, c));
    const leadNameById = new Map<number, string>();
    (leads ?? []).forEach((l: any) => leadNameById.set(l.id, l.name ?? ""));

    // 3) Match IXC por nome (batch RPC)
    const namesForIxc = Array.from(new Set(
      opportunities
        .map((o) => (contactByLead.get(o.lead_id)?.name ?? leadNameById.get(o.lead_id) ?? "").trim())
        .filter(Boolean),
    ));
    let ixcHits = new Set<string>();
    if (namesForIxc.length) {
      const { data: matches } = await (admin as any).rpc("match_ixc_by_names", { names: namesForIxc });
      (matches ?? []).forEach((m: any) => ixcHits.add(String(m.match_key ?? "").toUpperCase()));
    }

    // 4) Blacklist + optout
    const bl = await loadBlacklist(admin);
    // Cooldown: telefones enviados nos últimos 60d com queue_key='kommo_reengaje'
    const cooldownSince = new Date(Date.now() - COOLDOWN_DAYS * 24 * 3600 * 1000).toISOString();
    const { data: recentSends } = await admin
      .from("crm_outbound_log")
      .select("phone")
      .eq("queue_key", "kommo_reengaje")
      .eq("status", "sent")
      .gte("sent_at", cooldownSince);
    const cooldownPhones = new Set<string>((recentSends ?? []).map((r: any) => String(r.phone)));

    // Conversas ativas/handoff em qualquer fluxo da K2 Network: não reabordar.
    const candidatePhoneVariants = new Set<string>();
    for (const c of (contacts ?? []) as any[]) {
      const phone = normalizeBlacklistPhone(c?.phone_e164 ?? c?.phone ?? "");
      if (!phone) continue;
      phoneVariants(phone).forEach((p) => candidatePhoneVariants.add(p));
    }
    const activeConversationPhones = new Set<string>();
    const candidatePhoneList = Array.from(candidatePhoneVariants);
    for (let i = 0; i < candidatePhoneList.length; i += 500) {
      const chunk = candidatePhoneList.slice(i, i + 500);
      const { data: convs, error } = await admin
        .from("whatsapp_conversations")
        .select("phone,status,human_handoff")
        .in("phone", chunk);
      if (error) throw error;
      for (const conv of (convs ?? []) as any[]) {
        if (conv?.human_handoff === true || !isClosedConversation(conv?.status)) {
          phoneVariants(conv?.phone).forEach((p) => activeConversationPhones.add(p));
        }
      }
    }

    // 4c) Fluxo ativo de Renovação (Cecília) nos últimos 7 dias — evitar
    // sobreposição de personas no mesmo número.
    const renovSince = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
    const activeRenovPhones = new Set<string>();
    {
      const { data: renovOut } = await admin
        .from("renovacao_outreach")
        .select("phone")
        .gte("sent_at", renovSince);
      for (const r of (renovOut ?? []) as any[]) {
        phoneVariants(r?.phone).forEach((p) => activeRenovPhones.add(p));
      }
      const { data: renovConvs } = await admin
        .from("whatsapp_conversations")
        .select("phone")
        .eq("queue_key", "renovacao")
        .gte("last_message_at", renovSince);
      for (const c of (renovConvs ?? []) as any[]) {
        phoneVariants(c?.phone).forEach((p) => activeRenovPhones.add(p));
      }
    }

    // 4b) Telefones de clientes K2 (installation_contacts) — dedup por telefone.
    // Nome no Kommo é apelido/primeiro nome e não bate com cadastro IXC; a única
    // fonte confiável para "já é cliente" é o telefone. Buscamos em blocos pra
    // não estourar payload.
    const clientPhones = new Set<string>();
    {
      const pageSize = 1000;
      for (let from = 0; ; from += pageSize) {
        const { data: rows, error } = await admin
          .from("installation_contacts")
          .select("phone")
          .not("phone", "is", null)
          .range(from, from + pageSize - 1);
        if (error) throw error;
        if (!rows || rows.length === 0) break;
        for (const r of rows as any[]) {
          const digits = String(r.phone ?? "").replace(/\D+/g, "");
          if (!digits) continue;
          phoneVariants(digits).forEach((p) => clientPhones.add(p));
        }
        if (rows.length < pageSize) break;
      }
    }

    const counts = { candidates: opportunities.length, no_phone: 0, invalid_phone: 0, is_client: 0, is_client_phone: 0, active_conversation: 0, active_renovacao: 0, blacklist: 0, cooldown: 0, kept: 0 };
    const kept: Array<{
      opp_id: string; lead_id: number; name: string; phone: string; first_seen_at: string; variant: "A" | "B"; first_name: string | null;
    }> = [];

    for (const opp of opportunities) {
      const contact = contactByLead.get(opp.lead_id);
      const name = (contact?.name ?? leadNameById.get(opp.lead_id) ?? "").trim();
      const rawPhone = contact?.phone_e164 ?? contact?.phone ?? "";
      if (!rawPhone) { counts.no_phone++; continue; }
      const phone = normalizeBlacklistPhone(rawPhone);
      if (!phone) { counts.invalid_phone++; continue; }

      const key = normName(name);
      if (key && ixcHits.has(key)) { counts.is_client++; continue; }
      const variants = phoneVariants(phone);
      if (Array.from(variants).some((p) => clientPhones.has(p))) { counts.is_client_phone++; continue; }
      if (Array.from(variants).some((p) => activeConversationPhones.has(p))) { counts.active_conversation++; continue; }
      if (Array.from(variants).some((p) => activeRenovPhones.has(p))) { counts.active_renovacao++; continue; }
      if (bl.has({ phone, clientId: null, contractId: null })) { counts.blacklist++; continue; }
      if (cooldownPhones.has(phone)) { counts.cooldown++; continue; }

      const first = firstNameOk(contact?.first_name ?? name);
      kept.push({
        opp_id: opp.id,
        lead_id: opp.lead_id,
        name: name || "(sem nome)",
        phone,
        first_seen_at: opp.first_seen_at,
        variant: first ? "A" : "B",
        first_name: first,
      });
      if (kept.length >= maxLeads) break;
    }
    counts.kept = kept.length;

    // Preview → devolve amostra e sai
    if (mode === "preview") {
      return new Response(JSON.stringify({
        mode: "preview",
        counts,
        variant_split: {
          A: kept.filter((k) => k.variant === "A").length,
          B: kept.filter((k) => k.variant === "B").length,
        },
        sample: kept.slice(0, 10).map((k) => ({
          name: k.name, phone: k.phone, first_seen_at: k.first_seen_at, variant: k.variant, first_name: k.first_name,
        })),
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // === ARM: valida templates e cria campanha + leads ===
    if (!body.template_a_id && !body.template_b_id) {
      return new Response(JSON.stringify({ error: "template_a_id and/or template_b_id required for arm mode" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    // Pelo menos um template precisa cobrir cada variante
    const needA = kept.some((k) => k.variant === "A");
    const needB = kept.some((k) => k.variant === "B");
    if (needA && !body.template_a_id) {
      return new Response(JSON.stringify({ error: "template_a_id required (há leads com nome real)" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (needB && !body.template_b_id) {
      return new Response(JSON.stringify({ error: "template_b_id required (há leads sem nome válido)" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    // Se um foi omitido, cai no outro
    const tplA = body.template_a_id ?? body.template_b_id!;
    const tplB = body.template_b_id ?? body.template_a_id!;

    if (kept.length === 0) {
      return new Response(JSON.stringify({ error: "no leads to enqueue", counts }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const nowIso = new Date().toISOString();
    const campaignName = body.campaign_name ?? `Piloto Kommo Reengaje ${nowIso.slice(0, 10)}`;
    const { data: campaign, error: campErr } = await admin
      .from("atlas_campaigns")
      .insert({
        name: campaignName,
        source: "kommo_reengaje",
        source_nap_id: null,
        status: "ready",
        pilot_mode: true,
        dry_run: true, // fica em dry até pilot_confirmed_at ser setado
        template_id: tplA, // padrão da campanha; cada lead sobrescreve
        batch_size: 25,
        batch_interval_minutes: 10,
        max_leads: kept.length,
      })
      .select("*")
      .single();
    if (campErr) throw campErr;

    // Insere leads em blocos de 100
    const rows = kept.map((k) => ({
      campaign_id: campaign.id,
      lead_ref: { source: "kommo", lead_id: k.lead_id, opportunity_id: k.opp_id, nome: k.name, first_name: k.first_name },
      phone: k.phone,
      whatsapp: k.phone,
      current_stage: "selecionado",
      status: "pending",
      template_id: k.variant === "A" ? tplA : tplB,
    }));
    for (let i = 0; i < rows.length; i += 100) {
      const chunk = rows.slice(i, i + 100);
      const { error: insErr } = await admin.from("atlas_campaign_leads").insert(chunk);
      if (insErr) throw insErr;
    }
    await admin.from("atlas_campaign_events").insert({
      campaign_id: campaign.id,
      event_type: "pilot_enqueued",
      payload: { source: "kommo_reengaje", counts, variant_split: { A: needA ? rows.filter(r => r.template_id === tplA).length : 0, B: needB ? rows.filter(r => r.template_id === tplB).length : 0 } },
    });

    return new Response(JSON.stringify({
      mode: "arm",
      campaign_id: campaign.id,
      campaign_name: campaign.name,
      enqueued: rows.length,
      counts,
      note: "Campanha criada em pilot_mode + dry_run. Abra o Piloto Atlas para confirmar e iniciar disparos reais.",
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (err: any) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("atlas-kommo-pilot-enqueue error:", msg, err);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
