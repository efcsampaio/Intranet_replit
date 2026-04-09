import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface Announcement {
  id: string;
  message: string;
  level: "baixo" | "medio" | "alto";
  active: boolean;
  created_at: string;
  updated_at: string;
}

const ANNOUNCEMENT_QUERY_KEY = ["announcement", "active"];

export function useActiveAnnouncement() {
  return useQuery<Announcement | null>({
    queryKey: ANNOUNCEMENT_QUERY_KEY,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("announcements")
        .select("*")
        .eq("active", true)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error && error.code !== "PGRST116") {
        throw error;
      }
      return (data as Announcement) ?? null;
    },
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

interface UpsertAnnouncementInput {
  id?: string;
  message: string;
  level: "baixo" | "medio" | "alto";
  active: boolean;
}

export function useUpsertAnnouncement() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: UpsertAnnouncementInput) => {
      const { id, message, level, active } = input;
      const now = new Date().toISOString();

      if (active) {
        // Desativar todos os outros antes de ativar este
        await supabase
          .from("announcements")
          .update({ active: false, updated_at: now } as any)
          .eq("active", true);
      }

      if (id) {
        const { data, error } = await supabase
          .from("announcements")
          .update({ message, level, active, updated_at: now } as any)
          .eq("id", id)
          .select()
          .maybeSingle();
        if (error) throw error;
        return data as Announcement;
      } else {
        const { data, error } = await supabase
          .from("announcements")
          .insert({ message, level, active } as any)
          .select()
          .maybeSingle();
        if (error) throw error;
        return data as Announcement;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ANNOUNCEMENT_QUERY_KEY });
    },
  });
}
