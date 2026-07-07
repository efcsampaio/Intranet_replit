// atlas-eligibility-cache
// ÚNICO módulo com efeito de escrita: persiste o resultado do pipeline em
// atlas_nap_eligibility (upsert por prefixo_nap).
export interface EligibilityRow {
  prefixo_nap: string;
  eligible: boolean;
  reason: string;
  has_geo: boolean;
  has_addresses: boolean;
  has_datastone: boolean;
  has_leads: boolean;
  opportunities_count: number;
  addresses_count: number;
  active_clients_count: number;
  error: string | null;
  checked_at: string;
}

export async function persistEligibility(client: any, row: EligibilityRow): Promise<void> {
  await client.from("atlas_nap_eligibility").upsert(row, { onConflict: "prefixo_nap" });
}
