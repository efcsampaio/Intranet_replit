import { useEffect, useState } from "react";
import { Loader2, Search, AlertTriangle, RefreshCw, Boxes } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { DEV_USER_EMAIL } from "@/config/devFlags";

interface CaixaRow {
  id: number;
  numero_caixa: number;
  prefixo_login: string;
  capacidade_portas: number | null;
  localizacao: string | null;
  atualizado_por: string | null;
  atualizado_em: string | null;
}

interface OcupacaoResumo {
  numero_caixa: number;
  capacidade: number | null;
  clientes_ativos: number;
  percentual: number | null;
  status: { codigo: string; cor: string; label: string; acionar_infra: boolean };
}

const CAPACIDADES = [8, 16, 24];

export default function CaixasNapAdmin() {
  const { user } = useAuth();
  const isAllowed = user?.email?.toLowerCase() === DEV_USER_EMAIL;

  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<CaixaRow[]>([]);
  const [localEdits, setLocalEdits] = useState<Record<number, string>>({});
  const [savingId, setSavingId] = useState<number | null>(null);
  const [ocupLoadingNum, setOcupLoadingNum] = useState<number | null>(null);
  const [ocupacao, setOcupacao] = useState<OcupacaoResumo | null>(null);

  async function load() {
    setLoading(true);
    const { data, error } = await supabase
      .from("caixas_nap")
      .select("id, numero_caixa, prefixo_login, capacidade_portas, localizacao, atualizado_por, atualizado_em")
      .order("numero_caixa", { ascending: true });
    if (error) {
      toast.error("Erro ao carregar caixas: " + error.message);
    } else {
      setRows((data ?? []) as CaixaRow[]);
    }
    setLoading(false);
  }

  useEffect(() => {
    if (isAllowed) load();
  }, [isAllowed]);

  if (!isAllowed) return null;

  async function patchRow(id: number, patch: Partial<CaixaRow>) {
    setSavingId(id);
    const updates = {
      ...patch,
      atualizado_por: user?.email ?? null,
      atualizado_em: new Date().toISOString(),
    };
    const { error } = await supabase.from("caixas_nap").update(updates).eq("id", id);
    setSavingId(null);
    if (error) {
      toast.error("Erro ao salvar: " + error.message);
      return false;
    }
    toast.success("Salvo");
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...updates } : r)));
    return true;
  }

  async function handleCapacidade(row: CaixaRow, value: string) {
    const v = value === "" ? null : Number(value);
    await patchRow(row.id, { capacidade_portas: v });
  }

  async function handleLocalizacaoBlur(row: CaixaRow) {
    const newVal = localEdits[row.id];
    if (newVal === undefined) return;
    if ((newVal ?? "") === (row.localizacao ?? "")) return;
    await patchRow(row.id, { localizacao: newVal || null });
  }

  async function handleVerOcupacao(numero: number) {
    setOcupLoadingNum(numero);
    setOcupacao(null);
    try {
      const { data, error } = await supabase.functions.invoke("caixa-ocupacao", {
        body: { numero_caixa: numero },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setOcupacao(data as OcupacaoResumo);
    } catch (e) {
      toast.error("Erro: " + (e instanceof Error ? e.message : String(e)));
    } finally {
      setOcupLoadingNum(null);
    }
  }

  function fmtDate(s: string | null) {
    if (!s) return "—";
    try {
      return new Date(s).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
    } catch {
      return s;
    }
  }

  return (
    <section className="rounded-lg border-2 border-dashed border-fuchsia-500/40 bg-card/50 p-4 space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Boxes className="h-4 w-4 text-fuchsia-500" />
          <span className="text-xs font-mono uppercase tracking-wider text-fuchsia-500">[DEV]</span>
          <h2 className="text-sm font-semibold">Gestão de Caixas NAP</h2>
        </div>
        <button
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-border rounded hover:bg-muted/40 disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Atualizar
        </button>
      </div>

      <div className="overflow-x-auto rounded border border-border/50">
        <table className="w-full text-xs">
          <thead className="bg-muted/40 text-muted-foreground">
            <tr>
              <th className="text-left px-3 py-2 font-medium">Caixa</th>
              <th className="text-left px-3 py-2 font-medium">Prefixo</th>
              <th className="text-left px-3 py-2 font-medium">Capacidade</th>
              <th className="text-left px-3 py-2 font-medium">Localização</th>
              <th className="text-left px-3 py-2 font-medium">Atualizado</th>
              <th className="text-left px-3 py-2 font-medium">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/30">
            {loading && rows.length === 0 && (
              <tr><td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">Carregando…</td></tr>
            )}
            {!loading && rows.length === 0 && (
              <tr><td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">Nenhuma caixa cadastrada ainda.</td></tr>
            )}
            {rows.map((r) => {
              const isSaving = savingId === r.id;
              const locVal = localEdits[r.id] ?? r.localizacao ?? "";
              return (
                <tr key={r.id} className="hover:bg-muted/20">
                  <td className="px-3 py-2 font-mono font-semibold">CA_{r.numero_caixa}</td>
                  <td className="px-3 py-2 font-mono text-muted-foreground">{r.prefixo_login}</td>
                  <td className="px-3 py-2">
                    <select
                      value={r.capacidade_portas ?? ""}
                      onChange={(e) => handleCapacidade(r, e.target.value)}
                      disabled={isSaving}
                      className="px-2 py-1 text-xs bg-background border border-border rounded disabled:opacity-50"
                    >
                      <option value="">—</option>
                      {CAPACIDADES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="text"
                      value={locVal}
                      onChange={(e) => setLocalEdits((s) => ({ ...s, [r.id]: e.target.value }))}
                      onBlur={() => handleLocalizacaoBlur(r)}
                      disabled={isSaving}
                      placeholder="Endereço / referência"
                      className="w-full min-w-[200px] px-2 py-1 text-xs bg-background border border-border rounded disabled:opacity-50"
                    />
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">
                    <div className="leading-tight">
                      <div>{r.atualizado_por ?? "—"}</div>
                      <div className="text-[10px]">{fmtDate(r.atualizado_em)}</div>
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <button
                      onClick={() => handleVerOcupacao(r.numero_caixa)}
                      disabled={ocupLoadingNum === r.numero_caixa}
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs bg-fuchsia-500/20 border border-fuchsia-400/50 text-fuchsia-300 rounded hover:bg-fuchsia-500/30 disabled:opacity-50"
                    >
                      {ocupLoadingNum === r.numero_caixa ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Search className="h-3 w-3" />
                      )}
                      Ver ocupação
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {ocupacao && (
        <div className="rounded-lg border border-border/50 bg-background/50 p-3 space-y-2">
          <div className="flex items-center gap-2">
            <span className="inline-block h-3 w-3 rounded-full" style={{ backgroundColor: ocupacao.status.cor }} />
            <span className="text-sm font-semibold" style={{ color: ocupacao.status.cor }}>
              CA_{ocupacao.numero_caixa} — {ocupacao.status.label}
            </span>
          </div>
          <div className="text-xs text-muted-foreground">
            Ativos: <b className="text-foreground">{ocupacao.clientes_ativos}</b>
            {ocupacao.capacidade ? <> / {ocupacao.capacidade} portas</> : <> (capacidade não cadastrada)</>}
            {ocupacao.percentual != null && <> · ocupação <b className="text-foreground">{ocupacao.percentual}%</b></>}
          </div>
          {ocupacao.status.acionar_infra && (
            <div className="flex items-start gap-2 rounded border border-red-500/50 bg-red-500/10 px-3 py-2 text-xs text-red-400">
              <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              <span className="font-semibold">Caixa CRÍTICA — acionar equipe de Infraestrutura.</span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
