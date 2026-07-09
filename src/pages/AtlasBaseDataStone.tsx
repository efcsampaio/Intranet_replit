import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import { pageBgClass, cardClass, sectionTitleClass, emptyStateClass } from "@/lib/theme";
import { Database, RefreshCw, Search } from "lucide-react";
import { cn } from "@/lib/utils";

type Enriched = {
  cpf: string;
  name: string | null;
  street: string | null;
  number: string | null;
  postal_code: string | null;
  whatsapp_ddd: string | null;
  whatsapp_number: string | null;
  enriched_at: string | null;
};

type Row = Enriched & {
  phone: string | null;
  interactions: number;
  lastInteractionAt: string | null;
  disparos: number;
  respostas: number;
};

const PAGE_SIZE = 25;

function fmtDate(iso: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function phoneKey(ddd?: string | null, num?: string | null) {
  const digits = `${ddd ?? ""}${num ?? ""}`.replace(/\D/g, "");
  return digits.length >= 10 ? digits : null;
}

export default function AtlasBaseDataStone({ embedded = false }: { embedded?: boolean } = {}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const load = async () => {
    setLoading(true);

    const { data: enriched } = await supabase
      .from("datastone_person_enriched")
      .select("cpf,name,street,number,postal_code,whatsapp_ddd,whatsapp_number,enriched_at")
      .order("enriched_at", { ascending: false })
      .limit(2000);

    const base = (enriched ?? []) as Enriched[];
    const cpfs = base.map((e) => e.cpf).filter(Boolean);
    const phones = Array.from(
      new Set(base.map((e) => phoneKey(e.whatsapp_ddd, e.whatsapp_number)).filter(Boolean) as string[]),
    );

    // Disparos + respostas via atlas_opportunities (agregado por CPF)
    const dispatchByCpf = new Map<string, { disparos: number; respostas: number; last: string | null }>();
    if (cpfs.length) {
      const { data: opps } = await supabase
        .from("atlas_opportunities")
        .select("cpf,first_contact_at,last_contact_at,reposition_count,status")
        .in("cpf", cpfs);
      for (const o of (opps ?? []) as any[]) {
        const cur = dispatchByCpf.get(o.cpf) ?? { disparos: 0, respostas: 0, last: null };
        if (o.first_contact_at) cur.disparos += 1 + (Number(o.reposition_count) || 0);
        if (o.last_contact_at && (!cur.last || o.last_contact_at > cur.last)) cur.last = o.last_contact_at;
        dispatchByCpf.set(o.cpf, cur);
      }
    }

    // Interações (mensagens totais) via whatsapp_conversations + messages, agrupado por phone
    const interactionsByPhone = new Map<string, { total: number; user: number; last: string | null }>();
    if (phones.length) {
      const { data: convs } = await supabase
        .from("whatsapp_conversations")
        .select("id,phone")
        .in("phone", phones);
      const phoneByConv = new Map<string, string>();
      for (const c of (convs ?? []) as any[]) {
        const p = String(c.phone).replace(/\D/g, "");
        phoneByConv.set(c.id, p);
      }
      const convIds = Array.from(phoneByConv.keys());
      if (convIds.length) {
        const { data: msgs } = await supabase
          .from("whatsapp_messages")
          .select("conversation_id,role,created_at")
          .in("conversation_id", convIds)
          .order("created_at", { ascending: false })
          .limit(50_000);
        for (const m of (msgs ?? []) as any[]) {
          const p = phoneByConv.get(m.conversation_id);
          if (!p) continue;
          const cur = interactionsByPhone.get(p) ?? { total: 0, user: 0, last: null };
          cur.total += 1;
          if (m.role === "user") cur.user += 1;
          if (!cur.last || m.created_at > cur.last) cur.last = m.created_at;
          interactionsByPhone.set(p, cur);
        }
      }
    }

    const built: Row[] = base.map((e) => {
      const phone = phoneKey(e.whatsapp_ddd, e.whatsapp_number);
      const ix = phone ? interactionsByPhone.get(phone) : undefined;
      const dp = dispatchByCpf.get(e.cpf);
      const last = [ix?.last, dp?.last].filter(Boolean).sort().pop() ?? null;
      return {
        ...e,
        phone,
        interactions: ix?.total ?? 0,
        respostas: (ix?.user ?? 0) + (dp?.respostas ?? 0),
        disparos: dp?.disparos ?? 0,
        lastInteractionAt: last,
      };
    });

    setRows(built);
    setLoading(false);
    setLastRefresh(new Date());
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.cpf.includes(q) ||
        (r.name ?? "").toLowerCase().includes(q) ||
        (r.phone ?? "").includes(q) ||
        (r.postal_code ?? "").includes(q),
    );
  }, [rows, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageSafe = Math.min(page, totalPages);
  const pageRows = filtered.slice((pageSafe - 1) * PAGE_SIZE, pageSafe * PAGE_SIZE);

  const totals = useMemo(() => {
    const totalRegs = filtered.length;
    const contatados = filtered.filter((r) => r.disparos > 0 || r.interactions > 0).length;
    const responderam = filtered.filter((r) => r.respostas > 0).length;
    const totalInteracoes = filtered.reduce((a, r) => a + r.interactions, 0);
    return { totalRegs, contatados, responderam, totalInteracoes };
  }, [filtered]);

  return (
    <div className={pageBgClass}>
      {!embedded && <DashboardHeader />}
      <div className="flex">
        {!embedded && <DashboardSidebar />}
        <main className="flex-1 p-4 md:p-6 space-y-6 max-w-[1600px] mx-auto w-full">
          <div className="flex items-start justify-between flex-wrap gap-3">
            <div className="min-w-0">
              <h1 className="text-xl md:text-2xl font-semibold text-slate-100 flex items-center gap-2">
                <Database className="h-5 w-5 text-cyan-300" /> Base Data Stone
              </h1>
              <p className="text-xs text-slate-400 mt-0.5">
                Todos os leads enriquecidos via Data Stone e o histórico de interações K2 Network.
              </p>
            </div>
            <button
              onClick={load}
              className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/10"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
              {lastRefresh ? `Atualizado ${lastRefresh.toLocaleTimeString("pt-BR")}` : "Atualizar"}
            </button>
          </div>

          {/* KPIs */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: "Registros enriquecidos", value: totals.totalRegs },
              { label: "Já contatados", value: totals.contatados },
              { label: "Com resposta", value: totals.responderam },
              { label: "Interações totais", value: totals.totalInteracoes },
            ].map((k) => (
              <div key={k.label} className={cn(cardClass, "py-3 px-4")}>
                <div className="text-[10px] uppercase tracking-wide text-slate-400">{k.label}</div>
                <div className="text-2xl font-semibold text-slate-100 mt-1">{loading ? "…" : k.value}</div>
              </div>
            ))}
          </div>

          {/* Tabela */}
          <section className={cardClass}>
            <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
              <h2 className={sectionTitleClass}>Leads enriquecidos</h2>
              <label className="relative text-xs text-slate-400">
                <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500" />
                <input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Buscar CPF, nome, telefone…"
                  className="w-64 rounded-lg bg-slate-900/60 border border-white/10 pl-7 pr-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-cyan-500/50"
                />
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-400 border-b border-white/10">
                    <th className="py-2 px-2 font-medium">Nome</th>
                    <th className="py-2 px-2 font-medium">CPF</th>
                    <th className="py-2 px-2 font-medium">Endereço</th>
                    <th className="py-2 px-2 font-medium">WhatsApp</th>
                    <th className="py-2 px-2 font-medium">Enriquecido em</th>
                    <th className="py-2 px-2 font-medium text-right">Disparos</th>
                    <th className="py-2 px-2 font-medium text-right">Respostas</th>
                    <th className="py-2 px-2 font-medium text-right">Interações</th>
                    <th className="py-2 px-2 font-medium">Última interação</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.length === 0 && (
                    <tr>
                      <td colSpan={9}>
                        <div className={cn(emptyStateClass, "my-4")}>
                          {loading ? "Carregando..." : "Nenhum registro encontrado."}
                        </div>
                      </td>
                    </tr>
                  )}
                  {pageRows.map((r) => (
                    <tr key={r.cpf} className="border-b border-white/5 hover:bg-white/[0.04]">
                      <td className="py-2 px-2 text-slate-200">{r.name ?? "—"}</td>
                      <td className="py-2 px-2 font-mono text-slate-300">{r.cpf}</td>
                      <td className="py-2 px-2 text-slate-400">
                        {[r.street, r.number].filter(Boolean).join(", ") || "—"}
                        {r.postal_code ? ` • ${r.postal_code}` : ""}
                      </td>
                      <td className="py-2 px-2 font-mono text-slate-300">{r.phone ?? "—"}</td>
                      <td className="py-2 px-2 text-slate-400">{fmtDate(r.enriched_at)}</td>
                      <td className="py-2 px-2 text-right text-slate-200">{r.disparos}</td>
                      <td className="py-2 px-2 text-right text-emerald-300">{r.respostas || "—"}</td>
                      <td className="py-2 px-2 text-right text-slate-200">{r.interactions}</td>
                      <td className="py-2 px-2 text-slate-400">{fmtDate(r.lastInteractionAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {filtered.length > 0 && (
              <div className="flex items-center justify-between mt-3 text-xs text-slate-400">
                <div>
                  Mostrando {(pageSafe - 1) * PAGE_SIZE + 1}–
                  {Math.min(pageSafe * PAGE_SIZE, filtered.length)} de {filtered.length}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={pageSafe <= 1}
                    className="rounded-lg border border-white/10 bg-slate-900/60 px-2 py-1 text-slate-200 disabled:opacity-30 hover:bg-white/[0.06]"
                  >
                    Anterior
                  </button>
                  <span className="text-slate-300">
                    Página {pageSafe} / {totalPages}
                  </span>
                  <button
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={pageSafe >= totalPages}
                    className="rounded-lg border border-white/10 bg-slate-900/60 px-2 py-1 text-slate-200 disabled:opacity-30 hover:bg-white/[0.06]"
                  >
                    Próxima
                  </button>
                </div>
              </div>
            )}
          </section>
        </main>
      </div>
    </div>
  );
}
