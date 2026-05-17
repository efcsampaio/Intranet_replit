import { useState } from "react";
import { Loader2, AlertTriangle, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { ENABLE_CAIXA_MONITOR_DEV, DEV_USER_EMAIL } from "@/config/devFlags";

interface Props {
  agendamentoId?: string | number | null;
  clienteId?: string | number | null;
}

interface StatusOcupacao {
  codigo: string;
  cor: string;
  label: string;
  acionar_infra: boolean;
}

interface InativoItem {
  id: number | string;
  id_cliente: number | string;
  id_contrato: string;
  login: string;
  status_internet: string | null;
  data_cancelamento: string | null;
  cancelado_confirmado: boolean;
}

interface AtivoItem {
  id: number | string;
  id_cliente: number | string;
  login: string;
  online?: string | null;
}

interface OcupacaoResp {
  numero_caixa: number;
  prefixo_login: string;
  capacidade: number | null;
  clientes_ativos: number;
  clientes_inativos: number;
  percentual: number | null;
  status: StatusOcupacao;
  lista_ativos: AtivoItem[];
  lista_inativos: InativoItem[];
  caixa_cadastro: any;
}

interface SugestaoItem {
  numero_caixa: number;
  distancia_km: number;
  clientes_ativos?: number;
  capacidade_portas?: number | null;
  localizacao?: string | null;
}

export default function MonitorCaixaDev({ agendamentoId, clienteId }: Props) {
  const { user } = useAuth();

  // Hooks sempre antes de qualquer return condicional
  const [numero, setNumero] = useState("");
  const [loading, setLoading] = useState(false);
  const [resp, setResp] = useState<OcupacaoResp | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [sugestoes, setSugestoes] = useState<SugestaoItem[] | null>(null);
  const [sugLoading, setSugLoading] = useState(false);

  if (!ENABLE_CAIXA_MONITOR_DEV) return null;
  if (!user || user.email?.toLowerCase() !== DEV_USER_EMAIL) return null;

  async function buscarSugestoes(caixaExcluir: number) {
    if (!clienteId) return;
    try {
      setSugLoading(true);
      setSugestoes(null);
      const { data, error } = await supabase.functions.invoke("caixa-sugestao", {
        body: { id_cliente: clienteId, caixa_excluir: caixaExcluir },
      });
      if (error) throw error;
      const arr = Array.isArray((data as any)?.sugestoes)
        ? (data as any).sugestoes
        : Array.isArray(data)
        ? (data as any)
        : [];
      setSugestoes(arr);
    } catch (e) {
      console.warn("[MonitorCaixaDev] sugestao falhou", e);
      setSugestoes([]);
    } finally {
      setSugLoading(false);
    }
  }

  async function verificar() {
    const n = Number(numero);
    if (!Number.isInteger(n) || n <= 0) {
      setErro("Informe um número de caixa válido");
      return;
    }
    setErro(null);
    setResp(null);
    setSugestoes(null);
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("caixa-ocupacao", {
        body: { numero_caixa: n, agendamento_id: agendamentoId ?? null },
      });
      if (error) throw error;
      if ((data as any)?.error) throw new Error((data as any).error);
      const r = data as OcupacaoResp;
      setResp(r);
      if (r?.status?.codigo === "critico") {
        buscarSugestoes(r.numero_caixa);
      }
    } catch (e: any) {
      setErro(e?.message ?? "Falha ao consultar");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="rounded-lg border border-dashed border-fuchsia-400/40 bg-fuchsia-500/[0.04] p-3 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-[10px] uppercase tracking-wider text-fuchsia-300/80 font-semibold">
          [DEV] Monitor de caixa — visível apenas para {DEV_USER_EMAIL}
        </span>
      </div>

      <div className="flex items-end gap-2">
        <div className="flex-1">
          <label className="text-[11px] uppercase tracking-wider text-slate-400">
            Número da caixa
          </label>
          <input
            type="number"
            inputMode="numeric"
            value={numero}
            onChange={(e) => setNumero(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") verificar();
            }}
            placeholder="Ex: 172"
            className="mt-1 w-full px-3 py-2 rounded-lg border border-white/10 bg-slate-900/60 text-sm text-slate-100"
          />
        </div>
        <button
          type="button"
          onClick={verificar}
          disabled={loading || !numero}
          className="inline-flex items-center gap-2 rounded-lg bg-fuchsia-500/20 border border-fuchsia-400/50 px-4 py-2 text-xs font-semibold text-fuchsia-200 hover:bg-fuchsia-500/30 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Search className="h-3.5 w-3.5" />
          )}
          Verificar ocupação
        </button>
      </div>

      {erro && (
        <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-md px-3 py-2">
          {erro}
        </div>
      )}

      {resp && (
        <div className="space-y-3">
          <div className="flex items-center gap-3 rounded-lg border border-white/10 bg-slate-900/40 p-3">
            <span
              className="inline-block h-3 w-3 rounded-full"
              style={{ backgroundColor: resp.status.cor, boxShadow: `0 0 8px ${resp.status.cor}` }}
            />
            <div className="flex-1">
              <div className="text-sm font-semibold" style={{ color: resp.status.cor }}>
                CA_{resp.numero_caixa} — {resp.status.label}
              </div>
              <div className="text-xs text-slate-400">
                Ativos: <b className="text-slate-200">{resp.clientes_ativos}</b>
                {resp.capacidade ? <> / {resp.capacidade} portas</> : <> (capacidade não cadastrada)</>}
                {resp.percentual != null && (
                  <> · ocupação <b className="text-slate-200">{resp.percentual}%</b></>
                )}
              </div>
            </div>
          </div>

          {resp.capacidade == null && (
            <div className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-md px-3 py-2">
              Capacidade ainda não cadastrada. Atualize no painel de caixas NAP (admin).
            </div>
          )}

          {resp.status.acionar_infra && (
            <div className="flex items-start gap-2 rounded-lg border border-red-500/50 bg-red-500/15 p-3 text-red-200 text-sm">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              <div className="font-semibold leading-snug">
                ⚠️ Caixa possivelmente LOTADA — Acionar equipe de Infraestrutura antes do agendamento!
              </div>
            </div>
          )}

          {resp.lista_inativos.length > 0 && (
            <details className="rounded-lg border border-white/10 bg-slate-900/40">
              <summary className="cursor-pointer select-none px-3 py-2 text-xs font-semibold text-slate-300">
                {resp.lista_inativos.length} inativo(s) — possíveis cabos conectados
              </summary>
              <div className="px-3 pb-3 pt-1 space-y-1.5 max-h-72 overflow-y-auto">
                {resp.lista_inativos.map((i) => (
                  <div
                    key={`${i.id}-${i.login}`}
                    className="text-[11px] flex flex-wrap gap-x-3 gap-y-0.5 border-b border-white/5 pb-1.5 last:border-b-0"
                  >
                    <span className="text-slate-400">cliente <b className="text-slate-200">#{i.id_cliente}</b></span>
                    <span className="text-slate-400">login <b className="text-slate-200">{i.login}</b></span>
                    <span className="text-slate-400">
                      status_internet{" "}
                      <b className={i.cancelado_confirmado ? "text-red-300" : "text-amber-300"}>
                        {i.status_internet ?? "?"}
                      </b>
                    </span>
                    {i.data_cancelamento && (
                      <span className="text-slate-400">cancelado <b className="text-slate-200">{i.data_cancelamento}</b></span>
                    )}
                  </div>
                ))}
              </div>
            </details>
          )}

          {resp.status.codigo === "critico" && (
            <div className="rounded-lg border border-white/10 bg-slate-900/40 p-3">
              <div className="text-xs font-semibold text-slate-300 mb-2">
                Caixas alternativas sugeridas
              </div>
              {sugLoading && (
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Buscando próximas…
                </div>
              )}
              {!sugLoading && sugestoes && sugestoes.length === 0 && (
                <div className="text-xs text-slate-500">Nenhuma caixa alternativa encontrada.</div>
              )}
              {!sugLoading && sugestoes && sugestoes.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {sugestoes.map((s) => (
                    <div
                      key={s.numero_caixa}
                      className="rounded-lg border border-white/10 bg-slate-950/60 p-2.5"
                    >
                      <div className="text-sm font-semibold text-slate-100">
                        CA_{s.numero_caixa}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Distância: <b className="text-slate-200">{s.distancia_km?.toFixed?.(2) ?? s.distancia_km} km</b>
                      </div>
                      {(s.clientes_ativos != null || s.capacidade_portas != null) && (
                        <div className="text-[11px] text-slate-400">
                          Ocupação:{" "}
                          <b className="text-slate-200">
                            {s.clientes_ativos ?? "?"}
                            {s.capacidade_portas ? ` / ${s.capacidade_portas}` : ""}
                          </b>
                        </div>
                      )}
                      {s.localizacao && (
                        <div className="text-[10px] text-slate-500 mt-1 truncate">{s.localizacao}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
