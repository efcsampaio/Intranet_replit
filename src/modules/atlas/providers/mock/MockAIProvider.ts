import type { AIProvider } from "../types";

export class MockAIProvider implements AIProvider {
  constructor(private readonly tenantId: string) {}
  async scoreAddress(input: { lat: number; lng: number; endereco?: string }): Promise<number> {
    const key = `${input.lat.toFixed(4)}|${input.lng.toFixed(4)}|${input.endereco ?? ""}`;
    let h = 5381;
    for (let i = 0; i < key.length; i++) h = ((h << 5) + h + key.charCodeAt(i)) >>> 0;
    return 40 + (h % 60);
  }
}
