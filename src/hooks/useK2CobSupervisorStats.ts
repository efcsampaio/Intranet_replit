import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface AgentBreakdown {
  user_id: string;
  name: string;
  status: "online" | "pausa" | "offline";
  last_heartbeat: string | null;
  entered_at: string | null;
  ativas: number;
  encerradas_hoje: number;
}

export interface SupervisorStats {
  fila: number;
  em_atendimento: number;
  em_atendimento_ids: string[];
  aguardando_pagamento: number;
  aguardando_pagamento_ids: string[];
  encerradas_periodo: number;
  encerradas_bot_hoje: number;
  tempo_medio_min: number | null; // minutos
  tempo_primeira_resposta_min: number | null;
  agentes: AgentBreakdown[];
  loading: boolean;
  refresh: () => void;
}

function startOfTodaySP(): Date {
  const nowSP = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  nowSP.setHours(0, 0, 0, 0);
  return nowSP;
}

function startOfMonthSP(): Date {
  const nowSP = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  nowSP.setDate(1);
  nowSP.setHours(0, 0, 0, 0);
  return nowSP;
}

export function useK2CobSupervisorStats(): SupervisorStats {
  const [fila, setFila] = useState(0);
  const [emAtendimento, setEmAtendimento] = useState(0);
  const [emAtendimentoIds, setEmAtendimentoIds] = useState<string[]>([]);
  const [aguardandoPagamento, setAguardandoPagamento] = useState(0);
  const [aguardandoPagamentoIds, setAguardandoPagamentoIds] = useState<string[]>([]);
  const [encerradasPeriodo, setEncerradasPeriodo] = useState(0);
  const [encerradasBotHoje, setEncerradasBotHoje] = useState(0);
  const [tempoMedio, setTempoMedio] = useState<number | null>(null);
  const [tempoFR, setTempoFR] = useState<number | null>(null);
  const [agentes, setAgentes] = useState<AgentBreakdown[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const todayISO = startOfTodaySP().toISOString();
    const monthISO = startOfMonthSP().toISOString();

    // conversas atuais — divide em duas queries server-side filtradas
    // (usa idx_k2cob_conv_open_lastmsg e idx_k2cob_conv_closed_month)
    const [{ data: abertasRaw }, { data: encerradasHojeRaw }, { count: encerradasMesCount }] = await Promise.all([
      supabase
        .from("k2cob_conversations" as any)
        .select("id, status, assigned_to, assigned_at, closed_at, last_inbound_at, last_message_at, created_at")
        .neq("status", "encerrada")
        .limit(2000),
      supabase
        .from("k2cob_conversations" as any)
        .select("id, status, assigned_to, assigned_at, closed_at, last_inbound_at, last_message_at, created_at")
        .eq("status", "encerrada")
        .gte("closed_at", todayISO)
        .limit(5000),
      supabase
        .from("k2cob_conversations" as any)
        .select("id", { count: "exact", head: true })
        .eq("status", "encerrada")
        .gte("closed_at", monthISO),
    ]);

    const list = [...((abertasRaw as any[]) ?? []), ...((encerradasHojeRaw as any[]) ?? [])];
    const aguardando = list.filter((c) => c.status === "aguardando");
    const ativas = list.filter((c) => c.status === "em_atendimento");
    const aguardandoPag = list.filter((c) => c.status === "aguardando_pagamento");
    const encerradasHoje = ((encerradasHojeRaw as any[]) ?? []).filter(
      (c) => c.closed_at && c.closed_at >= todayISO,
    );
    const encerradasBotHojeCount = encerradasHoje.filter((c) => !c.assigned_to).length;

    setFila(aguardando.length);
    setEmAtendimento(ativas.length);
    setEmAtendimentoIds(ativas.map((c: any) => c.id));
    setAguardandoPagamento(aguardandoPag.length);
    setAguardandoPagamentoIds(aguardandoPag.map((c: any) => c.id));
    setEncerradasPeriodo(encerradasMesCount ?? 0);
    setEncerradasBotHoje(encerradasBotHojeCount);

    // Tempo médio de atendimento (encerradas hoje, com assigned_at e closed_at)
    const durations = encerradasHoje
      .filter((c) => c.assigned_at && c.closed_at)
      .map(
        (c) =>
          (new Date(c.closed_at).getTime() - new Date(c.assigned_at).getTime()) / 60000,
      )
      .filter((m) => m > 0 && m < 60 * 24);
    setTempoMedio(
      durations.length ? Math.round(durations.reduce((s, m) => s + m, 0) / durations.length) : null,
    );

    // Tempo de primeira resposta (assigned_at - created_at) das encerradas + ativas iniciadas hoje
    const frPool = [...encerradasHoje, ...ativas].filter(
      (c) => c.assigned_at && c.created_at && c.assigned_at >= todayISO,
    );
    const frs = frPool
      .map(
        (c) =>
          (new Date(c.assigned_at).getTime() - new Date(c.created_at).getTime()) / 60000,
      )
      .filter((m) => m >= 0 && m < 60 * 12);
    setTempoFR(frs.length ? Math.round(frs.reduce((s, m) => s + m, 0) / frs.length) : null);

    // Presença + perfis
    const { data: presenceRaw } = await supabase
      .from("k2cob_agent_presence" as any)
      .select("user_id, status, last_heartbeat, entered_at");
    const presence = (presenceRaw as any[]) ?? [];

    const ids = presence.map((p) => p.user_id);
    let names: Record<string, string> = {};
    if (ids.length) {
      const { data: profs } = await (supabase as any)
        .from("profiles_public")
        .select("user_id, name")
        .in("user_id", ids);
      (profs ?? []).forEach((p: any) => {
        names[p.user_id] = p.name;
      });
    }

    const STALE_MS = 90_000;
    const ativasPorAgente: Record<string, number> = {};
    ativas.forEach((c) => {
      if (c.assigned_to) ativasPorAgente[c.assigned_to] = (ativasPorAgente[c.assigned_to] ?? 0) + 1;
    });
    const encerradasPorAgente: Record<string, number> = {};
    encerradasHoje.forEach((c) => {
      if (c.assigned_to)
        encerradasPorAgente[c.assigned_to] = (encerradasPorAgente[c.assigned_to] ?? 0) + 1;
    });

    const breakdown: AgentBreakdown[] = presence.map((p: any) => {
      const stale =
        !p.last_heartbeat ||
        Date.now() - new Date(p.last_heartbeat).getTime() > STALE_MS;
      const effective: AgentBreakdown["status"] =
        stale && p.status !== "offline" ? "offline" : (p.status as AgentBreakdown["status"]);
      return {
        user_id: p.user_id,
        name: names[p.user_id] ?? p.user_id.slice(0, 8),
        status: effective,
        last_heartbeat: p.last_heartbeat,
        entered_at: p.entered_at,
        ativas: ativasPorAgente[p.user_id] ?? 0,
        encerradas_hoje: encerradasPorAgente[p.user_id] ?? 0,
      };
    });

    // Adiciona Isabela (bot) como agente virtual se houver encerramentos pelo bot hoje
    if (encerradasBotHojeCount > 0) {
      breakdown.push({
        user_id: "isabela-bot",
        name: "Isabela (bot)",
        status: "online",
        last_heartbeat: new Date().toISOString(),
        entered_at: null,
        ativas: 0,
        encerradas_hoje: encerradasBotHojeCount,
      });
    }

    // Ordena: online primeiro, depois pausa, depois offline
    const ord = { online: 0, pausa: 1, offline: 2 } as const;
    breakdown.sort((a, b) => ord[a.status] - ord[b.status] || a.name.localeCompare(b.name));
    setAgentes(breakdown);
    setLoading(false);
  }, []);

  useEffect(() => {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleLoad = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        load();
      }, 5000);
    };
    load();
    // Safety net: refetch a cada 2min caso realtime caia (era 30s antes)
    const t = setInterval(load, 120_000);
    const ch1 = supabase
      .channel("k2cob_sup_conv")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "k2cob_conversations" },
        () => scheduleLoad(),
      )
      .subscribe();
    const ch2 = supabase
      .channel("k2cob_sup_presence")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "k2cob_agent_presence" },
        () => scheduleLoad(),
      )
      .subscribe();
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      clearInterval(t);
      supabase.removeChannel(ch1);
      supabase.removeChannel(ch2);
    };
  }, [load]);

  return {
    fila,
    em_atendimento: emAtendimento,
    em_atendimento_ids: emAtendimentoIds,
    aguardando_pagamento: aguardandoPagamento,
    aguardando_pagamento_ids: aguardandoPagamentoIds,
    encerradas_periodo: encerradasPeriodo,
    encerradas_bot_hoje: encerradasBotHoje,
    tempo_medio_min: tempoMedio,
    tempo_primeira_resposta_min: tempoFR,
    agentes,
    loading,
    refresh: load,
  };
}
