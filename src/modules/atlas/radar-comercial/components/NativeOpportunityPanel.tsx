// NativeOpportunityPanel — Fila comercial "rua inteira" para a NAP.
// Chama a edge function atlas-nap-whole-street, que busca DataStone por CEP
// da rua base (public.naps.logradouro_base) e filtra localmente por rua.
// A viabilidade final deve ser confirmada pela equipe antes do fechamento.
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Loader2, Sparkles, Phone, Home, AlertTriangle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

interface Props {
  prefixo: string;
}

interface WholeStreetLead {
  nome: string;
  telefone: string | null;
  whatsapp: string | null;
  email: string | null;
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
  cep: string;
  endereco_completo: string;
  origem: string;
  status: string;
}
interface WholeStreetStats {
  rua: string;
  bairro: string;
  cidade: string;
  cep_source: string;
  ceps_consultados: string[];
  leads_returned: number;
  leads_same_street: number;
  address_incomplete: number;
  ativos_removidos: number;
  oportunidades_finais: number;
  duration_ms: number;
  motivo?: string;
  error?: string | null;
}
interface WholeStreetResult {
  oportunidades: WholeStreetLead[];
  stats: WholeStreetStats;
}

export function NativeOpportunityPanel({ prefixo }: Props) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<WholeStreetResult | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function run() {
    setLoading(true);
    setErr(null);
    setResult(null);
    try {
      const { data, error } = await supabase.functions.invoke("atlas-nap-whole-street", {
        body: { prefixo_nap: prefixo },
      });
      if (error) throw error;
      if ((data as any)?.error) throw new Error((data as any).error);
      setResult(data as WholeStreetResult);
    } catch (e: any) {
      setErr(String(e?.message ?? e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="pt-3 border-t border-white/5">
      <div className="flex items-center justify-between mb-2">
        <div className="text-xs uppercase tracking-wider text-slate-400 flex items-center gap-1">
          <Sparkles className="h-3 w-3 text-fuchsia-300" /> Atlas Native · Busca por rua inteira
        </div>
        <Button
          size="sm"
          onClick={run}
          disabled={loading}
          className="h-7 bg-fuchsia-500/90 hover:bg-fuchsia-400 text-white text-xs"
        >
          {loading ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <Sparkles className="h-3 w-3 mr-1" />}
          Gerar fila
        </Button>
      </div>

      <Alert className="mb-3 border-amber-500/30 bg-amber-500/5 py-2">
        <AlertTriangle className="h-3 w-3 text-amber-300" />
        <AlertDescription className="text-[11px] text-amber-200">
          Modo rua inteira: a viabilidade final deve ser confirmada pela equipe antes do fechamento.
        </AlertDescription>
      </Alert>

      {err && <div className="text-xs text-red-400 mb-2">{err}</div>}

      {result && (
        <>
          <div className="rounded border border-white/10 bg-slate-900/60 p-2 mb-2 text-[11px] text-slate-300 space-y-1">
            <div><span className="text-slate-500">Rua consultada:</span> <span className="text-slate-100">{result.stats.rua}</span></div>
            <div><span className="text-slate-500">Bairro/Cidade:</span> {result.stats.bairro || "—"} · {result.stats.cidade || "—"}</div>
            <div>
              <span className="text-slate-500">CEPs consultados ({result.stats.ceps_consultados.length}):</span>{" "}
              <span className="text-slate-100">
                {result.stats.ceps_consultados.length
                  ? result.stats.ceps_consultados.slice(0, 6).join(", ") + (result.stats.ceps_consultados.length > 6 ? "…" : "")
                  : "—"}
              </span>
              {result.stats.cep_source && (
                <span className="ml-1 text-[10px] text-slate-500">({result.stats.cep_source})</span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 mb-3 text-[10px]">
            <Stat label="Leads retornados" value={result.stats.leads_returned} />
            <Stat label="Mesma rua" value={result.stats.leads_same_street} />
            <Stat label="End. incompleto" value={result.stats.address_incomplete} muted />
            <Stat label="Ativos removidos" value={result.stats.ativos_removidos} muted />
            <Stat label="Oportunidades" value={result.stats.oportunidades_finais} accent />
            <Stat label="Duração (ms)" value={result.stats.duration_ms} muted />
          </div>

          {result.oportunidades.length === 0 && (
            <div className="text-xs text-amber-300 italic">
              Nenhuma oportunidade final. {result.stats.motivo === "nenhum_cep_descoberto"
                ? "Não foi possível descobrir CEPs para esta rua."
                : "Todos os leads da rua já são clientes ativos ou vieram com endereço incompleto."}
            </div>
          )}

          <div className="space-y-1 max-h-72 overflow-y-auto">
            {result.oportunidades.slice(0, 50).map((o, i) => (
              <div key={`${o.cep}-${o.numero}-${o.nome}-${i}`} className="rounded border border-white/10 bg-slate-900/60 p-2 text-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1 text-slate-200 truncate">
                    <Home className="h-3 w-3 text-cyan-300 shrink-0" />
                    <span className="truncate">{o.endereco_completo || `${o.logradouro}, ${o.numero}`}</span>
                  </div>
                  <Badge className="bg-emerald-500/20 text-emerald-200 border-emerald-500/30 text-[10px] uppercase">
                    {o.status === "novo_lead" ? "novo" : o.status}
                  </Badge>
                </div>
                <div className="flex items-center justify-between mt-1 text-[10px] text-slate-400">
                  <span className="truncate">
                    {o.nome || <span className="italic text-slate-500">sem nome</span>}
                    {o.bairro && <span className="text-slate-500"> · {o.bairro}</span>}
                  </span>
                  {o.telefone && (
                    <span className="flex items-center gap-1 text-cyan-300">
                      <Phone className="h-3 w-3" /> {o.telefone}
                    </span>
                  )}
                </div>
                <div className="mt-1 text-[10px] text-slate-500">
                  Origem: Data Stone · CEP {o.cep}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, accent, muted }: { label: string; value: number; accent?: boolean; muted?: boolean }) {
  return (
    <div className="rounded border border-white/10 bg-slate-900/60 px-2 py-1">
      <div className="text-slate-500 uppercase tracking-wider">{label}</div>
      <div className={
        accent ? "text-fuchsia-300 font-semibold text-base"
        : muted ? "text-slate-400 text-base"
        : "text-slate-100 font-semibold text-base"
      }>{value}</div>
    </div>
  );
}
