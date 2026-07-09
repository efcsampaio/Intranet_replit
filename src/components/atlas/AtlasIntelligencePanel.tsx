// AtlasIntelligencePanel — Card de status do Atlas Intelligence + modais
// "Como funciona?" e "Recomendações ativas". Consulta atlas_intelligence
// (visível apenas para admins pela RLS) e degrada silenciosamente para
// perfis sem acesso.
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { cardClass, cardLabelClass, sectionTitleClass } from "@/lib/theme";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Brain, HelpCircle, Sparkles, Rocket, TrendingUp } from "lucide-react";
import { AtlasTemplatePerformance } from "./AtlasTemplatePerformance";

type IntelligenceRow = {
  id: string;
  dimensao: "template" | "horario" | "tentativa" | string;
  valor: string;
  tamanho_amostra: number;
  score_confianca: number;
  rank_exploitacao: number;
  flag_exploracao: boolean;
  conversao_estimada: number;
  intervalo_confianca_upper: number;
  computed_at: string;
  source_run_id: string;
};

const REFRESH_MS = 30_000;
const CRON_INTERVAL_HOURS = 6;

const fmtDateTime = (iso: string | null | undefined) => {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
};

function computeStatus(avgScore: number): { label: string; tone: string; next: string } {
  if (avgScore >= 1) {
    return {
      label: "Confiável",
      tone: "text-emerald-300 border-emerald-500/40 bg-emerald-500/10",
      next: "Pronto para ativar o Copilot",
    };
  }
  if (avgScore >= 0.5) {
    return {
      label: "Calibrando",
      tone: "text-cyan-300 border-cyan-500/40 bg-cyan-500/10",
      next: "Próximo milestone: score 1.0 (100+ leads)",
    };
  }
  return {
    label: "Aprendendo",
    tone: "text-amber-300 border-amber-500/40 bg-amber-500/10",
    next: "Próximo milestone: score 0.5 (30+ leads)",
  };
}

