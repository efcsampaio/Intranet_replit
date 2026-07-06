import { supabase } from "@/integrations/supabase/client";
import type { TemplateProvider, WaTemplate } from "../types";

export class K2TemplateProvider implements TemplateProvider {
  async list(): Promise<WaTemplate[]> {
    const { data, error } = await (supabase as any)
      .from("atlas_wa_templates").select("*").order("meta_name");
    if (error) throw error;
    return (data ?? []) as WaTemplate[];
  }
  async sync() {
    const { data, error } = await supabase.functions.invoke("atlas-maestro-templates-sync", { body: {} });
    if (error) throw error;
    return { synced: !!(data as any)?.synced };
  }
}
