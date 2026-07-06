// DiscardedNapsPanel — Tabela colapsável com todas as NAPs descartadas + diagnóstico.
// Objetivo: em <10s o usuário identifica por que qualquer NAP não gerou fila.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  ShieldAlert, ChevronDown, ChevronRight, Stethoscope, Search,
  ArrowUpDown, Loader2, MapPin,
} from "lucide-react";
import type { NapCommercialMetrics, NapEligibility } from "@/modules/atlas/providers/types";
import { useRadarProviders } from "@/modules/atlas/providers/RadarProvidersContext";
import { NapDiagnosticModal } from "./NapDiagnosticModal";

interface Props {
  naps: NapCommercialMetrics[];
}

const REASON_LABEL: Record<string, string> = {
  ok: "OK",
  nao_verificado: "Aguardando validação",
  sem_geolocalizacao: "Sem geolocalização",
  sem_ruas_no_raio: "Sem ruas no raio",
  sem_ceps_descobertos: "Sem CEPs descobertos",
  falha_datastone: "Falha Data Stone",
  sem_leads: "Sem leads",
  somente_clientes_ativos: "Só clientes ativos",
  sem_candidatos_no_raio: "Sem candidatos no raio",
  erro_interno: "Erro interno",
};

type FilterKey = "todos" | "sem_ruas" | "sem_cep" | "sem_leads" | "clientes_ativos" | "erro";

const FILTERS: Array<{ key: FilterKey; label: string; matches: (r: string) => boolean }> = [
  { key: "todos",           label: "Todos",            matches: () => true },
  { key: "sem_ruas",        label: "Sem ruas",         matches: (r) => r === "sem_ruas_no_raio" || r === "sem_geolocalizacao" },
  { key: "sem_cep",         label: "Sem CEP",          matches: (r) => r === "sem_ceps_descobertos" },
  { key: "sem_leads",       label: "Sem leads",        matches: (r) => r === "sem_leads" || r === "sem_candidatos_no_raio" },
  { key: "clientes_ativos", label: "Só clientes ativos", matches: (r) => r === "somente_clientes_ativos" },
  { key: "erro",            label: "Erro de consulta", matches: (r) => r === "falha_datastone" || r === "erro_interno" },
];

type SortKey = "score" | "livres" | "checked_at";

const SORTS: Array<{ key: SortKey; label: string }> = [
  { key: "score", label: "Score" },
  { key: "livres", label: "Portas livres" },
  { key: "checked_at", label: "Última validação" },
];

function fmtWhen(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const diff = Date.now() - d.getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "agora";
  if (mins < 60) return `${mins}m atrás`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `${h}h atrás`;
  return `${Math.floor(h / 24)}d atrás`;
}

