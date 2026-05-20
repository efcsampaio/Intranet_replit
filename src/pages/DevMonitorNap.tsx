import { useEffect, useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import { NAP_MONITOR_EMAILS } from "@/config/devFlags";
import { pageBgClass } from "@/lib/theme";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

type NapRow = {
  id: number | string;
  numero_nap: string | number | null;
  capacidade: number | null;
  total_ativos: number | null;
  cancelados_ultimo_ano: number | null;
  ocupacao_pct: number | null;
};

type ClienteAtivo = {
  id_cliente: number;
  nome: string | null;
  login_pppoe: string | null;
  endereco: string | null;
};

type ClienteCancelado = {
  id_cliente: number;
  nome: string | null;
  login_pppoe: string | null;
  data_cancelamento: string | null;
};

type NapMeta = {
  prefixo_nap: string;
  descricao: string | null;
  logradouro_base: string | null;
  bairro_base: string | null;
  num_min: number | null;
  num_max: number | null;
  total_clientes: number | null;
  qtd_logradouros: number | null;
  logradouros: string[] | null;
};

function statusFromPct(pct: number | null): { label: string; variant: "default" | "secondary" | "destructive"; className: string } {
  const p = pct ?? 0;
  if (p >= 85) return { label: "Crítica", variant: "destructive", className: "bg-red-500/15 text-red-600 border-red-500/30" };
  if (p >= 60) return { label: "Alerta", variant: "secondary", className: "bg-yellow-500/15 text-yellow-700 border-yellow-500/30" };
  return { label: "OK", variant: "default", className: "bg-green-500/15 text-green-700 border-green-500/30" };
}

const DevMonitorNap = () => {
  const { user } = useAuth();
  const userEmail = user?.email?.toLowerCase() ?? "";
  const isAdmin = user?.role === "admin";
  const isDev = NAP_MONITOR_EMAILS.includes(userEmail);
  const canEditCapacity = isDev; // editores autorizados por e-mail

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [rows, setRows] = useState<NapRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"todas" | "alerta" | "criticas">("todas");
  const [pageSize, setPageSize] = useState<number>(20);
  const [page, setPage] = useState<number>(1);

  const [selected, setSelected] = useState<NapRow | null>(null);
  const [napMeta, setNapMeta] = useState<NapMeta | null>(null);
  const [ativos, setAtivos] = useState<ClienteAtivo[]>([]);
  const [cancelados, setCancelados] = useState<ClienteCancelado[]>([]);
  const [detLoading, setDetLoading] = useState(false);
  const [editCap, setEditCap] = useState<string>("");
  const [savingCap, setSavingCap] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [enrichResult, setEnrichResult] = useState<string | null>(null);

  async function enriquecerNulls() {
    setEnriching(true);
    setEnrichResult(null);
    try {
      const { data, error } = await supabase.functions.invoke("enriquecer-clientes-null", {
        body: { limite: 200 },
      });
      if (error) throw error;
      setEnrichResult(JSON.stringify(data, null, 2));
      toast({
        title: "Lote processado",
        description: `${data?.atualizados ?? 0} atualizados • ${data?.total_null_restante ?? "?"} ainda NULL`,
      });
    } catch (e: any) {
      toast({ title: "Erro ao enriquecer", description: e?.message ?? String(e), variant: "destructive" });
    } finally {
      setEnriching(false);
    }
  }

  useEffect(() => {
    let cancelado = false;
    (async () => {
      setLoading(true);
      const todas: NapRow[] = [];
      const pageLimit = 1000;
      let error: unknown = null;

      for (let from = 0; ; from += pageLimit) {
        const { data, error: pageError } = await supabase
          .from("nap_ocupacao" as never)
          .select("*")
          .order("ocupacao_pct", { ascending: false, nullsFirst: false })
          .range(from, from + pageLimit - 1);

        if (pageError) {
          error = pageError;
          break;
        }

        const lote = ((data as NapRow[]) || []);
        todas.push(...lote);
        if (cancelado || lote.length < pageLimit) break;
      }

      if (!cancelado) {
        if (error) console.error("nap_ocupacao error:", error);
        setRows(todas);
        setLoading(false);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      const napStr = String(r.numero_nap ?? "").toLowerCase();
      if (q && !napStr.includes(q)) return false;
      const p = r.ocupacao_pct ?? 0;
      if (statusFilter === "alerta" && p < 75) return false;
      if (statusFilter === "criticas" && p < 85) return false;
      return true;
    });
  }, [rows, query, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paginated = useMemo(
    () => filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [filtered, currentPage, pageSize]
  );

  useEffect(() => {
    setPage(1);
  }, [query, statusFilter, pageSize]);

  async function openDetail(row: NapRow) {
    setSelected(row);
    setDetLoading(true);
    setAtivos([]);
    setCancelados([]);
    setNapMeta(null);
    setEditCap(row.capacidade != null ? String(row.capacidade) : "");

    const napStr = String(row.numero_nap ?? "");
    const umAnoAtras = new Date();
    umAnoAtras.setFullYear(umAnoAtras.getFullYear() - 1);
    const isoLimite = umAnoAtras.toISOString().slice(0, 10);

    const [a, c, meta] = await Promise.all([
      supabase
        .from("clientes_ixc")
        .select("id_cliente,nome,login_pppoe,endereco")
        .eq("prefixo_nap", napStr)
        .eq("status_internet", "A")
        .order("endereco", { ascending: true })
        .limit(500),
      supabase
        .from("clientes_ixc")
        .select("id_cliente,nome,login_pppoe,data_cancelamento")
        .eq("prefixo_nap", napStr)
        .eq("status_internet", "D")
        .gte("data_cancelamento", isoLimite)
        .order("data_cancelamento", { ascending: false })
        .limit(500),
      supabase
        .from("naps" as never)
        .select("prefixo_nap,descricao,logradouro_base,bairro_base,num_min,num_max,total_clientes,qtd_logradouros,logradouros")
        .eq("prefixo_nap", napStr)
        .maybeSingle(),
    ]);
    if (a.error) console.error(a.error);
    if (c.error) console.error(c.error);
    if (meta.error) console.warn("naps meta error:", meta.error);
    setAtivos((a.data as ClienteAtivo[]) || []);
    setCancelados((c.data as ClienteCancelado[]) || []);
    setNapMeta((meta.data as NapMeta | null) ?? null);
    setDetLoading(false);
  }

  async function saveCapacity() {
    if (!selected) return;
    const napStr = String(selected.numero_nap ?? "").trim();
    const numeroCaixa = Number(napStr);
    const parsed = parseInt(editCap, 10);
    if (!napStr || !Number.isFinite(numeroCaixa) || numeroCaixa <= 0 || !Number.isFinite(parsed) || parsed <= 0) {
      toast({ title: "Capacidade inválida", description: "Informe um número inteiro positivo.", variant: "destructive" });
      return;
    }
    setSavingCap(true);
    const { error } = await (supabase as any)
      .from("caixas_nap")
      .upsert(
        {
          prefixo_login: napStr,
          numero_caixa: numeroCaixa,
          capacidade_portas: parsed,
          atualizado_em: new Date().toISOString(),
          atualizado_por: user?.email ?? null,
        },
        { onConflict: "numero_caixa" }
      );
    setSavingCap(false);
    if (error) {
      console.error(error);
      toast({ title: "Erro ao salvar", description: error.message, variant: "destructive" });
      return;
    }
    const ativos = selected.total_ativos ?? 0;
    const newPct = parsed > 0 ? (ativos / parsed) * 100 : null;
    setSelected({ ...selected, capacidade: parsed, ocupacao_pct: newPct });
    setRows((prev) => prev.map((r) => (r.id === selected.id ? { ...r, capacidade: parsed, ocupacao_pct: newPct } : r)));
    toast({ title: "Capacidade atualizada", description: `NAP ${napStr} agora tem capacidade ${parsed}.` });

    // Sincroniza faixa de numeração (rua/bairro/num_ini/num_fim) desta NAP
    supabase.functions
      .invoke("sync-nap-faixa-numeracao", { body: { prefixo_nap: napStr } })
      .catch((e) => console.warn("sync-nap-faixa-numeracao falhou:", e));
  }

  const [syncingFaixa, setSyncingFaixa] = useState(false);
  async function syncFaixaNumeracao() {
    setSyncingFaixa(true);
    try {
      const { data, error } = await supabase.functions.invoke("sync-nap-faixa-numeracao", { body: {} });
      if (error) throw error;
      toast({
        title: "Faixas sincronizadas",
        description: `${data?.upserted ?? 0} NAPs atualizadas (${data?.skipped ?? 0} sem dados suficientes).`,
      });
    } catch (e: any) {
      toast({ title: "Erro ao sincronizar faixas", description: e?.message ?? String(e), variant: "destructive" });
    } finally {
      setSyncingFaixa(false);
    }
  }

  const [syncingOsm, setSyncingOsm] = useState(false);
  const [isSyncingOsmTudo, setIsSyncingOsmTudo] = useState(false);
  const [osmStatus, setOsmStatus] = useState<{
    totalProcessed: number;
    faixas_com_rua: number | null;
    faixas_total: number | null;
    ruas_osm_total: number | null;
  }>({ totalProcessed: 0, faixas_com_rua: null, faixas_total: null, ruas_osm_total: null });

  async function callSyncOsmOnce() {
    const { data: sess } = await supabase.auth.getSession();
    const token = sess?.session?.access_token;
    const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/sync-ruas-osm`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ limit: 30 }),
    });
    const text = await response.text();
    console.log("[sync-ruas-osm] status:", response.status);
    console.log("[sync-ruas-osm] body raw:", text);
    let result: any = {};
    try {
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      result = jsonMatch ? JSON.parse(jsonMatch[0]) : {};
    } catch (e) {
      console.error("[sync-ruas-osm] parse error:", e, "raw text:", text);
    }
    // Desembrulha estrutura antiga do supabase.functions.invoke (data: {...}) se aparecer
    const unwrapped = result?.data && typeof result.data === "object" && "ruas_osm" in result.data
      ? result.data
      : result;
    console.log("[sync-ruas-osm] parsed result:", unwrapped);
    if (!response.ok) throw new Error(unwrapped?.error ?? result?.error ?? `HTTP ${response.status}`);
    return unwrapped as {
      processed?: number;
      upserted_ruas?: number;
      ruas_osm?: number;
      faixas_com_rua?: number;
      faixas_total?: number;
    };
  }

  async function syncRuasOsm() {
    setSyncingOsm(true);
    try {
      const data = await callSyncOsmOnce();
      setOsmStatus((s) => ({
        totalProcessed: s.totalProcessed + (data?.processed ?? 0),
        faixas_com_rua: data?.faixas_com_rua ?? s.faixas_com_rua,
        faixas_total: data?.faixas_total ?? s.faixas_total,
        ruas_osm_total: data?.ruas_osm ?? s.ruas_osm_total,
      }));
      toast({
        title: "Ruas OSM sincronizadas",
        description: `Processadas ${data?.processed ?? 0} • +${data?.upserted_ruas ?? 0} ruas • Total ruas: ${data?.ruas_osm ?? "?"} • Faixas com rua: ${data?.faixas_com_rua ?? "?"}/${data?.faixas_total ?? "?"}`,
      });
    } catch (e: any) {
      toast({ title: "Erro ao sincronizar ruas OSM", description: e?.message ?? String(e), variant: "destructive" });
    } finally {
      setSyncingOsm(false);
    }
  }

  async function handleSyncOsmTudo() {
    setIsSyncingOsmTudo(true);
    let totalProcessed = 0;
    let lastData: Awaited<ReturnType<typeof callSyncOsmOnce>> | null = null;
    const MAX_ITER = 200;
    try {
      for (let i = 0; i < MAX_ITER; i++) {
        const data = await callSyncOsmOnce();
        lastData = data;
        const processed = data?.processed ?? 0;
        totalProcessed += processed;
        setOsmStatus({
          totalProcessed,
          faixas_com_rua: data?.faixas_com_rua ?? null,
          faixas_total: data?.faixas_total ?? null,
          ruas_osm_total: data?.ruas_osm ?? null,
        });
        if (processed === 0) break;
        if (
          typeof data?.faixas_com_rua === "number" &&
          typeof data?.faixas_total === "number" &&
          data.faixas_com_rua >= data.faixas_total
        )
          break;
        await new Promise((r) => setTimeout(r, 300));
      }
      toast({
        title: "Sync OSM finalizado",
        description: `${totalProcessed} faixas processadas • ${lastData?.faixas_com_rua ?? "?"}/${lastData?.faixas_total ?? "?"} com rua vinculada • Ruas OSM: ${lastData?.ruas_osm ?? "?"}`,
      });
    } catch (e: any) {
      toast({ title: "Erro no sync OSM (TUDO)", description: e?.message ?? String(e), variant: "destructive" });
    } finally {
      setIsSyncingOsmTudo(false);
    }
  }

  const [importingKmz, setImportingKmz] = useState(false);
  async function handleKmzUpload(file: File) {
    setImportingKmz(true);
    try {
      const path = "naps.kmz";
      const { error: upErr } = await supabase.storage
        .from("kmz-imports")
        .upload(path, file, { upsert: true, contentType: "application/vnd.google-earth.kmz" });
      if (upErr) throw upErr;
      const { data: pub } = supabase.storage.from("kmz-imports").getPublicUrl(path);
      const publicUrl = `${pub.publicUrl}?t=${Date.now()}`;
      const { data, error } = await supabase.functions.invoke("import-kmz-naps", { body: { url: publicUrl } });
      if (error) throw error;
      toast({
        title: "KMZ importado",
        description: `${data?.importados ?? 0} placemarks • ${data?.naps_coords_atualizado ?? 0} NAPs com coords • ${data?.naps_tipo_atualizado ?? 0} tipo_nap • ignorados ${data?.ignorados ?? 0}`,
      });
    } catch (e: any) {
      toast({ title: "Erro ao importar KMZ", description: e?.message ?? String(e), variant: "destructive" });
    } finally {
      setImportingKmz(false);
    }
  }

  if (!isAdmin && !isDev) return <Navigate to="/dashboard" replace />;

  return (
    <div className={pageBgClass}>
      <DashboardHeader onMenuToggle={() => setSidebarOpen(!sidebarOpen)} />
      <DashboardSidebar mobileOpen={sidebarOpen} onMobileClose={() => setSidebarOpen(false)} />
      <main className="container mx-auto px-4 py-6 max-w-6xl">
        <div className="mb-4">
          <h1 className="text-xl font-semibold">Monitor de NAPs</h1>
          <p className="text-sm text-muted-foreground">
            Visão de ocupação por caixa NAP. Clique numa linha para ver clientes ativos e cancelamentos do último ano.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 mb-4">
          <Input
            placeholder="Buscar por NAP (ex: 203)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="sm:max-w-xs bg-slate-900/70 text-slate-100 border-white/10 placeholder:text-slate-400"
          />
          <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as typeof statusFilter)}>
            <SelectTrigger className="sm:max-w-xs bg-slate-900/70 text-slate-100 border-white/10">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas</SelectItem>
              <SelectItem value="alerta">Em alerta (≥75%)</SelectItem>
              <SelectItem value="criticas">Críticas (≥85%)</SelectItem>
            </SelectContent>
          </Select>
          <div className="text-sm text-muted-foreground self-center">
            {loading ? "Carregando..." : `${filtered.length} NAPs`}
          </div>
          {(isAdmin || isDev) && (
            <Button
              size="sm"
              variant="outline"
              onClick={enriquecerNulls}
              disabled={enriching}
              className="sm:ml-auto bg-slate-900 hover:bg-slate-800 text-slate-100 border-slate-700"
            >
              {enriching ? "Enriquecendo..." : "Enriquecer NULLs (lote 200)"}
            </Button>
          )}
          {(isAdmin || isDev) && (
            <Button
              size="sm"
              variant="outline"
              onClick={syncFaixaNumeracao}
              disabled={syncingFaixa}
              className="bg-slate-900 hover:bg-slate-800 text-slate-100 border-slate-700"
            >
              {syncingFaixa ? "Sincronizando..." : "Sincronizar faixas NAP"}
            </Button>
          )}
          {(isAdmin || isDev) && (
            <Button
              size="sm"
              variant="outline"
              onClick={syncRuasOsm}
              disabled={syncingOsm || isSyncingOsmTudo}
              className="bg-slate-900 hover:bg-slate-800 text-slate-100 border-slate-700"
            >
              {syncingOsm ? "Sincronizando OSM..." : "Sincronizar ruas OSM (30)"}
            </Button>
          )}
          {(isAdmin || isDev) && (
            <Button
              size="sm"
              variant="outline"
              onClick={handleSyncOsmTudo}
              disabled={syncingOsm || isSyncingOsmTudo}
              className="bg-slate-900 hover:bg-slate-800 text-slate-100 border-slate-700"
            >
              {isSyncingOsmTudo ? "Sincronizando TUDO..." : "Sincronizar ruas OSM (TUDO)"}
            </Button>
          )}
          {(isAdmin || isDev) && (
            <label className="inline-flex">
              <input
                type="file"
                accept=".kmz,application/vnd.google-earth.kmz"
                className="hidden"
                disabled={importingKmz}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleKmzUpload(f);
                  e.target.value = "";
                }}
              />
              <Button
                asChild
                size="sm"
                variant="outline"
                disabled={importingKmz}
                className="bg-slate-900 hover:bg-slate-800 text-slate-100 border-slate-700"
              >
                <span>{importingKmz ? "Importando KMZ..." : "Importar KMZ NAPs"}</span>
              </Button>
            </label>
          )}
        </div>

        {(osmStatus.faixas_total !== null || isSyncingOsmTudo) && (
          <div className="mb-4 flex items-center gap-2 text-xs text-slate-300">
            {isSyncingOsmTudo && (
              <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-slate-400 border-t-transparent" />
            )}
            <span>
              Status sync OSM: {osmStatus.faixas_com_rua ?? "?"}/{osmStatus.faixas_total ?? "?"} com rua
              {" • "}Ruas OSM: {osmStatus.ruas_osm_total ?? "?"}
              {" • "}{osmStatus.totalProcessed} processadas nesta sessão
            </span>
          </div>
        )}



        {enrichResult && (
          <pre className="mb-4 rounded-md border border-white/10 bg-slate-900/70 text-slate-100 p-3 text-xs overflow-auto">
{enrichResult}
          </pre>
        )}

        <div className="rounded-md border border-white/10 bg-slate-900/70 text-slate-100 shadow-sm">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>NAP</TableHead>
                <TableHead className="text-right">Ativos</TableHead>
                <TableHead className="text-right">Capacidade</TableHead>
                <TableHead className="text-right">Ocupação</TableHead>
                <TableHead className="text-right">Cancelados (1a)</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginated.map((r) => {
                const st = statusFromPct(r.ocupacao_pct);
                return (
                  <TableRow
                    key={String(r.id)}
                    className="cursor-pointer"
                    onClick={() => openDetail(r)}
                  >
                    <TableCell className="font-medium">{r.numero_nap}</TableCell>
                    <TableCell className="text-right">{r.total_ativos ?? 0}</TableCell>
                    <TableCell className="text-right">{r.capacidade ?? "-"}</TableCell>
                    <TableCell className="text-right">
                      {r.ocupacao_pct != null ? `${Number(r.ocupacao_pct).toFixed(1)}%` : "-"}
                    </TableCell>
                    <TableCell className="text-right">{r.cancelados_ultimo_ano ?? 0}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={cn("border", st.className)}>
                        {st.label}
                      </Badge>
                    </TableCell>
                  </TableRow>
                );
              })}
              {!loading && filtered.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                    Nenhuma NAP encontrada
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>

        <div className="mt-3 flex flex-col sm:flex-row items-center justify-between gap-3 text-sm text-slate-300">
          <div className="flex items-center gap-2">
            <span>Linhas por página:</span>
            <Select value={String(pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
              <SelectTrigger className="h-8 w-20 bg-slate-900/70 text-slate-100 border-white/10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[10, 20, 50, 100].map((n) => (
                  <SelectItem key={n} value={String(n)}>{n}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-muted-foreground">
              {filtered.length === 0
                ? "0 de 0"
                : `${(currentPage - 1) * pageSize + 1}-${Math.min(currentPage * pageSize, filtered.length)} de ${filtered.length}`}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setPage(1)}
              disabled={currentPage <= 1}
              className="bg-slate-900 hover:bg-slate-800 text-slate-100 border-slate-700"
            >«</Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={currentPage <= 1}
              className="bg-slate-900 hover:bg-slate-800 text-slate-100 border-slate-700"
            >Anterior</Button>
            <span>Página {currentPage} de {totalPages}</span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage >= totalPages}
              className="bg-slate-900 hover:bg-slate-800 text-slate-100 border-slate-700"
            >Próxima</Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setPage(totalPages)}
              disabled={currentPage >= totalPages}
              className="bg-slate-900 hover:bg-slate-800 text-slate-100 border-slate-700"
            >»</Button>
          </div>
        </div>

        <Sheet open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
          <SheetContent className="w-full sm:max-w-2xl overflow-y-auto">
            <SheetHeader>
              <SheetTitle className="text-base sm:text-lg leading-snug">
                {napMeta?.descricao
                  ? napMeta.descricao
                  : `NAP ${selected?.numero_nap}${
                      napMeta?.total_clientes != null
                        ? ` (${napMeta.total_clientes} clientes ativos)`
                        : ""
                    }`}
              </SheetTitle>
              {napMeta?.qtd_logradouros != null && napMeta.qtd_logradouros > 1 && (
                <div className="mt-2">
                  <TooltipProvider delayDuration={150}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Badge variant="secondary" className="cursor-help">
                          {napMeta.qtd_logradouros} ruas diferentes
                        </Badge>
                      </TooltipTrigger>
                      <TooltipContent className="max-w-xs">
                        <div className="text-xs font-semibold mb-1">Logradouros atendidos:</div>
                        <ul className="text-xs space-y-0.5 list-disc list-inside">
                          {(napMeta.logradouros ?? []).map((l) => (
                            <li key={l}>{l}</li>
                          ))}
                        </ul>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
              )}
            </SheetHeader>

            {selected && (
              <div className="mt-4 space-y-6">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-md border p-3">
                    <div className="text-xs text-muted-foreground">Ativos</div>
                    <div className="text-lg font-semibold">{selected.total_ativos ?? 0}</div>
                  </div>
                  <div className="rounded-md border p-3">
                    <div className="text-xs text-muted-foreground">Capacidade</div>
                    {canEditCapacity ? (
                      <div className="flex items-center gap-2 mt-1">
                        <Input
                          type="number"
                          min={1}
                          value={editCap}
                          onChange={(e) => setEditCap(e.target.value)}
                          className="h-8 w-20 text-sm"
                        />
                        <Button
                          size="sm"
                          onClick={saveCapacity}
                          disabled={savingCap || editCap === String(selected.capacidade ?? "")}
                        >
                          {savingCap ? "Salvando..." : "Salvar"}
                        </Button>
                      </div>
                    ) : (
                      <div className="text-lg font-semibold">{selected.capacidade ?? "-"}</div>
                    )}
                  </div>
                  <div className="rounded-md border p-3">
                    <div className="text-xs text-muted-foreground">Ocupação</div>
                    <div className="text-lg font-semibold">
                      {selected.ocupacao_pct != null ? `${Number(selected.ocupacao_pct).toFixed(1)}%` : "-"}
                    </div>
                  </div>
                  <div className="rounded-md border p-3">
                    <div className="text-xs text-muted-foreground">Cancelados (1a)</div>
                    <div className="text-lg font-semibold">{selected.cancelados_ultimo_ano ?? 0}</div>
                  </div>
                </div>

                <div>
                  <h3 className="font-semibold mb-2">Clientes ativos ({ativos.length})</h3>
                  <div className="rounded-md border max-h-80 overflow-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>ID</TableHead>
                          <TableHead>Nome</TableHead>
                          <TableHead>Login</TableHead>
                          <TableHead>Endereço</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {detLoading && (
                          <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground">Carregando...</TableCell></TableRow>
                        )}
                        {!detLoading && ativos.map((c) => (
                          <TableRow key={`a-${c.id_cliente}`}>
                            <TableCell>{c.id_cliente}</TableCell>
                            <TableCell>{c.nome}</TableCell>
                            <TableCell className="font-mono text-xs">{c.login_pppoe}</TableCell>
                            <TableCell className="text-xs">{c.endereco}</TableCell>
                          </TableRow>
                        ))}
                        {!detLoading && ativos.length === 0 && (
                          <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground">Nenhum ativo</TableCell></TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </div>

                <div>
                  <h3 className="font-semibold mb-2">Cancelados no último ano ({cancelados.length})</h3>
                  <div className="rounded-md border max-h-80 overflow-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>ID</TableHead>
                          <TableHead>Nome</TableHead>
                          <TableHead>Login</TableHead>
                          <TableHead>Cancelamento</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {!detLoading && cancelados.map((c) => (
                          <TableRow key={`c-${c.id_cliente}`}>
                            <TableCell>{c.id_cliente}</TableCell>
                            <TableCell>{c.nome}</TableCell>
                            <TableCell className="font-mono text-xs">{c.login_pppoe}</TableCell>
                            <TableCell>{c.data_cancelamento}</TableCell>
                          </TableRow>
                        ))}
                        {!detLoading && cancelados.length === 0 && (
                          <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground">Nenhum cancelamento no último ano</TableCell></TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              </div>
            )}
          </SheetContent>
        </Sheet>
      </main>
    </div>
  );
};

export default DevMonitorNap;
