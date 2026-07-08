import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function j(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    console.log("🔍 reset-user-password chamado. authHeader?", !!authHeader);
    if (!authHeader) return j(401, { error: "Não autenticado" });

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    console.log("🔧 env presentes:", { url: !!supabaseUrl, service: !!serviceKey, anon: !!anonKey });
    if (!supabaseUrl || !serviceKey || !anonKey) {
      return j(500, { error: "Configuração do servidor ausente (SUPABASE_URL/SERVICE_ROLE_KEY/ANON_KEY)" });
    }

    const supabaseUser = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userRes, error: userErr } = await supabaseUser.auth.getUser();
    if (userErr || !userRes?.user) {
      console.log("❌ getUser falhou:", userErr?.message);
      return j(401, { error: "Sessão inválida", detail: userErr?.message });
    }
    console.log("✅ caller:", userRes.user.id, userRes.user.email);

    const supabaseAdmin = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: isAdminData, error: isAdminErr } = await supabaseAdmin.rpc("is_admin", {
      _user_id: userRes.user.id,
    });
    console.log("✅ is_admin:", isAdminData, "err:", isAdminErr?.message);
    if (isAdminErr) {
      return j(500, { error: "Falha ao validar admin", detail: isAdminErr.message });
    }
    if (!isAdminData) {
      return j(403, { error: "Apenas administradores podem resetar senhas" });
    }

    let body: any;
    try {
      body = await req.json();
    } catch (e) {
      return j(400, { error: "JSON inválido no body" });
    }
    const { user_id, new_password } = body ?? {};
    console.log("📥 body:", { user_id, hasPass: !!new_password, len: new_password?.length });

    if (!user_id || typeof user_id !== "string") {
      return j(400, { error: "user_id é obrigatório" });
    }
    if (!new_password || typeof new_password !== "string" || new_password.length < 6) {
      return j(400, { error: "new_password (mín. 6 caracteres) é obrigatório" });
    }

    const { data: updData, error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(user_id, {
      password: new_password,
    });
    if (updateErr) {
      console.log("❌ updateUserById erro:", updateErr.message, updateErr);
      return j(400, { error: updateErr.message });
    }
    console.log("✅ senha atualizada para", updData?.user?.id);

    const { error: profErr } = await supabaseAdmin
      .from("profiles")
      .update({ must_change_password: true })
      .eq("user_id", user_id);
    if (profErr) {
      console.log("⚠️ must_change_password update falhou:", profErr.message);
    }

    return j(200, { success: true });
  } catch (err) {
    const msg = (err as Error)?.message ?? String(err);
    console.error("💥 exceção:", msg);
    return j(500, { error: msg });
  }
});
