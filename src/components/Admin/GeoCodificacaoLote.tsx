import { useEffect, useRef, useState, useCallback } from "react";
import { Loader2, Play, Pause, MapPin, AlertCircle, CheckCircle2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { devlem1 } from "@/services/devlem1";
import { DEV_USER_EMAIL } from "@/config/devFlags";

const STORAGE_KEY = "geocodificacao-lote-progress";
const ERROS_STORAGE_KEY = "geo_ids_com_erro";
const BATCH_SIZE = 4;
const NOMINATIM_DELAY_MS = 1000;

interface LogItem {
  id_cliente: number | string;
  ok: boolean;
  message: string;
  at: number;
}

interface PersistedState {
  pending: number[];
  processed: number;
  errors: number;
  total: number;
  startedAt: number;
}

export default function GeoCodificacaoLote() {
  const { user } = useAuth();

  const [loading, setLoading] = useState(true);
  const [geocodificados, setGeocodificados] = useState(0);
  const [totalAtivos, setTotalAtivos] = useState(0);
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [processed, setProcessed] = useState(0);
  const [errors, setErrors] = useState(0);
  const [totalRun, setTotalRun] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [logs, setLogs] = useState<LogItem[]>([]);
  const [done, setDone] = useState(false);
  const [idsComErro, setIdsComErro] = useState<number[]>([]);

  const pendingRef = useRef<number[]>([]);
  const pausedRef = useRef(false);
  const runningRef = useRef(false);

  const isAllowed = user?.email?.toLowerCase() === DEV_USER_EMAIL;

  const pushLog = useCallback((item: LogItem) => {
    setLogs((prev) => [item, ...prev].slice(0, 20));
  }, []);

  const persist = useCallback((state: PersistedState | null) => {
    try {
      if (state) localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      else localStorage.removeItem(STORAGE_KEY);
    } catch {}
  }, []);

  // Carrega contadores iniciais
  const refreshCounters = useCallback(async () => {
    setLoading(true);
    try {
      const { count } = await supabase
        .from("clientes_geolocalizacao")
        .select("id_cliente", { count: "exact", head: true })
        .eq("geocodificacao_status", "ok");
      setGeocodificados(count ?? 0);

      // Sincroniza lista de erros com o banco
      const { data: falhas } = await supabase
        .from("clientes_geolocalizacao")
        .select("id_cliente")
        .eq("geocodificacao_status", "falhou");
      if (Array.isArray(falhas)) {
        const ids = falhas.map((r: any) => Number(r.id_cliente)).filter(Number.isFinite);
        setIdsComErro(ids);
        try {
          if (ids.length) localStorage.setItem(ERROS_STORAGE_KEY, JSON.stringify(ids));
          else localStorage.removeItem(ERROS_STORAGE_KEY);
        } catch {}
      }

      const resp = await devlem1.listar("/radusuarios", {
        qtype: "radusuarios.ativo",
        query: "S",
        oper: "=",
        rp: 1,
        page: 1,
      } as any);
      setTotalAtivos(Number(resp?.total ?? 0));
    } catch (e) {
      console.error("[GeoCodificacaoLote] counters", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAllowed) return;
    refreshCounters();
  }, [isAllowed, refreshCounters]);

  // Restaura estado persistido
  useEffect(() => {
    if (!isAllowed) return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const st = JSON.parse(raw) as PersistedState;
        if (st?.pending?.length) {
          pendingRef.current = st.pending;
          setProcessed(st.processed);
          setErrors(st.errors);
          setTotalRun(st.total);
          setStartedAt(st.startedAt);
          setPaused(true);
          pausedRef.current = true;
        }
      }
      const rawErros = localStorage.getItem(ERROS_STORAGE_KEY);
      if (rawErros) {
        const arr = JSON.parse(rawErros);
        if (Array.isArray(arr)) setIdsComErro(arr.map(Number).filter(Number.isFinite));
      }
    } catch {}
  }, [isAllowed]);

  const persistErros = useCallback((arr: number[]) => {
    try {
      if (arr.length) localStorage.setItem(ERROS_STORAGE_KEY, JSON.stringify(arr));
      else localStorage.removeItem(ERROS_STORAGE_KEY);
    } catch {}
  }, []);

  if (!isAllowed) return null;

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  async function fetchAtivos(): Promise<number[]> {
    const ids = new Set<number>();
    let page = 1;
    const rp = 500;
    // paginar
    while (true) {
      const resp: any = await devlem1.listar("/radusuarios", {
        qtype: "radusuarios.ativo",
        query: "S",
        oper: "=",
        rp,
        page,
        sortname: "radusuarios.id_cliente",
        sortorder: "asc",
      } as any);
      const regs: any[] = Array.isArray(resp?.registros) ? resp.registros : [];
      for (const r of regs) {
        const id = Number(r?.id_cliente);
        if (Number.isFinite(id) && id > 0) ids.add(id);
      }
      const total = Number(resp?.total ?? 0);
      if (page * rp >= total || regs.length === 0) break;
      page++;
      if (page > 200) break; // safety
    }
    return [...ids];
  }

  async function processOne(id: number): Promise<{ ok: boolean; message: string }> {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const response = await fetch(`${supabaseUrl}/functions/v1/caixa-geocodificar`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${session?.access_token ?? ""}`,
          "apikey": import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        },
        body: JSON.stringify({ id_cliente: id }),
      });

      if (!response.ok) {
        let mensagemErro = `HTTP ${response.status}`;
        try {
          const corpo = await response.json();
          mensagemErro = corpo?.erro
            ? `${corpo.erro}${corpo.detalhe ? ` — ${corpo.detalhe}` : ""}`
            : JSON.stringify(corpo);
        } catch {
          try {
            const texto = await response.text();
            mensagemErro = texto || mensagemErro;
          } catch { /* mantém */ }
        }
        console.warn("[caixa-geocodificar] falha esperada:", mensagemErro);
        return { ok: false, message: mensagemErro };
      }

      const data = await response.json();
      if (data && data.ok === false) {
        const mensagemErro = data.erro
          ? `${data.erro}${data.detalhe ? ` — ${data.detalhe}` : ""}`
          : "Falha desconhecida";
        console.warn("[caixa-geocodificar] falha esperada:", mensagemErro);
        return { ok: false, message: mensagemErro };
      }
      return { ok: true, message: data?.endereco_completo || "Geocodificado" };
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
  }

  async function runLoop() {
    runningRef.current = true;
    setRunning(true);
    setDone(false);

    while (pendingRef.current.length > 0) {
      if (pausedRef.current) break;

      const batch = pendingRef.current.slice(0, BATCH_SIZE);
      const results = await Promise.all(batch.map((id) => processOne(id).then((r) => ({ id, ...r }))));

      let okBatch = 0;
      let errBatch = 0;
      const errIds: number[] = [];
      for (const r of results) {
        if (r.ok) okBatch++;
        else {
          errBatch++;
          errIds.push(r.id);
        }
        pushLog({ id_cliente: r.id, ok: r.ok, message: r.message, at: Date.now() });
      }

      pendingRef.current = pendingRef.current.slice(batch.length);
      setProcessed((p) => p + okBatch + errBatch);
      setErrors((e) => e + errBatch);
      setGeocodificados((g) => g + okBatch);
      if (errIds.length) {
        setIdsComErro((prev) => {
          const merged = Array.from(new Set([...prev, ...errIds]));
          persistErros(merged);
          return merged;
        });
      }

      persist({
        pending: pendingRef.current,
        processed: processed + okBatch + errBatch,
        errors: errors + errBatch,
        total: totalRun,
        startedAt: startedAt ?? Date.now(),
      });

      if (pendingRef.current.length > 0) await sleep(NOMINATIM_DELAY_MS);
    }

    runningRef.current = false;
    setRunning(false);

    if (pendingRef.current.length === 0) {
      setDone(true);
      persist(null);
    }
  }

  async function handleReprocessarErros() {
    if (runningRef.current) return;
    const ids = [...idsComErro];
    if (ids.length === 0) return;

    setIdsComErro([]);
    persistErros([]);
    setLogs([]);
    setDone(false);
    pausedRef.current = false;
    setPaused(false);

    pendingRef.current = [...ids];
    setTotalRun(ids.length);
    setStartedAt(Date.now());
    setProcessed(0);
    setErrors(0);
    pushLog({ id_cliente: "-", ok: true, message: `Reprocessando ${ids.length} clientes com erro...`, at: Date.now() });

    await runLoop();
  }

  function handleLimparErros() {
    setIdsComErro([]);
    persistErros([]);
  }

  function handleLimparHistorico() {
    if (runningRef.current) return;
    setLogs([]);
    setProcessed(0);
    setErrors(0);
    setTotalRun(0);
    setStartedAt(null);
    setDone(false);
    pendingRef.current = [];
    pausedRef.current = false;
    setPaused(false);
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(ERROS_STORAGE_KEY);
    } catch {}
    setIdsComErro([]);
    pushLog({ id_cliente: "-", ok: true, message: "Histórico de sessão limpo. Recarregando contadores do banco...", at: Date.now() });
    refreshCounters();
  }

  async function handleStart() {
    if (runningRef.current) return;
    setLogs([]);
    pausedRef.current = false;
    setPaused(false);

    let pending = pendingRef.current;
    let total = totalRun;
    let start = startedAt;

    if (pending.length === 0) {
      pushLog({ id_cliente: "-", ok: true, message: "Buscando clientes ativos no IXC...", at: Date.now() });
      try {
        const ativos = await fetchAtivos();
        const { data: existentes } = await supabase
          .from("clientes_geolocalizacao")
          .select("id_cliente, geocodificacao_status")
          .in("geocodificacao_status", ["ok", "falhou"]);
        const jaFeitos = new Set((existentes ?? []).map((r: any) => Number(r.id_cliente)));
        pending = ativos.filter((id) => !jaFeitos.has(id));
        total = pending.length;
        start = Date.now();
        pendingRef.current = pending;
        setTotalRun(total);
        setStartedAt(start);
        setProcessed(0);
        setErrors(0);
        pushLog({ id_cliente: "-", ok: true, message: `${ativos.length} ativos, ${jaFeitos.size} já processados (ok/falhou), ${pending.length} pendentes.`, at: Date.now() });
      } catch (e) {
        pushLog({ id_cliente: "-", ok: false, message: e instanceof Error ? e.message : String(e), at: Date.now() });
        return;
      }
    }

    if (pending.length === 0) {
      setDone(true);
      return;
    }

    runLoop();
  }

  function handlePause() {
    pausedRef.current = true;
    setPaused(true);
  }

  async function handleResume() {
    pausedRef.current = false;
    setPaused(false);
    runLoop();
  }

  // Métricas derivadas
  const elapsedMin = startedAt ? (Date.now() - startedAt) / 60000 : 0;
  const speed = elapsedMin > 0 ? processed / elapsedMin : 0;
  const remaining = pendingRef.current.length;
  const etaMin = speed > 0 ? remaining / speed : null;
  const pctGlobal = totalAtivos > 0 ? Math.min(100, (geocodificados / totalAtivos) * 100) : 0;

  return (
    <div className="border border-pink-500/30 rounded-lg p-5 bg-slate-950 text-slate-100 shadow-lg shadow-pink-500/5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 text-pink-500" />
          <span className="text-xs font-mono uppercase tracking-wider text-pink-500">[DEV]</span>
          <h2 className="text-sm font-semibold">Geocodificação em Lote</h2>
        </div>
        {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      </div>

      {/* Progresso global */}
      <div className="space-y-1.5">
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>{geocodificados.toLocaleString("pt-BR")} de {totalAtivos.toLocaleString("pt-BR")} clientes geocodificados</span>
          <span>{pctGlobal.toFixed(1)}%</span>
        </div>
        <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
          <div className="h-full bg-pink-500 transition-all" style={{ width: `${pctGlobal}%` }} />
        </div>
      </div>

      {/* Resumo do banco */}
      <div className="grid grid-cols-3 gap-2 text-xs">
        <div className="rounded border border-emerald-500/30 bg-emerald-500/5 px-2 py-1.5">
          <div className="text-muted-foreground">Geocodificados</div>
          <div className="font-mono font-semibold text-emerald-500">{geocodificados.toLocaleString("pt-BR")}</div>
        </div>
        <div className="rounded border border-border/50 px-2 py-1.5">
          <div className="text-muted-foreground">Pendentes</div>
          <div className="font-mono font-semibold">{Math.max(0, totalAtivos - geocodificados - idsComErro.length).toLocaleString("pt-BR")}</div>
        </div>
        <div className="rounded border border-orange-500/30 bg-orange-500/5 px-2 py-1.5">
          <div className="text-muted-foreground">Com erro</div>
          <div className="font-mono font-semibold text-orange-500">{idsComErro.length.toLocaleString("pt-BR")}</div>
        </div>
      </div>

      {/* Métricas da execução atual */}
      {(running || paused || totalRun > 0) && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="rounded border border-border/50 px-2 py-1.5">
            <div className="text-muted-foreground">Processados</div>
            <div className="font-mono font-semibold">{processed} / {totalRun}</div>
          </div>
          <div className="rounded border border-border/50 px-2 py-1.5">
            <div className="text-muted-foreground">Erros</div>
            <div className="font-mono font-semibold text-red-500">{errors}</div>
          </div>
          <div className="rounded border border-border/50 px-2 py-1.5">
            <div className="text-muted-foreground">Velocidade</div>
            <div className="font-mono font-semibold">{speed.toFixed(1)}/min</div>
          </div>
          <div className="rounded border border-border/50 px-2 py-1.5">
            <div className="text-muted-foreground">ETA</div>
            <div className="font-mono font-semibold">{etaMin !== null ? `${Math.ceil(etaMin)} min` : "—"}</div>
          </div>
        </div>
      )}

      {/* Controles */}
      <div className="flex flex-wrap gap-2">
        {!running && !paused && (
          <button
            onClick={handleStart}
            disabled={loading || totalAtivos === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-pink-500 text-white rounded hover:bg-pink-600 disabled:opacity-50 disabled:cursor-not-allowed transition"
          >
            <Play className="h-3.5 w-3.5" />
            Iniciar geocodificação
          </button>
        )}
        {running && (
          <button
            onClick={handlePause}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-amber-500 text-white rounded hover:bg-amber-600 transition"
          >
            <Pause className="h-3.5 w-3.5" />
            Pausar
          </button>
        )}
        {paused && !running && pendingRef.current.length > 0 && (
          <button
            onClick={handleResume}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-500 text-white rounded hover:bg-emerald-600 transition"
          >
            <Play className="h-3.5 w-3.5" />
            Retomar ({pendingRef.current.length} restantes)
          </button>
        )}
        {!running && idsComErro.length > 0 && (
          <>
            <button
              onClick={handleReprocessarErros}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-orange-500 text-white rounded hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed transition"
            >
              <Play className="h-3.5 w-3.5" />
              Reprocessar com erros ({idsComErro.length})
            </button>
            <button
              onClick={handleLimparErros}
              className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium text-muted-foreground rounded hover:bg-muted transition"
            >
              Limpar lista de erros
            </button>
          </>
        )}
        {!running && (
          <button
            onClick={handleLimparHistorico}
            className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium text-muted-foreground rounded hover:bg-muted transition ml-auto"
          >
            Limpar histórico
          </button>
        )}
        {running && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground self-center" />}
      </div>

      {done && (
        <div className="flex items-center gap-2 rounded border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs">
          <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          <span>
            Concluído: {processed} processados, {processed - errors} sucessos, {errors} erros.
          </span>
        </div>
      )}

      {/* Log */}
      {logs.length > 0 && (
        <div className="space-y-1">
          <div className="text-xs text-muted-foreground font-medium">Últimas operações</div>
          <div className="max-h-56 overflow-y-auto rounded border border-border/50 bg-background/50 text-xs font-mono divide-y divide-border/30">
            {logs.map((l, i) => (
              <div key={i} className="flex items-start gap-2 px-2 py-1">
                {l.ok ? (
                  <CheckCircle2 className="h-3 w-3 text-emerald-500 mt-0.5 shrink-0" />
                ) : (
                  <AlertCircle className="h-3 w-3 text-red-500 mt-0.5 shrink-0" />
                )}
                <span className="text-muted-foreground w-16 shrink-0">#{l.id_cliente}</span>
                <span className={l.ok ? "" : "text-red-500"}>{l.message}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
