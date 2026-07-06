import { useEffect, useState } from "react";
import { useMaestro } from "../providers/MaestroProvidersContext";
import type { CampaignEvent } from "../providers/types";

export function LeadTimeline({ campaignId, leadId }: { campaignId: string; leadId?: string | null }) {
  const { events } = useMaestro();
  const [items, setItems] = useState<CampaignEvent[]>([]);
  useEffect(() => {
    (leadId ? events.listByLead(leadId) : events.listByCampaign(campaignId, 50))
      .then(setItems).catch(() => setItems([]));
  }, [campaignId, leadId, events]);
  return (
    <ol className="space-y-1">
      {items.map((e) => (
        <li key={e.id} className="text-xs rounded border border-white/5 bg-slate-900/60 px-2 py-1.5">
          <div className="flex items-center gap-2">
            <span className="text-slate-100">{e.event_type}</span>
            <span className="text-[10px] text-slate-500 ml-auto">{new Date(e.created_at).toLocaleString("pt-BR")}</span>
          </div>
          {Object.keys(e.payload ?? {}).length > 0 && (
            <pre className="text-[10px] text-slate-500 mt-1 overflow-x-auto">{JSON.stringify(e.payload)}</pre>
          )}
        </li>
      ))}
      {items.length === 0 && <div className="text-xs text-slate-500 italic">Sem eventos.</div>}
    </ol>
  );
}
