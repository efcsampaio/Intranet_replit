// DailyBriefing — resumo humanizado no topo do Copilot.
// Sprint 4: sem novas fontes de dados; usa Insights + Timeline já carregados.
import { useMemo } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { Sunrise, Sun, Moon, Clock } from "lucide-react";
import type { Insight, TimelineEvent } from "../providers/types";

function greetPrefix() {
  const h = new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hour12: false });
  const hour = parseInt(h, 10);
  if (hour < 12) return { txt: "Bom dia", icon: Sunrise };
  if (hour < 18) return { txt: "Boa tarde", icon: Sun };
  return { txt: "Boa noite", icon: Moon };
}

function countYesterday(events: TimelineEvent[], type: string) {
  const now = new Date();
  const yStart = new Date(now); yStart.setDate(now.getDate() - 1); yStart.setHours(0, 0, 0, 0);
  const yEnd = new Date(yStart); yEnd.setHours(23, 59, 59, 999);
  return events.filter((e) => e.event_type === type && new Date(e.created_at) >= yStart && new Date(e.created_at) <= yEnd).length;
}

export function DailyBriefing({
  insights, events,
}: { insights: Insight[]; events: TimelineEvent[] }) {
  const { user } = useAuth();
  const nome = user?.name?.split(" ")?.[0] ?? "por aqui";
  const g = greetPrefix();
  const Icon = g.icon;

  const novosClientes = countYesterday(events, "customer_activated");
  const novosLeads = countYesterday(events, "leads_found") + countYesterday(events, "lead_replied");
  const campanhasCriadas = countYesterday(events, "campaign_created");

  const topRecs = useMemo(() => {
    const order = { critica: 0, alta: 1, media: 2, baixa: 3 } as const;
    return [...insights]
      .sort((a, b) => (order[a.prioridade] - order[b.prioridade]) || (b.confianca - a.confianca))
      .slice(0, 3);
  }, [insights]);

  // Estimativa: 8 min por recomendação
  const tempoEstimado = topRecs.length * 8 + (topRecs.length > 0 ? 8 : 0);

  const temResumoOntem = novosClientes + novosLeads + campanhasCriadas > 0;

  return (
    <div className="rounded-2xl border border-k2-cyan/20 bg-gradient-to-br from-[#0a1a3a] via-[#0a1836] to-[#040c20] p-6 shadow-[0_0_60px_-30px_rgba(0,229,255,0.4)]">
      <div className="flex items-start gap-4">
        <div className="rounded-xl bg-k2-cyan/15 p-3">
          <Icon className="h-6 w-6 text-k2-cyan" />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold text-white">{g.txt}, {nome}.</h1>
          <p className="mt-1 text-sm text-white/60">Aqui está o seu briefing de hoje.</p>

          {temResumoOntem && (
            <div className="mt-5">
              <div className="text-xs font-medium uppercase tracking-wider text-white/50">Ontem</div>
              <ul className="mt-2 space-y-1 text-sm text-white/80">
                {novosClientes > 0 && <li>• <b className="text-white">+{novosClientes}</b> novos clientes</li>}
                {novosLeads > 0 && <li>• <b className="text-white">+{novosLeads}</b> leads novos entraram na esteira</li>}
                {campanhasCriadas > 0 && <li>• <b className="text-white">{campanhasCriadas}</b> {campanhasCriadas === 1 ? "nova campanha criada" : "novas campanhas criadas"}</li>}
              </ul>
            </div>
          )}

          <div className="mt-5">
            <div className="text-xs font-medium uppercase tracking-wider text-white/50">
              {topRecs.length > 0 ? "Hoje minha recomendação é" : "Hoje"}
            </div>
            {topRecs.length === 0 ? (
              <p className="mt-2 text-sm text-white/70">
                Nada urgente no radar. Vou continuar monitorando a base e te aviso assim que aparecer uma oportunidade relevante.
              </p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm text-white/85">
                {topRecs.map((r) => (
                  <li key={r.id}>• {r.titulo}</li>
                ))}
              </ul>
            )}
          </div>

          {tempoEstimado > 0 && (
            <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-white/70">
              <Clock className="h-3.5 w-3.5 text-k2-cyan" />
              Tempo estimado para trabalhar as recomendações: <b className="text-white">~{tempoEstimado} min</b>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