export function DiscardedNapsPanel({ naps }: Props) {
  const { napCommercial } = useRadarProviders();
  const [open, setOpen] = useState(false);
  const [eligMap, setEligMap] = useState<Map<string, NapEligibility>>(new Map());
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<FilterKey>("todos");
  const [sort, setSort] = useState<SortKey>("score");
  const [q, setQ] = useState("");
  const [diagOpen, setDiagOpen] = useState(false);
  const [diagPrefixo, setDiagPrefixo] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await napCommercial.listEligibility();
      const map = new Map<string, NapEligibility>();
      for (const r of rows) map.set(r.prefixo_nap, r);
      setEligMap(map);
    } catch (e) {
      console.error("[discarded] load", e);
    } finally {
      setLoading(false);
    }
  }, [napCommercial]);

  useEffect(() => { if (open) load(); }, [open, load]);

  const rows = useMemo(() => {
    const napByPref = new Map(naps.map((n) => [n.prefixo_nap, n]));
    const matcher = FILTERS.find((f) => f.key === filter)!.matches;
    const term = q.trim().toLowerCase();
    const list = naps
      .map((n) => {
        const e = eligMap.get(n.prefixo_nap);
        if (!e || e.eligible) return null;
        if (!matcher(e.reason)) return null;
        if (term) {
          const hay = `${n.prefixo_nap} ${n.nome_exibido} ${n.bairro ?? ""}`.toLowerCase();
          if (!hay.includes(term)) return null;
        }
        return { nap: n, elig: e };
      })
      .filter(Boolean) as Array<{ nap: NapCommercialMetrics; elig: NapEligibility }>;

    list.sort((a, b) => {
      if (sort === "score") return b.nap.score - a.nap.score;
      if (sort === "livres") return b.nap.livres - a.nap.livres;
      return (b.elig.checked_at || "").localeCompare(a.elig.checked_at || "");
    });
    void napByPref;
    return list;
  }, [naps, eligMap, filter, sort, q]);

  const totalDescartadas = useMemo(() => {
    let n = 0;
    for (const nap of naps) {
      const e = eligMap.get(nap.prefixo_nap);
      if (e && !e.eligible) n++;
    }
    return n;
  }, [naps, eligMap]);

  const openDiag = (prefixo: string) => {
    setDiagPrefixo(prefixo);
    setDiagOpen(true);
  };

  return (
    <Card className="bg-slate-900/70 border-white/10 backdrop-blur overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full px-4 py-3 flex items-center gap-2.5 border-b border-white/10 hover:bg-slate-800/40 transition"
      >
        <div className="h-8 w-8 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center">
          <ShieldAlert className="h-4 w-4 text-amber-300" />
        </div>
        <div className="flex-1 min-w-0 text-left">
          <div className="text-[10px] uppercase tracking-widest text-amber-300/80 font-medium">Diagnóstico</div>
          <div className="text-sm font-semibold text-slate-100 leading-tight">
            NAPs descartadas {open ? "" : `(${totalDescartadas})`}
          </div>
        </div>
        {loading && open && <Loader2 className="h-4 w-4 animate-spin text-slate-400" />}
        {open ? <ChevronDown className="h-4 w-4 text-slate-400" /> : <ChevronRight className="h-4 w-4 text-slate-400" />}
      </button>

      {open && (
        <>
          {/* Toolbar */}
          <div className="px-3 py-2 border-b border-white/5 bg-slate-950/40 space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {FILTERS.map((f) => (
                <button
                  key={f.key}
                  onClick={() => setFilter(f.key)}
                  className={[
                    "text-[10px] px-2 py-1 rounded-md border transition",
                    filter === f.key
                      ? "bg-cyan-500/20 border-cyan-500/50 text-cyan-100"
                      : "bg-slate-900/60 border-white/10 text-slate-400 hover:text-slate-200 hover:border-white/20",
                  ].join(" ")}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-slate-500" />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Buscar NAP, nome ou bairro…"
                  className="h-7 pl-6 text-[11px] bg-slate-900 border-white/10 text-slate-100 placeholder:text-slate-500"
                />
              </div>
              <div className="flex items-center gap-1 text-[10px] text-slate-400">
                <ArrowUpDown className="h-3 w-3" />
                {SORTS.map((s) => (
                  <button
                    key={s.key}
                    onClick={() => setSort(s.key)}
                    className={[
                      "px-1.5 py-0.5 rounded",
                      sort === s.key
                        ? "bg-cyan-500/20 text-cyan-100"
                        : "text-slate-400 hover:text-slate-200",
                    ].join(" ")}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <Button
                size="sm" variant="outline" onClick={() => setDiagOpen(true)}
                className="h-7 px-2 border-white/15 bg-slate-800/60 text-cyan-200 hover:bg-slate-700/80 hover:text-white text-[10px]"
                title="Forçar diagnóstico de qualquer NAP pelo prefixo"
              >
                <Stethoscope className="h-3 w-3 mr-1" /> Forçar
              </Button>
              <Button
                size="sm" variant="outline"
                onClick={() => {
                  const first = naps
                    .map((n) => ({ n, e: eligMap.get(n.prefixo_nap) }))
                    .find(({ e }) => e && !e.eligible && e.reason === "sem_leads");
                  if (!first) {
                    return;
                  }
                  openDiag(first.n.prefixo_nap);
                }}
                disabled={!Array.from(eligMap.values()).some((e) => !e.eligible && e.reason === "sem_leads")}
                className="h-7 px-2 border-amber-500/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 text-[10px]"
                title="Abrir diagnóstico da primeira NAP que chegou até a Data Stone mas sem leads"
              >
                <Stethoscope className="h-3 w-3 mr-1" /> 1ª sem leads
              </Button>
            </div>
          </div>


          <ScrollArea className="max-h-[400px]">
            <table className="w-full text-[11px]">
              <thead className="sticky top-0 bg-slate-950/90 backdrop-blur z-10">
                <tr className="text-left text-[10px] uppercase tracking-wider text-slate-500 border-b border-white/5">
                  <th className="px-3 py-2 font-medium">NAP</th>
                  <th className="px-3 py-2 font-medium">Bairro</th>
                  <th className="px-3 py-2 font-medium text-right">Score</th>
                  <th className="px-3 py-2 font-medium text-right">Livres</th>
                  <th className="px-3 py-2 font-medium">Motivo</th>
                  <th className="px-3 py-2 font-medium">Validado</th>
                  <th className="px-3 py-2 font-medium text-right">Ação</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-3 py-8 text-center text-slate-500 italic">
                      {loading ? "Carregando…" : totalDescartadas === 0
                        ? "Nenhuma NAP descartada — todas elegíveis ou pendentes."
                        : "Nenhuma NAP corresponde ao filtro."}
                    </td>
                  </tr>
                )}
                {rows.map(({ nap, elig }) => (
                  <tr key={nap.prefixo_nap} className="border-b border-white/5 hover:bg-slate-800/30 transition">
                    <td className="px-3 py-2 font-mono text-slate-200">{nap.prefixo_nap}</td>
                    <td className="px-3 py-2 text-slate-300">
                      {nap.bairro ? (
                        <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3 text-slate-500" />{nap.bairro}</span>
                      ) : <span className="text-slate-600">—</span>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-200">{nap.score}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-200">{nap.livres}</td>
                    <td className="px-3 py-2">
                      <span className="inline-block px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/20 text-amber-200 text-[10px]">
                        {REASON_LABEL[elig.reason] ?? elig.reason}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-500 tabular-nums">{fmtWhen(elig.checked_at)}</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        onClick={() => openDiag(nap.prefixo_nap)}
                        className="inline-flex items-center gap-1 rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[10px] text-cyan-200 hover:bg-cyan-500/20 hover:text-cyan-100"
                      >
                        <Stethoscope className="h-3 w-3" /> Ver diagnóstico
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollArea>
        </>
      )}

      <NapDiagnosticModal
        open={diagOpen}
        onOpenChange={(v) => { setDiagOpen(v); if (!v) setDiagPrefixo(null); }}
        initialPrefixo={diagPrefixo}
        allowForce={!diagPrefixo}
      />
    </Card>
  );
}
