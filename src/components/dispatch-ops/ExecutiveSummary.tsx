import { Loader2, RefreshCw, Rocket, Phone, RotateCcw, Moon, TrendingUp } from "lucide-react";
import { useExecutiveSummary } from "@/hooks/useExecutiveSummary";

function humanCron(sched: string): string {
  // Ex.: "0 12-23 * * 1-6" → "12h-23h UTC · seg-sáb"
  // Mostrar horários em SP (UTC-3) quando possível.
  const parts = sched.trim().split(/\s+/);
  if (parts.length !== 5) return sched;
  const [min, hour, , , dow] = parts;
  const dowMap: Record<string, string> = { "1-5": "seg-sex", "1-6": "seg-sáb", "*": "todos os dias", "0-6": "todos os dias" };
  const dowLabel = dowMap[dow] ?? `dow=${dow}`;
  const toSp = (h: string) => h.split(",").map((seg) => {
    if (seg.includes("-")) {
      const [a, b] = seg.split("-").map((n) => (parseInt(n, 10) - 3 + 24) % 24);
      return `${String(a).padStart(2, "0")}h-${String(b).padStart(2, "0")}h`;
    }
    const n = parseInt(seg, 10);
    if (isNaN(n)) return seg;
    return `${String((n - 3 + 24) % 24).padStart(2, "0")}h`;
  }).join(",");
  const hh = toSp(hour);
  return `${hh}${min !== "0" ? `:${min.padStart(2, "0")}` : ""} SP · ${dowLabel}`;
}

const dateLabel = () => {
  const d = new Date();
  return d.toLocaleDateString("pt-BR", {
    weekday: "long", day: "2-digit", month: "long", year: "numeric",
    timeZone: "America/Sao_Paulo",
  });
};

