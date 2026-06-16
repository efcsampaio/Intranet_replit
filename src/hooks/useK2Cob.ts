import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface K2CobConversation {
  id: string;
  phone: string;
  client_name: string | null;
  ixc_client_id: string | null;
  ixc_contract_id: string | null;
  assigned_to: string | null;
  status:
    | "aguardando"
    | "em_atendimento"
    | "aguardando_pagamento"
    | "encerrada";
  last_message_at: string | null;
  last_inbound_at?: string | null;
  assigned_at?: string | null;
  unread_count: number;
  created_at: string;
  pix_sent_at?: string | null;
  pix_titulo_id?: string | null;
  payment_confirmed_at?: string | null;
  payment_checked_at?: string | null;
  origem?: string | null;
}


export function useK2CobConversations() {
  const [conversations, setConversations] = useState<K2CobConversation[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const load = async () => {
      const { data } = await supabase
        .from("k2cob_conversations" as any)
        .select("*")
        .neq("status", "encerrada")
        .order("last_message_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .limit(200);
      if (!mounted) return;
      setConversations((data as any) ?? []);
      setLoading(false);
    };
    const scheduleLoad = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        load();
      }, 4000);
    };
    load();

    const channel = supabase
      .channel("k2cob_conv")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "k2cob_conversations" },
        () => scheduleLoad(),
      )
      .subscribe();

    return () => {
      mounted = false;
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
    };
  }, []);

  return { conversations, loading };
}

export interface K2CobAgent {
  user_id: string;
  status: string;
  last_heartbeat: string;
  name?: string;
}

export function useK2CobOnlineAgents() {
  const [agents, setAgents] = useState<K2CobAgent[]>([]);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      const { data: presence } = await supabase
        .from("k2cob_agent_presence" as any)
        .select("user_id,status,last_heartbeat")
        .eq("status", "online")
        .gte("last_heartbeat", new Date(Date.now() - 90_000).toISOString());

      const ids = ((presence as any) ?? []).map((p: any) => p.user_id);
      let names: Record<string, string> = {};
      if (ids.length) {
        const { data: profs } = await (supabase as any)
          .from("profiles_public")
          .select("user_id,name")
          .in("user_id", ids);
        (profs ?? []).forEach((p: any) => {
          names[p.user_id] = p.name;
        });
      }
      if (!mounted) return;
      setAgents(
        ((presence as any) ?? []).map((p: any) => ({
          ...p,
          name: names[p.user_id],
        })),
      );
    };
    load();
    const t = setInterval(load, 20_000);
    const channel = supabase.channel(`k2cob_presence_${Math.random().toString(36).slice(2)}`);
    channel
      .on(
        "postgres_changes" as any,
        { event: "*", schema: "public", table: "k2cob_agent_presence" },
        () => load(),
      )
      .subscribe();
    return () => {
      mounted = false;
      clearInterval(t);
      supabase.removeChannel(channel);
    };
  }, []);

  return agents;
}
