import { useState } from "react";
import { Loader2, Search, AlertCircle, MapPin } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

interface Sugestao {
  numero_caixa: number;
  localizacao?: string | null;
  capacidade_portas?: number | null;
  distancia_km?: number;
  clientes_ativos?: number;
  percentual?: number | null;
  status?: { codigo: string; cor: string; label: string };
  latitude?: number;
  longitude?: number;
}

interface Resultado {
  sugestoes?: Sugestao[];
  total_proximas?: number;
  total_analisadas?: number;
  total_bruto?: number;
  raio_metros?: number;
  motivo?: string;
  cliente_lat?: number;
  cliente_lng?: number;
  endereco_completo?: string;
  [k: string]: any;
}

export default function TesteSugestaoCaixa() {
  const [idCliente, setIdCliente] = useState("");
  const [caixaExcluir, setCaixaExcluir] = useState("");
  const [raioMetros, setRaioMetros] = useState(3000);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);

  async function handleTestar() {
    setErro(null);
    setResultado(null);

    const id = Number(idCliente);
    if (!Number.isInteger(id) || id <= 0) {
      setErro("Informe um id_cliente válido.");
      return;
    }

    setLoading(true);
    try {
      const body: Record<string, number> = { id_cliente: id, raio_metros: raioMetros };
      const excluir = Number(caixaExcluir);
      if (Number.isInteger(excluir) && excluir > 0) body.caixa_excluir = excluir;

      const { data, error } = await supabase.functions.invoke("caixa-sugestao", { body });
      if (error) {
        const ctx: any = (error as any).context;
        let detalhe = "";
        try {
          const corpo = await ctx?.json?.();
          if (corpo) detalhe = ` — ${corpo.erro ?? corpo.error ?? JSON.stringify(corpo)}`;
        } catch { /* noop */ }
        setErro(`${error.message}${detalhe}`);
        return;
      }
      setResultado(data as Resultado);
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  const sugestoes = resultado?.sugestoes ?? [];

  return (
    <div className="border border-pink-500/30 rounded-lg p-5 bg-slate-950 text-slate-100 shadow-lg shadow-pink-500/5 space-y-4">
      <div>
        <h2 className="text-base font-semibold">Teste de sugestão de caixa</h2>
        <p className="text-xs text-slate-400">
          Chama a edge function <code className="text-pink-400">caixa-sugestao</code> e mostra o payload retornado.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 items-end">
        <div className="flex flex-col gap-1">
          <label className="text-xs text-slate-400">id_cliente</label>
          <input
            type="number"
            value={idCliente}
            onChange={(e) => setIdCliente(e.target.value)}
            placeholder="Ex: 578"
            className="bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-sm w-40 text-slate-100 placeholder:text-slate-500"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-xs text-slate-400">caixa_excluir (opcional)</label>
          <input
            type="number"
            value={caixaExcluir}
            onChange={(e) => setCaixaExcluir(e.target.value)}
            placeholder="Nº caixa atual"
            className="bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-sm w-44 text-slate-100 placeholder:text-slate-500"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-xs text-slate-400">Raio (metros)</label>
          <input
            type="number"
            value={raioMetros}
            onChange={(e) => setRaioMetros(Number(e.target.value))}
            min={100}
            max={50000}
            step={500}
            className="bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-sm w-32 text-slate-100"
          />
        </div>
        <button
          type="button"
          onClick={handleTestar}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded bg-pink-600 hover:bg-pink-500 disabled:opacity-50 text-white text-sm font-medium"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
          {loading ? "Testando..." : "Testar sugestão"}
        </button>
      </div>

      {erro && (
        <div className="flex items-start gap-2 rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
          <span>{erro}</span>
        </div>
      )}

      {resultado && (
        <div className="space-y-3">
          <div className="rounded border border-slate-800 bg-slate-900/60 p-3 text-xs">
            <div className="font-medium text-slate-300 mb-1">Resumo</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1 text-slate-400">
              <div>Total próximas: <span className="text-slate-200">{resultado.total_proximas ?? 0}</span></div>
              <div>Analisadas: <span className="text-slate-200">{resultado.total_analisadas ?? 0}</span></div>
              <div>Sugestões: <span className="text-slate-200">{sugestoes.length}</span></div>
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-400 font-medium mb-1">
              Caixas sugeridas (ordenadas por distância)
            </div>
            {sugestoes.length === 0 ? (
              <div className="text-sm text-slate-500 italic px-3 py-2 rounded border border-slate-800 bg-slate-900/40">
                <div>Nenhuma caixa sugerida para este cliente.</div>
                {resultado.motivo && (
                  <div className="text-xs text-slate-400 mt-1 not-italic">
                    Motivo: <span className="text-slate-200">{resultado.motivo}</span>
                    {resultado.raio_metros != null && <> · raio: {resultado.raio_metros} m</>}
                    {resultado.total_bruto != null && <> · caixas no raio antes dos filtros: {resultado.total_bruto}</>}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {sugestoes.map((cx, idx) => (
                  <div key={cx.numero_caixa ?? idx} className="rounded border border-slate-800 bg-slate-900/60 p-3 text-sm">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="font-medium text-slate-100">
                        {idx + 1}. Caixa #{cx.numero_caixa}
                        {cx.localizacao && <span className="text-slate-400 font-normal"> — {cx.localizacao}</span>}
                      </div>
                      {cx.distancia_km != null && (
                        <span className="text-xs text-pink-300">
                          {(cx.distancia_km * 1000).toFixed(0)} m ({cx.distancia_km.toFixed(3)} km)
                        </span>
                      )}
                    </div>
                    <div className="mt-1 grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-0.5 text-xs text-slate-400">
                      <div>Capacidade: <span className="text-slate-200">{cx.capacidade_portas ?? "—"}</span></div>
                      <div>Ativos: <span className="text-slate-200">{cx.clientes_ativos ?? "—"}</span></div>
                      <div>Ocupação: <span className="text-slate-200">{cx.percentual != null ? `${cx.percentual}%` : "—"}</span></div>
                      <div>
                        Status:{" "}
                        <span style={{ color: cx.status?.cor }}>
                          {cx.status?.label ?? cx.status?.codigo ?? "—"}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <details className="text-xs">
            <summary className="cursor-pointer text-slate-400 hover:text-slate-200">
              Ver payload bruto
            </summary>
            <pre className="mt-2 max-h-72 overflow-auto rounded border border-slate-800 bg-slate-900/80 p-2 text-[11px] text-slate-300">
              {JSON.stringify(resultado, null, 2)}
            </pre>
          </details>
        </div>
      )}

      <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
        <MapPin className="h-3 w-3" />
        Requer que o cliente já tenha geolocalização gravada em <code>clientes_geolocalizacao</code>.
      </div>
    </div>
  );
}
