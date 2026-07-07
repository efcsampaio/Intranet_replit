// Atlas · Copilot — home do Projeto Atlas.
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Bot } from "lucide-react";
import { TenantProvider } from "@/modules/atlas/tenant/TenantContext";
import { CopilotProvidersProvider, useCopilot } from "./providers/CopilotProvidersContext";

import { InsightSummaryStrip } from "./components/InsightSummaryStrip";
import { InsightFeed } from "./components/InsightFeed";
import { ActionCenter } from "./components/ActionCenter";
import { CopilotTimeline } from "./components/CopilotTimeline";
import { CopilotSearchBar } from "./components/CopilotSearchBar";
import { CopilotTechPanel } from "./components/CopilotTechPanel";
import { AcademyButton, AcademyTour } from "@/modules/atlas/academy";
import { DailyBriefing } from "./components/DailyBriefing";
import { AprendizadosCard } from "./components/AprendizadosCard";
import { AprendizadosElisCard } from "./components/AprendizadosElisCard";
import type { ActionItem, Insight, InsightPriority, RecommendedAction, TimelineEvent } from "./providers/types";
import { toast } from "@/hooks/use-toast";

function Shell() {
  const { insights, actions, timeline } = useCopilot();
  const [items, setItems] = useState<Insight[]>([]);
  const [acts, setActs] = useState<ActionItem[]>([]);
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [filter, setFilter] = useState<InsightPriority | "todos">("todos");

  const load = async () => {
    const [i, a, t] = await Promise.all([
      insights.list({ limit: 100 }).catch(() => []),
      actions.list().catch(() => []),
      timeline.list({ limit: 30 }).catch(() => []),
    ]);
    setItems(i); setActs(a); setEvents(t);
  };
  useEffect(() => { load(); }, []);

  const counts = useMemo(() => ({
    critica: items.filter((i) => i.prioridade === "critica").length,
    alta: items.filter((i) => i.prioridade === "alta").length,
    media: items.filter((i) => i.prioridade === "media").length,
    baixa: items.filter((i) => i.prioridade === "baixa").length,
  }), [items]);

  const filtered = useMemo(
    () => filter === "todos" ? items : items.filter((i) => i.prioridade === filter),
    [items, filter],
  );

  const handleAction = async (i: Insight, a: RecommendedAction) => {
    try {
      if (a.kind === "dismiss") { await insights.updateStatus(i.id, "ignorado"); toast({ title: "Insight ignorado" }); load(); return; }
      if (a.kind === "complete") { await insights.updateStatus(i.id, "concluido"); toast({ title: "Marcado como concluído" }); load(); return; }
      if (a.kind === "open_url" && a.target && !a.target.startsWith("/")) window.open(a.target, "_blank");
    } catch (e: any) {
      toast({ title: "Falha", description: e?.message, variant: "destructive" });
    }
  };

  return (
    <div className="min-h-screen bg-[#040c20] text-white">
      <header className="border-b border-white/10 px-6 py-4">
        <div className="mx-auto flex max-w-7xl items-center gap-3">
          <Bot className="h-6 w-6 text-k2-cyan" />
          <h2 className="text-lg font-semibold">Atlas · Copilot</h2>
          <Badge variant="outline" className="border-k2-cyan/40 text-k2-cyan">Beta</Badge>
          <span className="ml-2 text-xs text-white/50">Cérebro do Projeto Atlas</span>
          <AcademyButton moduleId="copilot" className="ml-auto" />
        </div>
        <AcademyTour />
      </header>

      <main className="mx-auto grid max-w-7xl gap-6 px-6 py-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-5">
          <DailyBriefing insights={items} events={events} />
          <InsightSummaryStrip counts={counts} active={filter} onChange={setFilter} />
          <CopilotSearchBar />
          <InsightFeed insights={filtered} onAction={handleAction} />
          <ActionCenter actions={acts} onExecute={async (a) => {
            const r = await actions.execute(a.id).catch((e) => { toast({ title: "Falha", description: e?.message, variant: "destructive" }); return { target_url: null }; });
            load();
            return r;
          }} />
        </div>
        <aside className="space-y-5">
          <AprendizadosCard />
          <AprendizadosElisCard />
          <CopilotTimeline events={events} />
          <CopilotTechPanel />
        </aside>
      </main>
    </div>
  );
}

export default function AtlasCopilotPage() {
  return (
    <TenantProvider>
      <CopilotProvidersProvider>
        <Shell />
      </CopilotProvidersProvider>
    </TenantProvider>
  );
}
