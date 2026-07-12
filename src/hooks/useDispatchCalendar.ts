import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { CalendarCampaignKey } from "@/components/dispatch-ops/calendar/campaigns";

export interface ScheduleRow {
  id: string;
  campaign_key: CalendarCampaignKey;
  scheduled_date: string; // yyyy-mm-dd
  cap: number;
  window_start: string;
  window_end: string;
  status: "planned" | "running" | "done" | "paused" | "skipped";
  auto_generated: boolean;
  source_schedule_id: string | null;
  notes: string | null;
}

export interface RescheduleRule {
  id: string;
  campaign_key: CalendarCampaignKey;
  trigger: "sem_interacao" | "interagiu_sem_conversao" | "falha_temp";
  offset_days: number;
  max_retries: number;
  target_mailling: string | null;
  active: boolean;
}

function firstDay(monthYYYYMM: string) {
  return `${monthYYYYMM}-01`;
}
function lastDay(monthYYYYMM: string) {
  const [y, m] = monthYYYYMM.split("-").map(Number);
  const d = new Date(y, m, 0);
  return `${monthYYYYMM}-${String(d.getDate()).padStart(2, "0")}`;
}

export function useDispatchCalendar(monthYYYYMM: string) {
  return useQuery<ScheduleRow[]>({
    queryKey: ["dispatch-calendar", monthYYYYMM],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("dispatch_calendar_schedule")
        .select("*")
        .gte("scheduled_date", firstDay(monthYYYYMM))
        .lte("scheduled_date", lastDay(monthYYYYMM))
        .order("scheduled_date");
      if (error) throw error;
      return (data ?? []) as ScheduleRow[];
    },
    staleTime: 15_000,
  });
}

export function useRescheduleRules() {
  return useQuery<RescheduleRule[]>({
    queryKey: ["dispatch-calendar-rules"],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("dispatch_calendar_reschedule_rules")
        .select("*")
        .order("campaign_key");
      if (error) throw error;
      return (data ?? []) as RescheduleRule[];
    },
    staleTime: 60_000,
  });
}

export function useUpsertSchedule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (row: Partial<ScheduleRow> & { campaign_key: CalendarCampaignKey; scheduled_date: string }) => {
      const { data, error } = await (supabase as any)
        .from("dispatch_calendar_schedule")
        .upsert(row, { onConflict: "campaign_key,scheduled_date" })
        .select()
        .single();
      if (error) throw error;
      return data as ScheduleRow;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["dispatch-calendar"] }),
  });
}

export function useDeleteSchedule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await (supabase as any).from("dispatch_calendar_schedule").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["dispatch-calendar"] }),
  });
}

export function useUpdateRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (row: Partial<RescheduleRule> & { id: string }) => {
      const { error } = await (supabase as any)
        .from("dispatch_calendar_reschedule_rules")
        .update(row)
        .eq("id", row.id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["dispatch-calendar-rules"] }),
  });
}

export interface DayReportItem {
  campaign_key: CalendarCampaignKey;
  scheduled_cap: number;
  status: string | null;
  sent: number;
  failed: number;
  interagiu: number;
  success: number;
  carryover_in: number;
  breakdown?: Array<{ mailling: string; template_name: string; sent: number; interagiu: number; success: number }>;
}
export interface DayReport {
  date: string;
  items: DayReportItem[];
  carryover_in_details: Array<{ campaign_key: string; from_date: string; count: number; mailling: string | null; reason: string }>;
}

export function useDayReport(date: string | null) {
  return useQuery<DayReport>({
    queryKey: ["dispatch-calendar-day-report", date],
    enabled: !!date,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("dispatch-calendar-day-report", { body: { date } });
      if (error) throw error;
      return data as DayReport;
    },
    staleTime: 20_000,
  });
}
