// Auth helper: validates JWT and checks the caller has at least one of the required roles.
// Returns { ok: true, userId, roles, admin } on success, or a ready-to-return Response on failure.
import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

function jsonErr(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export type RequireRoleOk = {
  ok: true;
  userId: string;
  email: string | null;
  roles: string[];
  admin: SupabaseClient;
};
export type RequireRoleFail = { ok: false; response: Response };

/**
 * Validates the Authorization header, loads the caller's roles from `user_roles`,
 * and confirms at least one intersects `allowedRoles`. Returns an admin (service_role)
 * client for downstream use.
 */
export async function requireRole(
  req: Request,
  allowedRoles: string[],
): Promise<RequireRoleOk | RequireRoleFail> {
  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
  const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return { ok: false, response: jsonErr(401, { error: "missing_auth" }) };
  }

  const userClient = createClient(SUPABASE_URL, ANON, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user) {
    return { ok: false, response: jsonErr(401, { error: "invalid_token" }) };
  }

  const admin = createClient(SUPABASE_URL, SERVICE);
  const { data: roles } = await admin
    .from("user_roles")
    .select("role")
    .eq("user_id", userData.user.id);
  const roleList = (roles ?? []).map((r: any) => String(r.role));

  if (allowedRoles.length > 0) {
    const allowed = roleList.some((r) => allowedRoles.includes(r));
    if (!allowed) {
      return { ok: false, response: jsonErr(403, { error: "forbidden" }) };
    }
  }

  return {
    ok: true,
    userId: userData.user.id,
    email: userData.user.email ?? null,
    roles: roleList,
    admin,
  };
}
