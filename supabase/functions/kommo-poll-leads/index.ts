// kommo-poll-leads — puxa leads atualizados no Kommo e faz upsert em kommo_leads/contacts/opportunities.
// Cron esperado: a cada 5 min. Chamada manual: POST { since?: ISO string, full?: boolean }
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  kommoConfigured,
  listLeadsUpdatedSince,
  getContactsByIds,
  deriveChannel,
  deriveChannelFromContact,
  extractPhone,
  extractEmail,
  type KommoLead,
  type KommoContact,
} from "../_shared/kommo.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  if (!kommoConfigured()) {
    return json({ error: "KOMMO_ACCESS_TOKEN/KOMMO_SUBDOMAIN não configurados" }, 500);
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  const body = await req.json().catch(() => ({} as { since?: string; full?: boolean }));
  const now = new Date();

  // Janela: usa `since` do body, ou o último `finished_at` de sucesso, ou -30 min por padrão.
  let sinceIso: string;
  if (body.since) {
    sinceIso = body.since;
  } else if (body.full) {
    sinceIso = new Date(now.getTime() - 30 * 24 * 3600 * 1000).toISOString();
  } else {
    const { data: last } = await supabase
      .from("kommo_sync_runs")
      .select("finished_at")
      .eq("job", "poll-leads")
      .eq("status", "ok")
      .order("finished_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    sinceIso = last?.finished_at ?? new Date(now.getTime() - 30 * 60 * 1000).toISOString();
  }
  const sinceUnix = Math.floor(new Date(sinceIso).getTime() / 1000);

  // Abre run.
  const { data: run } = await supabase
    .from("kommo_sync_runs")
    .insert({
      job: "poll-leads",
      window_from: sinceIso,
      window_to: now.toISOString(),
      status: "running",
    })
    .select("id")
    .single();

  let fetched = 0, inserted = 0, updated = 0, errors = 0;
  const allLeads: KommoLead[] = [];
  const contactIds = new Set<number>();

  try {
    // Paginação Kommo v4: max ~250 por página.
    for (let page = 1; page <= 20; page++) {
      const resp = await listLeadsUpdatedSince(sinceUnix, page, 250);
      const leads = resp._embedded?.leads ?? [];
      if (leads.length === 0) break;
      allLeads.push(...leads);
      fetched += leads.length;
      leads.forEach((l) =>
        l._embedded?.contacts?.forEach((c) => contactIds.add(c.id)),
      );
      if (leads.length < 250) break;
    }

    // Upsert kommo_leads
    if (allLeads.length > 0) {
      const rows = allLeads.map((l) => ({
        id: l.id,
        name: l.name,
        pipeline_id: l.pipeline_id,
        status_id: l.status_id,
        responsible_user_id: l.responsible_user_id,
        price: l.price,
        tags: l._embedded?.tags?.map((t) => t.name) ?? [],
        source: deriveChannel(l),
        is_deleted: !!l.is_deleted,
        created_at_kommo: l.created_at ? new Date(l.created_at * 1000).toISOString() : null,
        updated_at_kommo: l.updated_at ? new Date(l.updated_at * 1000).toISOString() : null,
        closed_at_kommo: l.closed_at ? new Date(l.closed_at * 1000).toISOString() : null,
        raw: l as unknown as Record<string, unknown>,
        sync_at: now.toISOString(),
      }));
      // Verifica quais existem antes para contabilizar insert vs update.
      const { data: existing } = await supabase
        .from("kommo_leads")
        .select("id")
        .in("id", rows.map((r) => r.id));
      const existingSet = new Set((existing ?? []).map((r) => r.id));
      inserted = rows.filter((r) => !existingSet.has(r.id)).length;
      updated = rows.length - inserted;

      const { error: upErr } = await supabase.from("kommo_leads").upsert(rows, { onConflict: "id" });
      if (upErr) throw upErr;

      // Cria oportunidades para leads novos.
      const newOpps = rows
        .filter((r) => !existingSet.has(r.id))
        .map((r) => ({
          lead_id: r.id,
          status_elis: "novo" as const,
          channel: r.source,
          pipeline_id: r.pipeline_id,
          status_id: r.status_id,
          first_seen_at: r.created_at_kommo ?? now.toISOString(),
          next_action_at: now.toISOString(),
        }));
      if (newOpps.length > 0) {
        const { error: oppErr } = await supabase
          .from("kommo_opportunities")
          .upsert(newOpps, { onConflict: "lead_id", ignoreDuplicates: true });
        if (oppErr) console.error("[kommo-poll-leads] opportunities upsert error:", oppErr);
      }
    }

    // Mapa contact_id → lead_id, construído a partir dos próprios leads (contatos não retornam leads por padrão).
    const contactToLead = new Map<number, number>();
    allLeads.forEach((l) => {
      const main = l._embedded?.contacts?.find((c) => c.is_main) ?? l._embedded?.contacts?.[0];
      l._embedded?.contacts?.forEach((c) => {
        if (!contactToLead.has(c.id)) contactToLead.set(c.id, l.id);
      });
      if (main) contactToLead.set(main.id, l.id);
    });

    // Upsert contatos
    const contactChannelByLead = new Map<number, string>();
    if (contactIds.size > 0) {
      const ids = Array.from(contactIds);
      const chunks: number[][] = [];
      for (let i = 0; i < ids.length; i += 50) chunks.push(ids.slice(i, i + 50));

      for (const chunk of chunks) {
        try {
          const resp = await getContactsByIds(chunk);
          const contacts = resp._embedded?.contacts ?? [];
          const cRows = contacts.map((c: KommoContact) => {
            const { raw, e164 } = extractPhone(c);
            const leadId = contactToLead.get(c.id) ?? c._embedded?.leads?.[0]?.id ?? null;
            // Deriva canal: 1) tags do contato, 2) custom fields (Origem/Mídia/Campanha), 3) fallback whatsapp se tiver telefone.
            const tagNames = ((c as any)._embedded?.tags ?? []).map((t: any) => String(t.name ?? "").toLowerCase());
            const hay = tagNames.join(" ");
            let ch: string | null = null;
            if (hay.includes("whatsapp") || hay.includes("wpp")) ch = "whatsapp";
            else if (hay.includes("instagram") || hay.includes("insta")) ch = "instagram";
            else if (hay.includes("facebook") || hay.includes("messenger") || /\bfb\b/.test(hay)) ch = "facebook";
            if (!ch) ch = deriveChannelFromContact(c);
            if (!ch && e164) ch = "whatsapp";
            if (ch && leadId && !contactChannelByLead.has(leadId)) contactChannelByLead.set(leadId, ch);
            return {
              id: c.id,
              lead_id: leadId,
              name: c.name,
              first_name: c.first_name,
              last_name: c.last_name,
              responsible_user_id: c.responsible_user_id,
              phone: raw,
              phone_e164: e164,
              email: extractEmail(c),
              raw: c as unknown as Record<string, unknown>,
              sync_at: now.toISOString(),
            };
          });
          if (cRows.length > 0) {
            const { error: cErr } = await supabase
              .from("kommo_contacts")
              .upsert(cRows, { onConflict: "id" });
            if (cErr) console.error("[kommo-poll-leads] contacts upsert error:", cErr);
          }
        } catch (e) {
          errors++;
          console.error("[kommo-poll-leads] contact chunk failed:", (e as Error).message);
        }
      }
    }

    // Atualiza canal em leads/opportunities quando descoberto pelos contatos.
    if (contactChannelByLead.size > 0) {
      for (const [leadId, ch] of contactChannelByLead) {
        await supabase.from("kommo_leads").update({ source: ch }).eq("id", leadId).is("source", null);
        await supabase.from("kommo_opportunities").update({ channel: ch }).eq("lead_id", leadId).is("channel", null);
      }
    }

    await supabase.from("kommo_sync_runs").update({
      fetched, inserted, updated, errors,
      status: "ok",
      finished_at: new Date().toISOString(),
    }).eq("id", run?.id);

    return json({ ok: true, fetched, inserted, updated, errors, since: sinceIso });
  } catch (e) {
    const msg = (e as Error).message ?? String(e);
    console.error("[kommo-poll-leads] fatal:", msg);
    await supabase.from("kommo_sync_runs").update({
      fetched, inserted, updated, errors: errors + 1,
      status: "error", error_msg: msg,
      finished_at: new Date().toISOString(),
    }).eq("id", run?.id);
    return json({ error: msg, fetched, inserted, updated }, 500);
  }
});