export default function ExecutiveSummary() {
  const { data, isLoading, isError, error, refetch, isFetching } = useExecutiveSummary();

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base md:text-lg font-semibold text-white capitalize">
            Resumo executivo · {dateLabel()}
          </h2>
          <p className="text-[11px] text-white/50">
            Fuso America/Sao_Paulo · números vivos, refresh a cada 60s
          </p>
        </div>
        <button
          onClick={() => refetch()}
          className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white/70 hover:bg-white/10 flex items-center gap-2"
          disabled={isFetching}
        >
          <RefreshCw className={`h-3 w-3 ${isFetching ? "animate-spin" : ""}`} />
          Atualizar
        </button>
      </div>

      {isLoading && (
        <div className="flex items-center gap-2 text-white/60 text-sm">
          <Loader2 className="h-4 w-4 animate-spin" /> Carregando resumo…
        </div>
      )}
      {isError && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-200">
          Erro ao carregar: {(error as Error)?.message}
        </div>
      )}

      {data && (
        <>
          {/* Bulk-pilot */}
          <section className="rounded-xl border border-white/10 bg-white/5 p-4">
            <header className="flex items-center gap-2 mb-3">
              <Rocket className="h-4 w-4 text-k2-cyan" />
              <h3 className="text-sm font-semibold text-white">
                Bulk-pilot Cecília
              </h3>
              <span className="text-[11px] text-white/40">
                {data.bulk_pilot.window_label} · 12 execuções × 40 = teto {data.bulk_pilot.ceiling}/dia
              </span>
            </header>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-white/50 border-b border-white/10">
                    <th className="text-left py-2 pr-3 font-medium">Plano</th>
                    <th className="text-right py-2 px-3 font-medium">Virgens disparáveis</th>
                    <th className="text-right py-2 px-3 font-medium">Reciclagem em negociação</th>
                    <th className="text-left py-2 pl-3 font-medium">Observação</th>
                  </tr>
                </thead>
                <tbody>
                  {data.bulk_pilot.planos.map((p) => (
                    <tr key={p.plano_nome} className="border-b border-white/5">
                      <td className="py-2 pr-3 text-white/90 font-medium">{p.plano_nome}</td>
                      <td className={`py-2 px-3 text-right font-mono ${p.virgens_disparaveis > 0 ? "text-emerald-300" : "text-white/40"}`}>
                        {p.virgens_disparaveis.toLocaleString("pt-BR")}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-white/60">
                        {p.reciclagem_em_negociacao.toLocaleString("pt-BR")}
                      </td>
                      <td className="py-2 pl-3 text-white/60">
                        {p.is_virgem_ativo ? (
                          <span className="text-emerald-300">🆕 mailing virgem ativo</span>
                        ) : (
                          <span>apenas reciclagem</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <td className="pt-3 pr-3 text-white/80 font-semibold">Total virgens</td>
                    <td className="pt-3 px-3 text-right font-mono text-emerald-300 font-semibold">
                      {data.bulk_pilot.total_virgens.toLocaleString("pt-BR")}
                    </td>
                    <td colSpan={2} className="pt-3 pl-3 text-white/50">
                      teto do dia = {data.bulk_pilot.ceiling} msgs
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            {data.bulk_pilot.total_virgens >= data.bulk_pilot.ceiling && (
              <p className="mt-3 text-[11px] text-emerald-300/80">
                → 100% dos disparos de hoje serão virgens da fila prioritária. Reciclagem só entraria se sobrar cota.
              </p>
            )}
          </section>

          {/* Segunda chamada */}
          <section className="rounded-xl border border-white/10 bg-white/5 p-4">
            <header className="flex items-center gap-2 mb-3">
              <Phone className="h-4 w-4 text-k2-cyan" />
              <h3 className="text-sm font-semibold text-white">Segunda chamada</h3>
              <span className="text-[11px] text-white/40">{data.segunda_chamada.window_label}</span>
            </header>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-xs">
              <div>
                <div className="text-white/50">Elegíveis hoje</div>
                <div className="text-lg font-mono text-emerald-300">
                  {data.segunda_chamada.elegiveis_hoje.toLocaleString("pt-BR")}
                </div>
                <div className="text-[10px] text-white/40">janela 24h–168h · sem 2ª chamada anterior</div>
              </div>
              <div>
                <div className="text-white/50">Teto do dia</div>
                <div className="text-lg font-mono text-white/80">
                  {data.segunda_chamada.ceiling.toLocaleString("pt-BR")}
                </div>
                <div className="text-[10px] text-white/40">150/h × 9h</div>
              </div>
              <div className="col-span-2 md:col-span-1">
                <div className="text-white/50">Regra</div>
                <div className="text-[11px] text-white/70 mt-1">
                  Ninguém recebe 2ª chamada mais de uma vez (bloqueio via <code className="text-white/60">alreadySecond</code>).
                </div>
              </div>
            </div>
          </section>

          {/* Reengajamento */}
          <section className="rounded-xl border border-white/10 bg-white/5 p-4">
            <header className="flex items-center gap-2 mb-3">
              <RotateCcw className="h-4 w-4 text-k2-cyan" />
              <h3 className="text-sm font-semibold text-white">Jobs de reengajamento</h3>
            </header>
            {data.reengajamento_jobs.length === 0 ? (
              <p className="text-xs text-white/50">Nenhum job ativo.</p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {data.reengajamento_jobs.map((j) => (
                  <li key={j.jobname} className="flex items-center justify-between gap-3 border-b border-white/5 py-1.5 last:border-0">
                    <code className="text-white/80">{j.jobname}</code>
                    <span className="text-white/50 font-mono text-[11px]">{humanCron(j.schedule)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Enrich noturno */}
          <section className="rounded-xl border border-white/10 bg-white/5 p-4">
            <header className="flex items-center gap-2 mb-3">
              <Moon className="h-4 w-4 text-k2-cyan" />
              <h3 className="text-sm font-semibold text-white">Enrich noturno de telefones</h3>
            </header>
            {data.enrich_noturno.length === 0 ? (
              <p className="text-xs text-white/50">Nenhum job ativo.</p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {data.enrich_noturno.map((j) => (
                  <li key={j.jobname} className="flex items-center justify-between gap-3 border-b border-white/5 py-1.5 last:border-0">
                    <code className="text-white/80">{j.jobname}</code>
                    <span className="text-white/50 font-mono text-[11px]">{humanCron(j.schedule)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Projeção */}
          <section className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
            <header className="flex items-center gap-2 mb-3">
              <TrendingUp className="h-4 w-4 text-emerald-300" />
              <h3 className="text-sm font-semibold text-white">Projeção do dia</h3>
            </header>
            <div className="grid grid-cols-3 gap-3 text-xs">
              <div>
                <div className="text-white/50">Bulk-pilot</div>
                <div className="text-xl font-mono text-white">
                  ~{data.projecao.bulk.toLocaleString("pt-BR")}
                </div>
              </div>
              <div>
                <div className="text-white/50">Segunda chamada</div>
                <div className="text-xl font-mono text-white">
                  ~{data.projecao.segunda.toLocaleString("pt-BR")}
                </div>
              </div>
              <div>
                <div className="text-white/50">Total Cecília</div>
                <div className="text-xl font-mono text-emerald-300 font-semibold">
                  ~{data.projecao.total.toLocaleString("pt-BR")}
                </div>
              </div>
            </div>
          </section>

          <div className="text-[10px] text-white/30 text-right">
            Gerado em {new Date(data.generated_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}
          </div>
        </>
      )}
    </div>
  );
}
