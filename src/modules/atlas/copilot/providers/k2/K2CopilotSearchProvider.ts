import { supabase } from "@/integrations/supabase/client";
import type { CopilotSearchProvider, SearchResult } from "../types";

export class K2CopilotSearchProvider implements CopilotSearchProvider {
  constructor(private tenantId: string) {}
  async search(query: string): Promise<SearchResult[]> {
    const { data, error } = await supabase.functions.invoke("atlas-copilot-search", {
      body: { tenant_id: this.tenantId, query },
    });
    if (error) throw error;
    return (data?.results ?? []) as SearchResult[];
  }
}
