import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

export type ConfirmStatus =
  | "nao_contatado"
  | "aguardando"
  | "confirmado"
  | "reagendar"
  | "tecnico_a_caminho";
export type NotifyTipo = "confirmacao_24h" | "tecnico_associado" | "tecnico_a_caminho";

export interface InstallationContact {
  id: string;
  os_id: string;
  client_id: string;
  client_name: string;
  phone: string;
  city: string | null;
  scheduled_at: string;
  tecnico_name: string | null;
  tecnico_id: string | null;
  status_contato: ConfirmStatus;
  whatsapp_sent_at: string | null;
  whatsapp_message: string | null;
  confirmed_at: string | null;
  reschedule_reason: string | null;
  status_ixc: string | null;
  updated_at?: string | null;
  periodo?: string | null;
  hora_fim?: string | null;
  data_finalizacao?: string | null;
  data_fechamento?: string | null;
  data_final?: string | null;
  data_hora_final?: string | null;
}

export function useAgendaInstalacoes(daysAhead: number = 7) {
  const qc = useQueryClient();
  const [isSending, setIsSending] = useState(false);
  const query = useQuery({
    queryKey: ["installation_contacts", daysAhead],
    staleTime: 15 * 1000,
    refetchInterval: 30 * 1000,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      // Inicia no começo do dia atual (00:00 local) para incluir agendamentos
      // de hoje cuja hora já passou — eles ainda devem aparecer na agenda.
      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      const end = new Date(startOfToday.getTime() + daysAhead * 24 * 60 * 60 * 1000);
      const [windowRes, finishedTodayRes] = await Promise.all([
        supabase
          .from("installation_contacts")
          .select("*")
          .gte("scheduled_at", startOfToday.toISOString())
          .lte("scheduled_at", end.toISOString())
          .order("scheduled_at", { ascending: true }),
        // Inclui OS finalizadas hoje cujo agendamento original era em outra data
        // (ex.: instalações de ontem que só foram concluídas hoje no IXC).
        supabase
          .from("installation_contacts")
          .select("*")
          .eq("status_ixc", "F")
          .gte("updated_at", startOfToday.toISOString())
          .lt("scheduled_at", startOfToday.toISOString()),
      ]);
      if (windowRes.error) throw windowRes.error;
      if (finishedTodayRes.error) throw finishedTodayRes.error;
      const map = new Map<string, InstallationContact>();
      for (const r of (windowRes.data ?? []) as InstallationContact[]) map.set(r.id, r);
      for (const r of (finishedTodayRes.data ?? []) as InstallationContact[]) map.set(r.id, r);

      const periodoFromHorario = (horaStr: string | null | undefined): string | null => {
        if (!horaStr) return null;
        const h = parseInt(String(horaStr).slice(0, 2), 10);
        if (Number.isNaN(h)) return null;
        if (h >= 6 && h < 12) return "Manhã";
        if (h >= 12 && h < 18) return "Tarde";
        return "Noite";
      };

      const extractHora = (val: string | null | undefined): string | null => {
        if (!val) return null;
        const s = String(val);
        // ISO/timestamp: pega HH:mm após 'T' ou espaço
        const m = s.match(/[T\s](\d{2}:\d{2})/);
        if (m) return m[1];
        // já é "HH:mm"
        const t = s.match(/^(\d{2}:\d{2})/);
        if (t) return t[1];
        return null;
      };

      const rows = Array.from(map.values()).map((r) => {
        if (String(r.status_ixc ?? "").toUpperCase() === "F") {
          let periodo = r.periodo ?? null;
          if (!periodo || periodo === "A confirmar") {
            const horaBase =
              extractHora(r.hora_fim) ||
              extractHora(r.data_hora_final) ||
              extractHora(r.data_finalizacao) ||
              extractHora(r.data_fechamento) ||
              extractHora(r.data_final) ||
              extractHora(r.scheduled_at);
            const derived = periodoFromHorario(horaBase);
            if (derived) periodo = derived;
          }
          return { ...r, periodo };
        }
        return r;
      });

      return rows.sort((a, b) =>
        (a.scheduled_at ?? "").localeCompare(b.scheduled_at ?? ""),
      );
    },
  });

  const invalidate = () =>
    qc.invalidateQueries({ queryKey: ["installation_contacts"] });

  const syncFromIxc = async (opts?: { silent?: boolean }) => {
    try {
      setIsSending(true);
      const { data, error } = await supabase.functions.invoke(
        "agenda-instalacoes-sync",
        { body: { days_ahead: daysAhead } },
      );
      if (error) throw error;
      if (!opts?.silent) toast.success(`Sincronizado: ${data?.synced ?? 0} OS atualizadas`);
      await invalidate();
    } catch (e: any) {
      if (!opts?.silent) toast.error(`Falha ao sincronizar: ${e?.message ?? e}`);
    } finally {
      setIsSending(false);
    }
  };

  const sendNotification = async (id: string, tipo: NotifyTipo) => {
    try {
      setIsSending(true);
      const { data, error } = await supabase.functions.invoke(
        "agenda-instalacoes-notify",
        { body: { installation_id: id, tipo } },
      );
      if (error) throw error;
      if (!data?.ok) throw new Error(data?.error ?? "erro desconhecido");
      toast.success("Mensagem enviada via WhatsApp");
      await invalidate();
    } catch (e: any) {
      toast.error(`Falha ao enviar: ${e?.message ?? e}`);
    } finally {
      setIsSending(false);
    }
  };

  const updateStatus = async (id: string, status: ConfirmStatus) => {
    try {
      setIsSending(true);
      const patch: { status_contato: ConfirmStatus; confirmed_at?: string } = {
        status_contato: status,
      };
      if (status === "confirmado") patch.confirmed_at = new Date().toISOString();
      const { error } = await supabase
        .from("installation_contacts")
        .update(patch)
        .eq("id", id);
      if (error) throw error;
      toast.success("Status atualizado");
      await invalidate();
    } catch (e: any) {
      toast.error(`Falha ao atualizar: ${e?.message ?? e}`);
    } finally {
      setIsSending(false);
    }
  };

  return {
    data: query.data ?? [],
    isLoading: query.isLoading,
    syncFromIxc,
    sendNotification,
    updateStatus,
    isSending,
  };
}
