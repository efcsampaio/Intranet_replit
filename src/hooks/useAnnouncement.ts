import { useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface Announcement {
  id: string;
  message: string;
  level: "baixo" | "medio" | "alto";
  active: boolean;
  created_at: string;
  updated_at: string;
  created_by: string | null;
}

const ANNOUNCEMENT_QUERY_KEY = ["announcement", "active"];
const ALL_ANNOUNCEMENTS_KEY = ["announcements", "all"];

export function useActiveAnnouncement() {
  const queryClient = useQueryClient();

  // Realtime: invalidate queries whenever announcements table changes
  useEffect(() => {
    const channel = supabase
      .channel(`announcements-realtime-${Math.random().toString(36).slice(2)}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "announcements" },
        () => {
          queryClient.invalidateQueries({ queryKey: ANNOUNCEMENT_QUERY_KEY });
          queryClient.invalidateQueries({ queryKey: ALL_ANNOUNCEMENTS_KEY });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [queryClient]);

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
    staleTime: 5_000,
    refetchInterval: 30_000,
  });
}

export function useAllAnnouncements() {
  return useQuery<Announcement[]>({
    queryKey: ALL_ANNOUNCEMENTS_KEY,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("announcements")
        .select("*")
        .order("created_at", { ascending: false });

      if (error) throw error;
      return (data as Announcement[]) ?? [];
    },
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

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Usuário não autenticado");

      if (active) {
        await supabase
          .from("announcements")
          .update({ active: false, updated_at: now } as any)
          .eq("active", true);
      }

      let saved: Announcement;
      if (id) {
        const { data, error } = await supabase
          .from("announcements")
          .update({ message, level, active, updated_at: now } as any)
          .eq("id", id)
          .select()
          .maybeSingle();
        if (error) throw error;
        saved = data as Announcement;
      } else {
        const { data, error } = await supabase
          .from("announcements")
          .insert({ message, level, active, created_by: user.id } as any)
          .select()
          .maybeSingle();
        if (error) throw error;
        saved = data as Announcement;
      }

      // Auto-trigger push notification when an announcement is active
      if (active && saved) {
        try {
          await supabase.functions.invoke("send-push", {
            body: {
              title:
                level === "alto"
                  ? "🔴 URGENTE – K2 Intranet"
                  : level === "medio"
                  ? "⚠️ Atenção – K2 Intranet"
                  : "💬 Aviso – K2 Intranet",
              body: message,
              level,
              url: "/",
            },
          });
        } catch (pushErr) {
          console.warn("[announcement] push dispatch failed", pushErr);
        }
      }

      return saved;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ANNOUNCEMENT_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ALL_ANNOUNCEMENTS_KEY });
    },
  });
}

export function useDeactivateAnnouncement() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (announcementId: string) => {
      const now = new Date().toISOString();
      const { data, error } = await supabase
        .from("announcements")
        .update({ active: false, updated_at: now } as any)
        .eq("id", announcementId)
        .select()
        .maybeSingle();
      if (error) throw error;
      return data as Announcement;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ANNOUNCEMENT_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ALL_ANNOUNCEMENTS_KEY });
    },
  });
}
