import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface K2CobMessage {
  id: string;
  conversation_id: string;
  direction: "inbound" | "outbound";
  body: string | null;
  media_type: string | null;
  media_url: string | null;
  wa_status: string | null;
  error_detail?: string | null;
  sent_by: string | null;
  created_at: string;
  imported_from: string | null;
  original_created_at: string | null;
}

export function useK2CobMessages(conversationId: string | null) {
  const [messages, setMessages] = useState<K2CobMessage[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!conversationId) {
      setMessages([]);
      return;
    }
    let mounted = true;
    setLoading(true);

    const load = async () => {
      const { data } = await supabase
        .from("k2cob_messages" as any)
        .select("*")
        .eq("conversation_id", conversationId)
        .order("created_at", { ascending: true })
        .limit(500);
      if (!mounted) return;
      setMessages((data as any) ?? []);
      setLoading(false);
    };
    load();

    const channel = supabase
      .channel(`k2cob_msgs_${conversationId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "k2cob_messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          setMessages((prev) => {
            const m = payload.new as K2CobMessage;
            if (prev.some((x) => x.id === m.id)) return prev;
            return [...prev, m];
          });
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "k2cob_messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          setMessages((prev) => {
            const m = payload.new as K2CobMessage;
            return prev.map((x) => (x.id === m.id ? { ...x, ...m } : x));
          });
        },
      )
      .subscribe();

    return () => {
      mounted = false;
      supabase.removeChannel(channel);
    };
  }, [conversationId]);

  return { messages, loading };
}
