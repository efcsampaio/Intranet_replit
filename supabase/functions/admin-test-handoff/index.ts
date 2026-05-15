// Rota administrativa para testar o template handoff_k2.
// Modos:
//  A) POST { installation_contact_id, context }
//  B) POST { phones?: string[], context?, name? }
//     - se phones omitido, dispara para todos os números de handoff cadastrados
//       no CRM (HANDOFF_NUMBERS hardcoded + COMMERCIAL_HANDOFF_NUMBER) + masters ativos
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import {
  getCloudCredentials,
  sendHandoffByContact,
  sendHandoffTemplate,
} from "../_shared/whatsapp-cloud.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

// Lista canônica de números de handoff no CRM (espelha
// supabase/functions/notify-installation-handoff/index.ts).
const HANDOFF_NUMBERS_CRM = ["5511961786502", "5511961813037", "5511978625686"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const body = await req.json().catch(() => ({}));
    const installationContactId: string | undefined =
      body.installation_contact_id ?? body.installationContactId;
    const contexto: string = body.context ?? body.contexto ?? "teste de handoff (disparo manual)";
    const customerName: string = body.name ?? body.customer_name ?? "Equipe K2";

    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(
        JSON.stringify({ error: "WhatsApp Cloud não configurado" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    // Modo A: por installation_contact
    if (installationContactId) {
      const r = await sendHandoffByContact({
        admin, creds, installationContactId, contexto,
      });
      console.log("[admin-test-handoff] by-contact", {
        contact_id: r.contact_id, ok: r.ok, status: r.status, error: r.error,
      });
      return new Response(
        JSON.stringify({
          mode: "by_contact",
          ok: r.ok, status: r.status,
          message_id: r.messageId ?? null,
          contact_id: r.contact_id, contexto, error: r.error ?? null,
        }),
        { status: r.ok ? 200 : 502, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Modo B: por lista de telefones (ou todos os handoffs do CRM + masters)
    let phones: string[] = Array.isArray(body.phones)
      ? body.phones.map((p: unknown) => String(p).replace(/\D/g, "")).filter(Boolean)
      : [];

    if (phones.length === 0) {
      const set = new Set<string>(HANDOFF_NUMBERS_CRM);
      const commercial = (Deno.env.get("COMMERCIAL_HANDOFF_NUMBER") || "").replace(/\D/g, "");
      if (commercial) set.add(commercial);
      const { data: masters } = await admin
        .from("crm_master_contact")
        .select("phone, active")
        .eq("active", true);
      for (const m of masters ?? []) {
        const p = String(m.phone || "").replace(/\D/g, "");
        if (p) set.add(p);
      }
      phones = [...set];
    }

    const results: Array<Record<string, unknown>> = [];
    for (const phone of phones) {
      const r = await sendHandoffTemplate({ creds, phone, customerName, contexto });
      console.log("[admin-test-handoff] phone", {
        phone, ok: r.ok, status: r.status, error: r.error,
      });
      results.push({
        phone,
        ok: r.ok,
        status: r.status,
        message_id: (r as any).messageId ?? null,
        error: r.error ?? null,
      });
    }

    const sent = results.filter((r) => r.ok).length;
    return new Response(
      JSON.stringify({
        mode: "by_phones",
        contexto, customer_name: customerName,
        total: results.length, sent, failed: results.length - sent,
        results,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("[admin-test-handoff] error:", e);
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
