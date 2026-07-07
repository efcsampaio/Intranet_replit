// atlas-opportunities — CRUD do funil de oportunidades comerciais Atlas
// GET    ?nap_id=&status=&campaign_id=&limit=&offset=   → lista
// POST   { nap_id, cpf, ... }                            → Radar insere (status='NOVO')
// PATCH  ?id=123  { status, intent_score, notes, ... }   → Elis/Backoffice atualizam
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
};

const VALID_STATUS = new Set([
  "NOVO",
  "EM_QUALIFICACAO_ELIS",
  "QUALIFICADO_PARA_HANDOFF",
  "INSTALACAO_AGENDADA",
  "CLIENTE",
  "PERDIDO",
  "REABORDAR",
]);

// palavras-chave que forçam handoff automático quando aparecem em notes
const HANDOFF_KEYWORDS = [
  "quero contratar", "contratar", "instalação", "instalacao", "agendar", "agendamento",
  "atendente", "humano", "pessoa", "vendedor", "cpf", "rg", "cadastro", "meus dados",
];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normCpf(s: unknown): string | null {
  const d = String(s ?? "").replace(/\D+/g, "");
  if (d.length !== 11) return null;
  return d;
}

function shouldForceHandoff(payload: {
  status?: string;
  intent_score?: number;
  notes?: string;
}): boolean {
  if ((payload.intent_score ?? 0) >= 70) return true;
  const notes = String(payload.notes ?? "").toLowerCase();
  if (notes && HANDOFF_KEYWORDS.some((k) => notes.includes(k))) return true;
  return false;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace("Bearer ", "");
    const supabase = createClient(SUPABASE_URL, ANON, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

    const { data: { user }, error: authErr } = await supabase.auth.getUser(token);
    if (authErr || !user) return json({ error: "não autenticado" }, 401);

    const url = new URL(req.url);

    // ---------- GET ----------
    if (req.method === "GET") {
      const napId = url.searchParams.get("nap_id");
      const status = url.searchParams.get("status");
      const campaignId = url.searchParams.get("campaign_id");
      const owner = url.searchParams.get("automation_owner");
      const limit = Math.min(Number(url.searchParams.get("limit") ?? 100), 500);
      const offset = Math.max(0, Number(url.searchParams.get("offset") ?? 0));

      let q = supabase
        .from("atlas_opportunities")
        .select("*", { count: "exact" })
        .order("created_at", { ascending: false })
        .range(offset, offset + limit - 1);

      if (napId) q = q.eq("nap_id", String(napId));
      if (status) {
        if (!VALID_STATUS.has(status)) return json({ error: "status inválido" }, 400);
        q = q.eq("status", status);
      }
      if (campaignId) q = q.eq("campaign_id", Number(campaignId));
      if (owner) q = q.eq("automation_owner", owner);

      const { data, error, count } = await q;
      if (error) return json({ error: error.message }, 400);
      return json({ data, count, limit, offset });
    }

    // ---------- POST (Radar cria) ----------
    if (req.method === "POST") {
      const body = await req.json().catch(() => ({}));
      const cpf = normCpf(body?.cpf);
      const napId = body?.nap_id != null ? String(body.nap_id) : "";
      if (!cpf) return json({ error: "cpf inválido (11 dígitos)" }, 400);
      if (!napId) return json({ error: "nap_id obrigatório" }, 400);

      const row: Record<string, unknown> = {
        nap_id: napId,
        campaign_id: body.campaign_id ?? null,
        cpf,
        nome: body.nome ?? null,
        idade: body.idade ?? null,
        telefone: body.telefone ?? null,
        whatsapp: body.whatsapp ?? null,
        logradouro: body.logradouro ?? null,
        numero: body.numero ?? null,
        bairro: body.bairro ?? null,
        cidade: body.cidade ?? null,
        cep: body.cep ?? null,
        origem: body.origem ?? "radar",
        score: body.score ?? null,
        intent_score: body.intent_score ?? 0,
        expected_revenue: body.expected_revenue ?? null,
        confidence: body.confidence ?? null,
        status: "NOVO",
        automation_owner: body.automation_owner ?? "ELIS",
        notes: body.notes ?? null,
        created_by: user.id,
        updated_by: user.id,
      };

      // upsert por (nap_id, cpf) — evita duplicados vindos do Radar
      const { data, error } = await supabase
        .from("atlas_opportunities")
        .upsert(row, { onConflict: "nap_id,cpf", ignoreDuplicates: false })
        .select()
        .single();

      if (error) return json({ error: error.message }, 400);
      return json({ data }, 201);
    }

    // ---------- PATCH (Elis / Backoffice) ----------
    if (req.method === "PATCH") {
      const id = Number(url.searchParams.get("id"));
      if (!Number.isFinite(id)) return json({ error: "id obrigatório" }, 400);
      const body = await req.json().catch(() => ({}));

      const patch: Record<string, unknown> = { updated_by: user.id };
      const allowed = [
        "status", "intent_score", "notes", "handoff_owner_id", "handoff_at",
        "handoff_required", "reason_lost", "first_contact_at", "last_contact_at",
        "converted_at", "automation_owner", "expected_revenue", "confidence",
        "telefone", "whatsapp", "nome",
      ];
      for (const k of allowed) if (k in body) patch[k] = body[k];

      // Validação de status + regra de handoff automático
      if ("status" in patch) {
        if (!VALID_STATUS.has(String(patch.status))) {
          return json({ error: "status inválido" }, 400);
        }
        if (patch.status === "PERDIDO" && !body.reason_lost) {
          return json({ error: "reason_lost obrigatório ao marcar PERDIDO" }, 400);
        }
      }

      // Se Elis está qualificando e detectamos sinais claros → força handoff
      const currentStatus = String(patch.status ?? "");
      if (currentStatus === "EM_QUALIFICACAO_ELIS" && shouldForceHandoff({
        intent_score: Number(body.intent_score ?? 0),
        notes: String(body.notes ?? ""),
      })) {
        patch.status = "QUALIFICADO_PARA_HANDOFF";
        patch.handoff_required = true;
        patch.handoff_at = new Date().toISOString();
      }

      // Se está indo para QUALIFICADO_PARA_HANDOFF, garante flags
      if (patch.status === "QUALIFICADO_PARA_HANDOFF") {
        patch.handoff_required = true;
        if (!patch.handoff_at) patch.handoff_at = new Date().toISOString();
      }

      const { data, error } = await supabase
        .from("atlas_opportunities")
        .update(patch)
        .eq("id", id)
        .select()
        .single();

      if (error) return json({ error: error.message }, 400);
      return json({ data });
    }

    return json({ error: "método não suportado" }, 405);
  } catch (e) {
    console.error("[atlas-opportunities] fatal:", e);
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
