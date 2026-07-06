// Aprendizados da Elis — Sprint 8.
// Lê a view public.elis_learnings_v (últimos 30 dias de avaliações).
import { useEffect, useState } from "react";
import { GraduationCap } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

type Learnings = {
  total_avaliadas: number;
  total_vendas: number;
  total_perdas: number;
  total_em_aberto: number;
  total_verde: number;
  total_amarelo: number;
  total_vermelho: number;
  total_handoff: number;
  vendas_pos_handoff: number;
  tempo_medio_handoff_s: number | null;
  motivo_principal_perda: string | null;
  motivos_top: Array<{ motivo: string; qt: number }> | null;
  melhor_template: string | null;
  melhor_template_envios: number | null;
  melhor_template_vendas: number | null;
};

const MOTIVO_LABEL: Record<string, string> = {
  preco: "Preço",
  fidelidade: "Fidelidade",
  cobertura: "Cobertura",
  concorrencia: "Concorrência",
  cliente_desistiu: "Cliente desistiu",
  sem_resposta: "Sem resposta",
  atendimento_humano: "Atendimento humano",
  plano_inadequado: "Plano inadequado",
  outro: "Outro",
};

function fmtTempo(s: number | null) {
  if (!s || s <= 0) return "—";
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  return `${(s / 3600).toFixed(1)}h`;
}

export function AprendizadosElisCard() {
  const [data, setData] = useState<Learnings | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const { data, error } = await (supabase as any)
          .from("elis_learnings_v")
          .select("*")
          .maybeSingle();
        if (error) throw error;
        setData(data as Learnings);
      } catch (e: any) {
        setErr(e?.message || "Falha ao carregar aprendizados.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const total = data?.total_avaliadas ?? 0;
  const taxaPosHandoff =
    data && data.total_handoff > 0
      ? Math.round((data.vendas_pos_handoff / data.total_handoff) * 100)
      : null;
  const taxaMelhorTpl =
    data && data.melhor_template_envios && data.melhor_template_envios > 0
      ? Math.round(((data.melhor_template_vendas ?? 0) / data.melhor_template_envios) * 100)
      : null;

  return (
    <div className="rounded-2xl border border-white/10 bg-[#0a1836]/60">
      <div className="flex items-start gap-3 border-b border-white/10 px-5 py-3">
        <div className="rounded-lg bg-emerald-500/15 p-2">
          <GraduationCap className="h-4 w-4 text-emerald-300" />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-white">Aprendizados da Elis</h3>
          <p className="text-xs text-white/60">Últimos 30 dias de avaliações de atendimento.</p>
        </div>
      </div>
      <div className="px-5 py-4 text-sm text-white/80">
        {loading ? (
          <p className="text-white/50">Consultando avaliações…</p>
        ) : err ? (
          <p className="text-rose-300/80 text-xs">{err}</p>
        ) : total === 0 ? (
          <p className="text-white/60 leading-relaxed">
            Ainda sem avaliações registradas. Encerre atendimentos comerciais na fila Elis para começar a alimentar essa memória.
          </p>
        ) : (
          <ul className="space-y-2 leading-relaxed">
            <li>
              • <b className="text-white">{total}</b>{" "}
              {total === 1 ? "conversa avaliada" : "conversas avaliadas"} — 🟢{" "}
              {data!.total_verde} · 🟡 {data!.total_amarelo} · 🔴 {data!.total_vermelho}.
            </li>
            <li>
              • Resultado: <b className="text-emerald-300">{data!.total_vendas}</b> venda(s),{" "}
              <b className="text-rose-300">{data!.total_perdas}</b> perda(s),{" "}
              <span className="text-white/60">{data!.total_em_aberto} em aberto</span>.
            </li>
            {data!.motivo_principal_perda && (
              <li>
                • Principal motivo de perda:{" "}
                <b className="text-white">
                  {MOTIVO_LABEL[data!.motivo_principal_perda] || data!.motivo_principal_perda}
                </b>
                .
              </li>
            )}
            {data!.motivos_top && data!.motivos_top.length > 1 && (
              <li className="text-xs text-white/60">
                Objeções mais comuns:{" "}
                {data!.motivos_top
                  .slice(0, 3)
                  .map((m) => `${MOTIVO_LABEL[m.motivo] || m.motivo} (${m.qt})`)
                  .join(" · ")}
              </li>
            )}
            {data!.melhor_template && (
              <li>
                • Melhor template: <b className="text-white">{data!.melhor_template}</b>
                {taxaMelhorTpl !== null && (
                  <span className="text-white/60">
                    {" "}
                    — {data!.melhor_template_vendas}/{data!.melhor_template_envios} ({taxaMelhorTpl}%)
                  </span>
                )}
                .
              </li>
            )}
            {data!.total_handoff > 0 && (
              <li>
                • Handoff humano: <b className="text-white">{data!.total_handoff}</b> · tempo médio até handoff{" "}
                <b className="text-white">{fmtTempo(data!.tempo_medio_handoff_s)}</b>.
              </li>
            )}
            {taxaPosHandoff !== null && (
              <li>
                • Taxa de contratação após handoff: <b className="text-white">{taxaPosHandoff}%</b>.
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
