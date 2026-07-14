import { useState } from "react";
import { Search, Loader2, ArrowRight, Phone, User, X } from "lucide-react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";

interface Hit {
  queue_key: string;
  queue_name: string;
  bucket: "fila" | "em_atendimento" | "encerradas";
  client_name: string | null;
  phone: string;
  last_message_at: string | null;
  color?: string;
}

interface Queue {
  key: string;
  name: string;
  conversations_table: string;
  color?: string | null;
}

const CLOSED_WHATSAPP = ["closed", "encerrada", "encerrado", "finalizado", "finalizada"];
const CLOSED_CONTRATOS = ["finalizado", "renovado", "perdido", "encerrado", "cancelado"];
const CLOSED_RETENCAO = ["retido", "perdido", "encerrado", "cancelado", "finalizado"];

const normalize = (s: string | null | undefined) =>
  (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const digits = (s: string | null | undefined) => (s || "").replace(/\D/g, "");

function phoneVariants(p: string): string[] {
  const d = digits(p);
  const set = new Set<string>();
  if (d) {
    set.add(d);
    if (d.startsWith("55") && d.length >= 12) set.add(d.slice(2));
    else if (d.length >= 10 && d.length <= 11) set.add("55" + d);
  }
  return Array.from(set);
}

function bucketFor(
  table: string,
  row: { status?: string | null; assigned_to?: string | null; responsavel_user_id?: string | null; status_negociacao?: string | null },
): Hit["bucket"] {
  const closed =
    table === "whatsapp_conversations"
      ? CLOSED_WHATSAPP
      : table === "contratos_renovacao"
      ? CLOSED_CONTRATOS
      : CLOSED_RETENCAO;
  const status =
    (row.status_negociacao ?? row.status ?? "")?.toString().toLowerCase() || "";
  if (closed.includes(status)) return "encerradas";
  const assigned = row.assigned_to ?? row.responsavel_user_id ?? null;
  return assigned ? "em_atendimento" : "fila";
}

const BUCKET_LABEL: Record<Hit["bucket"], string> = {
  fila: "Em fila",
  em_atendimento: "Em atendimento",
  encerradas: "Encerrada",
};

const BUCKET_COLOR: Record<Hit["bucket"], string> = {
  fila: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  em_atendimento: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
  encerradas: "bg-slate-500/15 text-slate-300 border-slate-500/30",
};

export function K2TalksGlobalSearch({ queues }: { queues: Queue[] }) {
  const [term, setTerm] = useState("");
  const [loading, setLoading] = useState(false);
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    const t = term.trim();
    if (t.length < 3) {
      setError("Digite ao menos 3 caracteres");
      return;
    }
    setError(null);
    setLoading(true);
    setHits(null);
    try {
      const phones = phoneVariants(t);
      const nameQuery = normalize(t);
      const isPhone = digits(t).length >= 3;

      const queueByKey = new Map(queues.map((q) => [q.key, q]));
      const queueByTable = {
        whatsapp_conversations: queues.filter((q) => q.conversations_table === "whatsapp_conversations"),
        k2cob_conversations: queues.filter((q) => q.conversations_table === "k2cob_conversations"),
        contratos_renovacao: queues.filter((q) => q.conversations_table === "contratos_renovacao"),
        retencao_final_alvo: queues.filter((q) => q.conversations_table === "retencao_final_alvo"),
      };

      const results: Hit[] = [];

      // whatsapp_conversations (por queue_key)
      if (queueByTable.whatsapp_conversations.length > 0) {
        const keys = queueByTable.whatsapp_conversations.map((q) => q.key);
        let q = (supabase as any)
          .from("whatsapp_conversations")
          .select("id, queue_key, phone, client_name, status, assigned_to, last_message_at")
          .in("queue_key", keys)
          .order("last_message_at", { ascending: false, nullsFirst: false })
          .limit(200);
        if (isPhone && phones.length > 0) q = q.in("phone", phones);
        else q = q.ilike("client_name", `%${t}%`);
        const { data } = await q;
        ((data as any[]) ?? []).forEach((r) => {
          const qu = queueByKey.get(r.queue_key);
          if (!qu) return;
          results.push({
            queue_key: r.queue_key,
            queue_name: qu.name,
            bucket: bucketFor("whatsapp_conversations", r),
            client_name: r.client_name,
            phone: r.phone,
            last_message_at: r.last_message_at,
            color: qu.color || undefined,
          });
        });
      }

      // k2cob_conversations
      for (const qu of queueByTable.k2cob_conversations) {
        let q = (supabase as any)
          .from("k2cob_conversations")
          .select("id, phone, client_name, status, assigned_to, updated_at, origem")
          .order("updated_at", { ascending: false, nullsFirst: false })
          .limit(200);
        // Retenção Final é filtrada por origem
        if (qu.key === "retencao_final") q = q.eq("origem", "retencao_final");
        if (isPhone && phones.length > 0) q = q.in("phone", phones);
        else q = q.ilike("client_name", `%${t}%`);
        const { data } = await q;
        ((data as any[]) ?? []).forEach((r) => {
          const status = (r.status || "").toLowerCase();
          const closed = ["closed", "encerrada", "encerrado", "finalizado", "finalizada", "pago"].includes(status);
          const bucket: Hit["bucket"] = closed
            ? "encerradas"
            : r.assigned_to
            ? "em_atendimento"
            : "fila";
          results.push({
            queue_key: qu.key,
            queue_name: qu.name,
            bucket,
            client_name: r.client_name,
            phone: r.phone,
            last_message_at: r.updated_at,
            color: qu.color || undefined,
          });
        });
      }

      // contratos_renovacao
      for (const qu of queueByTable.contratos_renovacao) {
        let q = (supabase as any)
          .from("contratos_renovacao")
          .select("id, cliente_telefone, cliente_nome, status_negociacao, responsavel_user_id, ultimo_contato_at")
          .order("ultimo_contato_at", { ascending: false, nullsFirst: false })
          .limit(200);
        if (isPhone && phones.length > 0) q = q.in("cliente_telefone", phones);
        else q = q.ilike("cliente_nome", `%${t}%`);
        const { data } = await q;
        ((data as any[]) ?? []).forEach((r) => {
          results.push({
            queue_key: qu.key,
            queue_name: qu.name,
            bucket: bucketFor("contratos_renovacao", r),
            client_name: r.cliente_nome,
            phone: r.cliente_telefone,
            last_message_at: r.ultimo_contato_at,
            color: qu.color || undefined,
          });
        });
      }

      // retencao_final_alvo
      for (const qu of queueByTable.retencao_final_alvo) {
        let q = (supabase as any)
          .from("retencao_final_alvo")
          .select("id, phone, client_name, status, assigned_to, last_message_at")
          .order("last_message_at", { ascending: false, nullsFirst: false })
          .limit(200);
        if (isPhone && phones.length > 0) q = q.in("phone", phones);
        else q = q.ilike("client_name", `%${t}%`);
        const { data } = await q;
        ((data as any[]) ?? []).forEach((r) => {
          results.push({
            queue_key: qu.key,
            queue_name: qu.name,
            bucket: bucketFor("retencao_final_alvo", r),
            client_name: r.client_name,
            phone: r.phone,
            last_message_at: r.last_message_at,
            color: qu.color || undefined,
          });
        });
      }

      setHits(results);
    } catch (e) {
      console.error("global search failed", e);
      setError("Falha na busca — tente novamente");
    } finally {
      setLoading(false);
    }
  };

  const clear = () => {
    setTerm("");
    setHits(null);
    setError(null);
  };

  // Agrupa por fila
  const grouped = (() => {
    if (!hits) return null;
    const map = new Map<string, Hit[]>();
    hits.forEach((h) => {
      const arr = map.get(h.queue_key) ?? [];
      arr.push(h);
      map.set(h.queue_key, arr);
    });
    return Array.from(map.entries())
      .map(([k, arr]) => ({ key: k, name: arr[0].queue_name, color: arr[0].color, items: arr }))
      .sort((a, b) => b.items.length - a.items.length);
  })();

  return (
    <div className="mb-4 rounded-lg border border-slate-700/60 bg-slate-900/60 p-3">
      <div className="flex items-center gap-2">
        <Search className="h-4 w-4 text-slate-400 shrink-0" />
        <input
          type="text"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") run();
            if (e.key === "Escape") clear();
          }}
          placeholder="Buscar cliente em todas as filas por nome ou telefone..."
          className="flex-1 h-9 rounded-md bg-slate-950/60 border border-slate-700/60 text-sm px-3 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/40"
        />
        <button
          type="button"
          onClick={run}
          disabled={loading || term.trim().length < 3}
          className="h-9 px-3 rounded-md bg-cyan-600 text-white text-sm font-medium hover:bg-cyan-500 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
          Buscar
        </button>
        {(hits || term) && (
          <button
            type="button"
            onClick={clear}
            className="h-9 px-2 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800/60"
            title="Limpar"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      {error && <p className="text-xs text-rose-300 mt-2">{error}</p>}
      {grouped && (
        <div className="mt-3 space-y-3">
          {grouped.length === 0 ? (
            <p className="text-xs text-slate-400 py-3 text-center">
              Nenhum cliente encontrado em nenhuma fila para "{term}".
            </p>
          ) : (
            <>
              <p className="text-[11px] text-slate-400">
                <span className="text-slate-200 font-semibold">{hits!.length}</span> ocorrência(s) em{" "}
                <span className="text-slate-200 font-semibold">{grouped.length}</span> fila(s)
              </p>
              {grouped.map((g) => {
                const color = g.color || "#06b6d4";
                return (
                  <div
                    key={g.key}
                    className="rounded-md border border-slate-700/60 bg-slate-950/40"
                    style={{ borderLeft: `3px solid ${color}` }}
                  >
                    <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800/60">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-white">{g.name}</span>
                        <Badge
                          className="text-[10px] border-0"
                          style={{ backgroundColor: `${color}26`, color }}
                        >
                          {g.items.length} conversa(s)
                        </Badge>
                      </div>
                      <Link
                        to={`/k2talks/${g.key}`}
                        className="text-[11px] text-cyan-300 hover:text-cyan-200 flex items-center gap-1"
                      >
                        Abrir fila <ArrowRight className="h-3 w-3" />
                      </Link>
                    </div>
                    <ul className="divide-y divide-slate-800/60">
                      {g.items.slice(0, 8).map((h, i) => (
                        <li key={`${h.queue_key}-${h.phone}-${i}`} className="px-3 py-2 flex items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-slate-100 truncate flex items-center gap-1.5">
                              <User className="h-3 w-3 text-slate-400 shrink-0" />
                              {h.client_name || `Cliente ${h.phone}`}
                            </div>
                            <div className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5">
                              <Phone className="h-3 w-3" /> {h.phone}
                            </div>
                          </div>
                          <Badge
                            variant="outline"
                            className={`text-[10px] shrink-0 ${BUCKET_COLOR[h.bucket]}`}
                          >
                            {BUCKET_LABEL[h.bucket]}
                          </Badge>
                        </li>
                      ))}
                      {g.items.length > 8 && (
                        <li className="px-3 py-1.5 text-[10px] text-slate-500 text-center">
                          + {g.items.length - 8} mais — abra a fila para ver todos
                        </li>
                      )}
                    </ul>
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default K2TalksGlobalSearch;
