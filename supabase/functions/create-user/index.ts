import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function friendlyError(msg: string): string {
  const m = msg?.toLowerCase() ?? "";
  if (m.includes("already been registered") || m.includes("already registered") || m.includes("already exists") || m.includes("duplicate")) {
    return "Já existe um usuário cadastrado com este e-mail.";
  }
  if (m.includes("invalid email")) return "E-mail inválido.";
  if (m.includes("password")) return "Senha inválida (mínimo 6 caracteres).";
  return msg || "Erro ao criar usuário.";
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { email, password, name, role: roleArg, must_change_password, queue_keys, model_user_id } = await req.json();

    if (!email || !password) {
      return new Response(
        JSON.stringify({ error: "Email e senha são obrigatórios" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    // Authorization: must be admin or supervisor
    const authHeader = req.headers.get("Authorization") ?? "";
    const jwt = authHeader.replace("Bearer ", "");
    const { data: caller } = await supabaseAdmin.auth.getUser(jwt);
    if (!caller?.user) {
      return new Response(
        JSON.stringify({ error: "Não autenticado." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    const { data: callerRoles } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", caller.user.id);
    const roles = (callerRoles ?? []).map((r: any) => r.role);
    if (!roles.includes("admin") && !roles.includes("supervisor")) {
      return new Response(
        JSON.stringify({ error: "Sem permissão para criar usuários." }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Pre-check duplicate email for clearer messaging
    const { data: existing } = await supabaseAdmin
      .from("profiles")
      .select("id, email")
      .ilike("email", email.trim())
      .maybeSingle();
    if (existing) {
      return new Response(
        JSON.stringify({ error: "Já existe um usuário cadastrado com este e-mail." }),
        { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Resolve model user (if provided) to copy role, sidebar items, permissions and queues
    let effectiveRole: string = roleArg || "comercial";
    let modelProfile: any = null;
    let modelQueueKeys: string[] = Array.isArray(queue_keys)
      ? queue_keys.filter((k: any) => typeof k === "string" && k.length)
      : [];
    let modelExtraRoles: string[] = [];

    if (model_user_id) {
      const { data: mp, error: mpErr } = await supabaseAdmin
        .from("profiles")
        .select("user_id, role, is_leader, team_id, extra_sidebar_items, extra_permissions")
        .eq("user_id", model_user_id)
        .maybeSingle();
      if (mpErr || !mp) {
        return new Response(
          JSON.stringify({ error: "Usuário modelo não encontrado." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      modelProfile = mp;
      effectiveRole = mp.role;

      const { data: mq } = await supabaseAdmin
        .from("k2talks_queue_agents")
        .select("queue_key")
        .eq("user_id", model_user_id)
        .eq("active", true);
      modelQueueKeys = (mq ?? []).map((r: any) => r.queue_key);

      const { data: mr } = await supabaseAdmin
        .from("user_roles")
        .select("role")
        .eq("user_id", model_user_id);
      modelExtraRoles = (mr ?? []).map((r: any) => r.role);
    }

    // Create user with admin API
    const { data: userData, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email: email.trim(),
      password,
      email_confirm: true,
      user_metadata: {
        name: name || email.split("@")[0],
        role: effectiveRole,
        must_change_password: must_change_password ?? false,
      },
    });

    if (createError || !userData?.user) {
      return new Response(
        JSON.stringify({ error: friendlyError(createError?.message ?? "Falha ao criar usuário.") }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const newUserId = userData.user.id;

    // If we have a model, mirror role/sidebar/permissions and user_roles
    if (modelProfile) {
      await supabaseAdmin
        .from("profiles")
        .update({
          role: modelProfile.role,
          is_leader: modelProfile.is_leader ?? false,
          team_id: modelProfile.team_id ?? null,
          extra_sidebar_items: modelProfile.extra_sidebar_items ?? [],
          extra_permissions: modelProfile.extra_permissions ?? [],
        })
        .eq("user_id", newUserId);

      if (modelExtraRoles.length) {
        const rows = modelExtraRoles.map((r) => ({ user_id: newUserId, role: r }));
        await supabaseAdmin.from("user_roles").upsert(rows, { onConflict: "user_id,role" });
      }
    }

    // Assign queues (from model or explicit list) and inherit permissions from their allowed_roles
    const keys: string[] = modelQueueKeys;
    if (keys.length) {
      const { data: queues } = await supabaseAdmin
        .from("k2talks_queues")
        .select("key, allowed_roles")
        .in("key", keys)
        .eq("active", true);

      if (queues?.length) {
        // Insert queue agent rows
        const rows = queues.map((q: any) => ({
          user_id: newUserId,
          queue_key: q.key,
          role_in_queue: "agent",
          active: true,
        }));
        await supabaseAdmin.from("k2talks_queue_agents").upsert(rows, { onConflict: "user_id,queue_key" });

        // Union allowed_roles -> sidebar_items from role_permissions (only when no model provided)
        if (!modelProfile) {
          const roleSet = new Set<string>();
          for (const q of queues) {
            for (const r of q.allowed_roles ?? []) {
              if (r && r !== "admin") roleSet.add(r);
            }
          }
          if (roleSet.size) {
            const { data: perms } = await supabaseAdmin
              .from("role_permissions")
              .select("role, sidebar_items")
              .in("role", Array.from(roleSet));
            const sidebarSet = new Set<string>();
            for (const p of perms ?? []) {
              for (const item of p.sidebar_items ?? []) sidebarSet.add(item);
            }
            for (const k of keys) sidebarSet.add(k);

            if (sidebarSet.size) {
              await supabaseAdmin
                .from("profiles")
                .update({ extra_sidebar_items: Array.from(sidebarSet) })
                .eq("user_id", newUserId);
            }
          }
        }
      }
    }

    return new Response(
      JSON.stringify({ success: true, user_id: newUserId }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: friendlyError((err as Error).message) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
