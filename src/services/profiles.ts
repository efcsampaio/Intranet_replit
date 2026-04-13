import { supabase } from "@/integrations/supabase/client";
import type { UserRole } from "@/contexts/AuthContext";

export interface ProfileRecord {
  user_id: string;
  name: string;
  email: string;
  role: UserRole;
  department: string | null;
  ixc_funcionario_id: string | null;
  must_change_password: boolean;
  created_at?: string;
}

export interface UpdateProfileInput {
  user_id: string;
  name?: string;
  role?: UserRole;
  department?: string | null;
  ixc_funcionario_id?: string | null;
}

export const profilesService = {
  async listAll(): Promise<ProfileRecord[]> {
    const { data, error } = await supabase
      .from("profiles")
      .select("user_id, name, email, role, department, ixc_funcionario_id, must_change_password, created_at")
      .order("name", { ascending: true });

    if (error) throw error;
    return (data ?? []) as unknown as ProfileRecord[];
  },

  async update(input: UpdateProfileInput): Promise<void> {
    const { user_id, ...fields } = input;
    const { error } = await supabase
      .from("profiles")
      .update(fields as any)
      .eq("user_id", user_id);

    if (error) throw error;
  },
};