export function AtlasIntelligencePanel() {
  const [rows, setRows] = useState<IntelligenceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showHow, setShowHow] = useState(false);
  const [showRecs, setShowRecs] = useState(false);
  const [hasAccess, setHasAccess] = useState(true);

  const load = useCallback(async () => {
    // Pega apenas o último run (mais recente por computed_at).
    const { data, error } = await supabase
      .from("atlas_intelligence")
      .select(
        "id,dimensao,valor,tamanho_amostra,score_confianca,rank_exploitacao,flag_exploracao,conversao_estimada,intervalo_confianca_upper,computed_at,source_run_id",
      )
      .order("computed_at", { ascending: false })
      .limit(200);
    if (error) {
      setHasAccess(false);
      setLoading(false);
      return;
    }
    // Filtra somente o run mais recente
    const latestRun = data?.[0]?.source_run_id;
    const latest = (data ?? []).filter((r) => r.source_run_id === latestRun) as IntelligenceRow[];
    setRows(latest);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  const summary = useMemo(() => {
    if (!rows.length) {
      return {
        lastComputed: null as string | null,
        nextComputed: null as string | null,
        runs: 0,
        avgScore: 0,
        totalRuns: 0,
      };
    }
    const lastComputed = rows[0].computed_at;
    const avgScore =
      rows.reduce((s, r) => s + Number(r.score_confianca ?? 0), 0) / rows.length;
    const next = new Date(new Date(lastComputed).getTime() + CRON_INTERVAL_HOURS * 3600_000);
    return {
      lastComputed,
      nextComputed: next.toISOString(),
      runs: 1, // rows já filtrados para o último run
      avgScore,
      totalRuns: rows.length,
    };
  }, [rows]);

  const recommendations = useMemo(() => {
    // agrupa por dimensão + rank
    return [...rows].sort((a, b) => {
      if (a.dimensao !== b.dimensao) return a.dimensao.localeCompare(b.dimensao);
      return a.rank_exploitacao - b.rank_exploitacao;
    });
  }, [rows]);

  if (!hasAccess) return null;

  const status = computeStatus(summary.avgScore);

  return (
    <>
      <section
        className={cn(
          cardClass,
          "border-violet-500/20 bg-gradient-to-br from-slate-900/60 to-violet-950/20",
        )}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl border border-violet-500/40 bg-violet-500/10 flex items-center justify-center">
              <Brain className="h-5 w-5 text-violet-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className={cn(sectionTitleClass, "!mb-0")}>Atlas Intelligence</h2>
                <span
                  className={cn(
                    "inline-block rounded-full border px-2 py-0.5 text-[10px] font-medium",
                    status.tone,
                  )}
                >
                  {status.label}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                O cérebro que aprende com cada disparo. Recalcula a cada {CRON_INTERVAL_HOURS}h.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowRecs(true)}
              disabled={loading || rows.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/10 disabled:opacity-40"
            >
              <Sparkles className="h-3.5 w-3.5 text-violet-300" />
              Ver recomendações ativas
            </button>
            <button
              onClick={() => setShowHow(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/10"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              Como funciona?
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 md:grid-cols-4 gap-3">
          <MiniStat label="Último cálculo" value={fmtDateTime(summary.lastComputed)} />
          <MiniStat label="Próximo cálculo" value={fmtDateTime(summary.nextComputed)} />
          <MiniStat label="Rodadas executadas" value={summary.runs.toString()} />
          <MiniStat
            label="Score médio de confiança"
            value={summary.avgScore.toFixed(2)}
            tone={
              summary.avgScore >= 1
                ? "text-emerald-300"
                : summary.avgScore >= 0.5
                  ? "text-cyan-300"
                  : "text-amber-300"
            }
          />
        </div>

        <div className="mt-3 rounded-lg border border-white/10 bg-slate-900/40 px-3 py-2 text-[11px] text-slate-400 flex items-center gap-2">
          <TrendingUp className="h-3.5 w-3.5 text-violet-300" />
          {rows.length === 0
            ? "Aguardando primeiro cálculo do batch de inteligência."
            : status.next}
        </div>

        {summary.avgScore >= 1 && (
          <div className="mt-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200 flex items-center gap-2">
            <Rocket className="h-3.5 w-3.5" />
            🎉 Pronto para ativar Copilot! Score atingiu 1.0.
          </div>
        )}

        <AtlasTemplatePerformance />
      </section>

      <HowItWorksDialog open={showHow} onOpenChange={setShowHow} />
      <RecommendationsDialog
        open={showRecs}
        onOpenChange={setShowRecs}
        rows={recommendations}
      />
    </>
  );
}

function MiniStat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: string;
}) {
  return (
    <div className="rounded-lg border border-white/10 bg-slate-900/40 px-3 py-2">
      <div className={cardLabelClass}>{label}</div>
      <div className={cn("text-sm font-semibold mt-0.5", tone ?? "text-slate-100")}>{value}</div>
    </div>
  );
}

function RecommendationsDialog({
  open,
  onOpenChange,
  rows,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  rows: IntelligenceRow[];
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl bg-slate-950 border-white/10 text-slate-100">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-slate-100">
            <Sparkles className="h-5 w-5 text-violet-300" />
            Recomendações ativas
          </DialogTitle>
        </DialogHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-400 border-b border-white/10">
                <th className="py-2 px-2 font-medium">Dimensão</th>
                <th className="py-2 px-2 font-medium">Valor</th>
                <th className="py-2 px-2 font-medium text-right">Amostra</th>
                <th className="py-2 px-2 font-medium text-right">Conversão</th>
                <th className="py-2 px-2 font-medium text-right">Confiança</th>
                <th className="py-2 px-2 font-medium">Papel</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-500">
                    Sem recomendações ainda. Aguardando batch de inteligência.
                  </td>
                </tr>
              )}
              {rows.map((r) => {
                const isFirst = r.rank_exploitacao === 1;
                return (
                  <tr key={r.id} className="border-b border-white/5">
                    <td className="py-2 px-2 text-slate-300 capitalize">{r.dimensao}</td>
                    <td className="py-2 px-2 text-slate-100 font-mono">{r.valor}</td>
                    <td className="py-2 px-2 text-right text-slate-200">{r.tamanho_amostra}</td>
                    <td className="py-2 px-2 text-right text-slate-200">
                      {(Number(r.conversao_estimada) * 100).toFixed(1)}%
                    </td>
                    <td className="py-2 px-2 text-right text-slate-200">
                      {Number(r.score_confianca).toFixed(2)}
                    </td>
                    <td className="py-2 px-2">
                      {isFirst ? (
                        <span className="inline-block rounded-full border px-2 py-0.5 text-[10px] font-medium bg-emerald-500/15 text-emerald-300 border-emerald-500/30">
                          Recomendado (1º)
                        </span>
                      ) : r.flag_exploracao ? (
                        <span className="inline-block rounded-full border px-2 py-0.5 text-[10px] font-medium bg-cyan-500/15 text-cyan-300 border-cyan-500/30">
                          Exploração ({r.rank_exploitacao}º)
                        </span>
                      ) : (
                        <span className="inline-block rounded-full border px-2 py-0.5 text-[10px] font-medium bg-slate-700/40 text-slate-300 border-slate-500/30">
                          Alternativa ({r.rank_exploitacao}º)
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <DialogFooter>
          <button
            onClick={() => onOpenChange(false)}
            className="rounded-lg border border-white/10 bg-white/5 px-4 py-2 text-sm text-slate-300 hover:bg-white/10"
          >
            Fechar
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function HowItWorksDialog({
  open,
  onOpenChange,
  initialSection,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  initialSection?: "intelligence";
}) {
  // Scroll para a seção Intelligence quando aberto por atalho
  useEffect(() => {
    if (open && initialSection === "intelligence") {
      requestAnimationFrame(() => {
        const el = document.getElementById("como-funciona-intelligence");
        el?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }, [open, initialSection]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl bg-slate-950 border-white/10 text-slate-100 max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-slate-100">
            <HelpCircle className="h-5 w-5 text-cyan-300" />
            Como funciona o Piloto Atlas
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-6 text-sm text-slate-200">
          {/* 1. O que é Atlas */}
          <Section title="1. O que é o Atlas?" tone="cyan">
            <p>
              Atlas é a plataforma de vendas inteligentes da K2 Network. Ele identifica
              oportunidades reais em cada bairro, dispara abordagens no WhatsApp e
              aprende com cada resposta para vender mais no próximo lote.
            </p>
          </Section>

          {/* 2. Fluxo de oportunidades */}
          <Section title="2. Fluxo de oportunidades" tone="amber">
            <ol className="list-decimal ml-5 space-y-1 text-slate-300">
              <li>Radar identifica NAP com capacidade e leads na cobertura.</li>
              <li>Maestro dispara templates aprovados via WhatsApp.</li>
              <li>Elis conversa, qualifica e enriquece o lead.</li>
              <li>Handoff para K2Talks quando o lead está pronto para fechar.</li>
              <li>Se não fechou, reposicionamento futuro com contexto acumulado.</li>
            </ol>
          </Section>

          {/* 3. Papel da Elis */}
          <Section title="3. Papel da Elis" tone="pink">
            <p>
              Elis é a IA que conduz a conversa. Descobre provedor atual, principais
              queixas, situação contratual e melhor horário. Marca handoff quando o
              interesse é claro — sem forçar venda.
            </p>
          </Section>

          {/* 4. Atlas Intelligence — NOVA SEÇÃO */}
          <Section
            title="4. Atlas Intelligence — o sistema aprende"
            tone="violet"
            id="como-funciona-intelligence"
            icon={<Brain className="h-4 w-4 text-violet-300" />}
          >
            <p className="text-slate-200">
              Atlas Intelligence é o cérebro que aprende com cada campanha. Não é
              intuição — é estatística pura.
            </p>

            <div className="mt-4 space-y-3">
              <Step
                emoji="1️⃣"
                title="COLETA — Você dispara leads"
                body="Cada disparo gera dados: qual template, em que horário, qual tentativa (1ª, 2ª, 3ª) e qual foi o resultado."
              />
              <Step
                emoji="2️⃣"
                title="APRENDIZADO — A cada 6 horas"
                body='Job batch analisa TODOS os dados. Calcula Wilson score (estatística robusta) e responde: "qual template converte mais?". Resultado vai para a tabela atlas_intelligence.'
              />
              <Step
                emoji="3️⃣"
                title="RECOMENDAÇÃO — Copilot consulta"
                body="Quando o Copilot precisa disparar um novo lead, Atlas responde com um score de confiança. 90% das vezes usa a melhor opção (exploitação), 10% testa alternativa (exploração). Isso evita que o sistema congele e continue aprendendo."
              />
              <Step
                emoji="4️⃣"
                title="CALIBRAÇÃO — Lead fecha"
                body='Quando lead vira CLIENTE ou PERDIDO, Atlas compara "previ 25%, realidade foi 12%". Se descalibrar sistematicamente, ajusta.'
              />
            </div>

            <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
              <div className="flex items-center gap-2 text-amber-300 text-xs font-semibold uppercase tracking-wider">
                ⚠️ Score de Confiança — o safeguard
              </div>
              <ul className="mt-2 text-xs space-y-1 text-slate-200">
                <li>
                  <b>Amostra &lt; 30 leads:</b> score = 0.2 (baixa)
                </li>
                <li>
                  <b>Amostra 30–100:</b> score = 0.5 (média)
                </li>
                <li>
                  <b>Amostra &gt; 100:</b> score = 1.0 (alta)
                </li>
              </ul>
              <p className="mt-2 text-xs text-slate-300">
                Enquanto score &lt; 1.0, o sistema diz "não sei ainda". Isso evita
                overfitting (recomendar template com 2/2 respostas como se fosse certeza).
              </p>
            </div>

            <div className="mt-4 rounded-lg border border-violet-500/30 bg-violet-500/5 p-3 text-xs text-slate-200 space-y-1.5">
              <div className="text-violet-300 font-semibold uppercase tracking-wider">
                📊 O que você vê na dashboard
              </div>
              <p>
                <b>Card "Atlas Intelligence":</b> último cálculo, próximo cálculo, quantas rodadas
                executaram e score médio de confiança.
              </p>
              <p>
                <b>Tabela "Recomendações ativas":</b> qual template/horário/tentativa está sendo
                recomendado (1º lugar), quais estão sendo testados (exploração), score de confiança
                e tamanho da amostra de cada um.
              </p>
            </div>

            <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs text-slate-200">
              <div className="text-emerald-300 font-semibold uppercase tracking-wider">
                🎯 Próximo passo
              </div>
              <p className="mt-1">
                Quando o score atingir 1.0 (amostra &gt; 100), o Copilot vai ativar e usar
                recomendações automaticamente — a taxa de conversão tende a subir 2–3x. Até lá,
                continue disparando. Atlas está aprendendo.
              </p>
            </div>
          </Section>

          {/* 5. Próximos passos */}
          <Section title="5. Próximos passos" tone="emerald">
            <ul className="list-disc ml-5 space-y-1 text-slate-300">
              <li>Manter cadência de disparos para engordar a amostra.</li>
              <li>Acompanhar score médio até chegar em 1.0.</li>
              <li>Ativar Copilot para automatizar a escolha de template/horário.</li>
              <li>Escalar para novas NAPs após validação estatística.</li>
            </ul>
          </Section>
        </div>

        <DialogFooter>
          <button
            onClick={() => onOpenChange(false)}
            className="rounded-lg border border-white/10 bg-white/5 px-4 py-2 text-sm text-slate-300 hover:bg-white/10"
          >
            Entendi
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Section({
  title,
  tone,
  children,
  id,
  icon,
}: {
  title: string;
  tone: "cyan" | "amber" | "pink" | "violet" | "emerald";
  children: React.ReactNode;
  id?: string;
  icon?: React.ReactNode;
}) {
  const toneMap = {
    cyan: "text-cyan-300 border-cyan-500/30",
    amber: "text-amber-300 border-amber-500/30",
    pink: "text-pink-300 border-pink-500/30",
    violet: "text-violet-300 border-violet-500/30",
    emerald: "text-emerald-300 border-emerald-500/30",
  }[tone];
  return (
    <section id={id} className={cn("rounded-xl border bg-white/[0.02] p-4", toneMap)}>
      <h3 className={cn("text-sm font-semibold flex items-center gap-2 mb-2", toneMap)}>
        {icon}
        {title}
      </h3>
      <div className="text-sm text-slate-200 leading-relaxed">{children}</div>
    </section>
  );
}

function Step({ emoji, title, body }: { emoji: string; title: string; body: string }) {
  return (
    <div className="rounded-lg border border-white/10 bg-slate-900/40 p-3">
      <div className="text-xs font-semibold text-slate-100 flex items-center gap-2">
        <span className="text-base">{emoji}</span>
        {title}
      </div>
      <p className="text-xs text-slate-300 mt-1 leading-relaxed">{body}</p>
    </div>
  );
}

// Badge inline para exibir dentro do modal de detalhes do lead
export function LeadIntelligenceBadge({
  templateName,
  score,
  nextComputedAt,
  onOpenHelp,
}: {
  templateName?: string | null;
  score?: number | null;
  nextComputedAt?: string | null;
  onOpenHelp: () => void;
}) {
  const s = Number(score ?? 0.2);
  const level = s >= 1 ? "alta" : s >= 0.5 ? "média" : "baixa";
  const reason =
    s < 0.5
      ? "amostra pequena (<30)"
      : s < 1
        ? "amostra em consolidação (30-100)"
        : "amostra estatisticamente robusta";
  return (
    <div className="col-span-2 rounded-lg border border-violet-500/30 bg-violet-500/5 p-3 space-y-1">
      <div className="text-[10px] uppercase tracking-wide text-violet-300 mb-1 flex items-center gap-1">
        <Brain className="h-3 w-3" /> Inteligência aplicada neste lead
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-slate-200">
        <div>
          Template: <span className="font-mono text-slate-100">{templateName ?? "—"}</span>
        </div>
        <div>
          Confiança:{" "}
          <span className="text-slate-100">
            {s.toFixed(2)} ({level})
          </span>
        </div>
        <div className="sm:col-span-2 text-slate-400">Motivo: {reason}</div>
        {nextComputedAt && (
          <div className="sm:col-span-2 text-slate-400">
            Próxima avaliação: {fmtDateTime(nextComputedAt)}
          </div>
        )}
      </div>
      <button
        onClick={onOpenHelp}
        className="mt-1 inline-flex items-center gap-1 text-[11px] text-violet-300 hover:text-violet-200 underline underline-offset-2"
      >
        <HelpCircle className="h-3 w-3" />
        Saiba mais sobre inteligência
      </button>
    </div>
  );
}
