// Aprendizados — memória do Atlas.
// Lê atlas_recommendation_history_stats e monta bullets humanizados.
import { useEffect, useState } from "react";
import { Brain } from "lucide-react";
import { useCopilot } from "../providers/CopilotProvidersContext";
import type { RecommendationStats } from "../providers/k2/K2RecommendationHistoryProvider";

function formatBRL(v: number) {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
}

function formatTempo(s: number) {
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)} dias`;
}

export function AprendizadosCard() {
  const { history } = useCopilot();
  const [stats, setStats] = useState<RecommendationStats | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const [s, r] = await Promise.all([history.stats(), history.recentTitles(3)]);
        setStats(s);
        setRecent(r);
      } finally {
        setLoading(false);
      }
    })();
  }, [history]);

  const hasData = !!stats && stats.total_executadas > 0;

  return (
    <div className="rounded-2xl border border-white/10 bg-[#0a1836]/60">
      <div className="flex items-start gap-3 border-b border-white/10 px-5 py-3">
        <div className="rounded-lg bg-violet-500/15 p-2">
          <Brain className="h-4 w-4 text-violet-300" />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-white">Aprendizados do Atlas</h3>
          <p className="text-xs text-white/60">O que aprendi observando suas ações recentes.</p>
        </div>
      </div>
      <div className="px-5 py-4 text-sm text-white/80">
        {loading ? (
          <p className="text-white/50">Consultando memória…</p>
        ) : !hasData ? (
          <p className="text-white/60 leading-relaxed">
            Ainda estou aprendendo. Assim que você executar algumas recomendações, vou registrar os resultados e trazer padrões que ajudem nas próximas decisões.
          </p>
        ) : (
          <ul className="space-y-2 leading-relaxed">
            <li>
              • Nas últimas 4 semanas, <b className="text-white">{stats!.total_executadas}</b> {stats!.total_executadas === 1 ? "recomendação foi" : "recomendações foram"} executadas.
            </li>
            {stats!.receita_gerada > 0 && (
              <li>
                • Geraram aproximadamente <b className="text-white">{formatBRL(stats!.receita_gerada)}</b> em receita recorrente registrada.
              </li>
            )}
            {stats!.uplift_rapidez_pct > 0 && (
              <li>
                • Ações executadas em até <b className="text-white">24h</b> tiveram conversão <b className="text-white">{stats!.uplift_rapidez_pct}%</b> maior do que as tomadas depois.
              </li>
            )}
            {stats!.tempo_medio_execucao_s > 0 && (
              <li>
                • Seu tempo médio de resposta a uma recomendação é <b className="text-white">{formatTempo(stats!.tempo_medio_execucao_s)}</b>.
              </li>
            )}
            {recent.length > 0 && (
              <li className="pt-1 text-xs text-white/55">
                Últimas executadas: {recent.slice(0, 2).join(" · ")}
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
