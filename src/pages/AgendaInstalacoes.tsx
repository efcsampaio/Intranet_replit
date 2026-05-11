import { useMemo, useState } from "react";
import ConversaModal from "@/components/agenda/ConversaModal";
import {
  CalendarRange,
  CheckCircle2,
  AlertCircle,
  Search,
  MessageCircle,
  Send,
  Clock,
  UserCog,
  RefreshCw,
  Truck,
  Loader2,
} from "lucide-react";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import {
  glassCardClass,
  cardLabelClass,
  cardDescClass,
  sectionTitleClass,
  filterInputClass,
} from "@/lib/theme";
import { useAgendaInstalacoes, type ConfirmStatus } from "@/hooks/useAgendaInstalacoes";

const PRESETS = [
  { id: "1", label: "Hoje", days: 1 },
  { id: "7", label: "7 dias", days: 7 },
  { id: "15", label: "15 dias", days: 15 },
  { id: "30", label: "30 dias", days: 30 },
];

const STATUS_BADGE: Record<ConfirmStatus, { label: string; cls: string }> = {
  nao_contatado: { label: "Não contatado", cls: "bg-slate-500/15 text-slate-300 border-slate-400/20" },
  aguardando: { label: "Aguardando resposta", cls: "bg-k2-orange/15 text-k2-orange border-k2-orange/30" },
  confirmado: { label: "Confirmado", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-400/30" },
  reagendar: { label: "Reagendar", cls: "bg-rose-500/15 text-rose-300 border-rose-400/30" },
};

function formatDateTime(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function waLink(phone: string) {
  const digits = (phone ?? "").replace(/\D+/g, "");
  const withCountry = digits.startsWith("55") ? digits : "55" + digits;
  return `https://wa.me/${withCountry}`;
}

export default function AgendaInstalacoes() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [preset, setPreset] = useState("7");
  const [search, setSearch] = useState("");
  const [convOpen, setConvOpen] = useState(false);
  const [convPhone, setConvPhone] = useState<string | null>(null);
  const [convName, setConvName] = useState<string | undefined>(undefined);

  const days = PRESETS.find((p) => p.id === preset)?.days ?? 7;
  const { data, isLoading, syncFromIxc, sendNotification, updateStatus, isSending } =
    useAgendaInstalacoes(days);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.filter(
      (i) =>
        !q ||
        i.client_name.toLowerCase().includes(q) ||
        i.phone.toLowerCase().includes(q) ||
        (i.city ?? "").toLowerCase().includes(q),
    );
  }, [data, search]);

  const total = filtered.length;
  const confirmadas = filtered.filter((i) => i.status_contato === "confirmado").length;
  const pendentes = filtered.filter(
    (i) => i.status_contato === "aguardando" || i.status_contato === "nao_contatado",
  ).length;
  const risco = filtered.filter(
    (i) => i.status_contato === "reagendar" || i.status_contato === "aguardando",
  ).length;
  const presetLabel = PRESETS.find((p) => p.id === preset)?.label ?? "";

  return (
    <div className="crm-scope min-h-screen bg-[#02060f] text-slate-100">
      <DashboardHeader onMenuToggle={() => setMobileOpen(true)} />
      <DashboardSidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />

      <main className="md:pl-16 pt-14 relative">
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -top-40 -left-40 h-96 w-96 rounded-full bg-cyan-500/10 blur-3xl" />
          <div className="absolute top-1/3 -right-40 h-96 w-96 rounded-full bg-emerald-500/10 blur-3xl" />
        </div>

        <div className="relative max-w-7xl mx-auto px-4 md:px-8 py-6 space-y-5">
          {/* BLOCO 1 — Cabeçalho/Filtros */}
          <div className={glassCardClass + " animate-fade-in"}>
            <div className="flex items-start justify-between flex-wrap gap-4 mb-3">
              <div>
                <div className="flex items-center gap-2 mb-1.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-k2-cyan/15">
                    <CalendarRange className="h-4 w-4 text-k2-cyan" />
                  </div>
                  <h1 className={sectionTitleClass}>Agenda Inteligente de Instalações</h1>
                </div>
                <p className={cardDescClass}>
                  Acompanhe as instalações agendadas, confirme com o cliente pelo WhatsApp e reduza cancelamentos e reagendamentos.
                </p>
              </div>
              <button
                onClick={syncFromIxc}
                disabled={isSending}
                className="inline-flex items-center gap-2 rounded-lg border border-k2-cyan/30 bg-k2-cyan/10 px-3 py-1.5 text-xs font-medium text-k2-cyan hover:bg-k2-cyan/20 transition-colors disabled:opacity-50"
              >
                {isSending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Sincronizar IXC
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex rounded-xl border border-white/10 bg-white/[0.03] p-1">
                {PRESETS.map((p) => {
                  const active = preset === p.id;
                  return (
                    <button
                      key={p.id}
                      onClick={() => setPreset(p.id)}
                      className={`px-3 py-1.5 text-xs rounded-lg transition-colors ${
                        active ? "bg-cyan-500/20 text-cyan-300" : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>

              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar por cliente, telefone ou cidade"
                  className={filterInputClass + " pl-8 w-full"}
                />
              </div>
            </div>
          </div>

          {/* BLOCO 2 — KPIs */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className={glassCardClass + " animate-fade-in"}>
              <div className="flex items-center justify-between mb-3">
                <span className={cardLabelClass}>Instalações agendadas</span>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-k2-cyan/15">
                  <CalendarRange className="h-4 w-4 text-k2-cyan" />
                </div>
              </div>
              {isLoading ? (
                <div className="skeleton-shimmer h-8 w-16 rounded-md" />
              ) : (
                <div className="text-3xl font-semibold text-k2-cyan leading-tight">{total}</div>
              )}
              <p className={cardDescClass}>próximos {presetLabel.toLowerCase()}</p>
            </div>

            <div className={glassCardClass + " animate-fade-in"}>
              <div className="flex items-center justify-between mb-3">
                <span className={cardLabelClass}>Instalações confirmadas</span>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/10">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                </div>
              </div>
              {isLoading ? (
                <div className="skeleton-shimmer h-8 w-16 rounded-md" />
              ) : (
                <div className="text-3xl font-semibold text-emerald-400 leading-tight">{confirmadas}</div>
              )}
              <p className={cardDescClass}>clientes que confirmaram via WhatsApp</p>
            </div>

            <div className={glassCardClass + " animate-fade-in"}>
              <div className="flex items-center justify-between mb-3">
                <span className={cardLabelClass}>Risco de furo</span>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-k2-orange/15">
                  <AlertCircle className="h-4 w-4 text-k2-orange" />
                </div>
              </div>
              {isLoading ? (
                <div className="skeleton-shimmer h-8 w-16 rounded-md" />
              ) : (
                <div className="text-3xl font-semibold text-k2-orange leading-tight">{risco}</div>
              )}
              <p className={cardDescClass}>clientes sem resposta ou que pediram reagendamento</p>
            </div>
          </div>

          {/* BLOCO 3 — Lista */}
          <div className={glassCardClass + " animate-fade-in"}>
            <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-k2-cyan/15">
                  <CalendarRange className="h-4 w-4 text-k2-cyan" />
                </div>
                <h2 className={sectionTitleClass}>Instalações agendadas</h2>
              </div>
              <span className="text-xs text-slate-400">
                {total} instalações · <span className="text-emerald-400">{confirmadas} confirmadas</span> · <span className="text-k2-orange">{pendentes} pendentes</span>
              </span>
            </div>

            <div className="overflow-hidden rounded-xl border border-white/10 bg-slate-900/60">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wider text-slate-400 border-b border-white/10">
                      <th className="px-4 py-3 font-medium">Data / Período</th>
                      <th className="px-4 py-3 font-medium">Cliente</th>
                      <th className="px-4 py-3 font-medium">Telefone</th>
                      <th className="px-4 py-3 font-medium">Cidade</th>
                      <th className="px-4 py-3 font-medium">Técnico</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {isLoading && (
                      Array.from({ length: 4 }).map((_, idx) => (
                        <tr key={idx} className="border-b border-white/5 last:border-b-0">
                          <td colSpan={7} className="px-4 py-3">
                            <div className="skeleton-shimmer h-6 w-full rounded-md" />
                          </td>
                        </tr>
                      ))
                    )}
                    {!isLoading && filtered.length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-4 py-10 text-center text-slate-500 text-sm">
                          Nenhuma instalação encontrada. Clique em "Sincronizar IXC" para buscar a agenda.
                        </td>
                      </tr>
                    )}
                    {!isLoading && filtered.map((i) => {
                      const badge = STATUS_BADGE[i.status_contato];
                      return (
                        <tr key={i.id} className="border-b border-white/5 last:border-b-0 hover:bg-white/5 transition-colors">
                          <td className="px-4 py-3 text-slate-100 whitespace-nowrap">
                            {(() => {
                              const s = i.scheduled_at;
                              const data = s && s.length >= 10
                                ? s.slice(0, 10).split("-").reverse().join("/")
                                : "";
                              const periodo = (i as any).periodo as string | null;
                              return (
                                <div className="flex flex-col">
                                  <span>{data}</span>
                                  <span className="text-xs text-slate-400">{periodo || "A confirmar"}</span>
                                </div>
                              );
                            })()}
                          </td>
                          <td className="px-4 py-3 text-slate-100">{i.client_name}</td>
                          <td className="px-4 py-3 text-slate-300 whitespace-nowrap">{i.phone}</td>
                          <td className="px-4 py-3 text-slate-300">{i.city ?? "—"}</td>
                          <td className="px-4 py-3 text-slate-300">
                            {i.tecnico_name ? (
                              <span className="inline-flex items-center gap-1.5">
                                <UserCog className="h-3.5 w-3.5 text-slate-400" />
                                {i.tecnico_name}
                              </span>
                            ) : (
                              <span className="text-slate-500 italic text-xs">não associado</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium ${badge.cls}`}>
                              {badge.label}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setConvPhone(i.phone);
                                  setConvName(i.client_name);
                                  setConvOpen(true);
                                }}
                                title="Ver conversa"
                                className="p-1.5 rounded-md border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                              </button>
                              <button
                                title="Disparar lembrete (24h)"
                                disabled={isSending}
                                onClick={() => sendNotification(i.id, "confirmacao_24h")}
                                className="p-1.5 rounded-md border border-k2-cyan/30 bg-k2-cyan/10 text-k2-cyan hover:bg-k2-cyan/20 transition-colors disabled:opacity-50"
                              >
                                {isSending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                              </button>
                              <button
                                title="Técnico a caminho"
                                disabled={isSending}
                                onClick={() => sendNotification(i.id, "tecnico_a_caminho")}
                                className="p-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 transition-colors disabled:opacity-50"
                              >
                                {isSending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Truck className="h-3.5 w-3.5" />}
                              </button>
                              <button
                                title="Marcar como reagendar"
                                disabled={isSending}
                                onClick={() => updateStatus(i.id, "reagendar")}
                                className="p-1.5 rounded-md border border-k2-orange/30 bg-k2-orange/10 text-k2-orange hover:bg-k2-orange/20 transition-colors disabled:opacity-50"
                              >
                                {isSending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Clock className="h-3.5 w-3.5" />}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </main>
      <ConversaModal
        open={convOpen}
        onOpenChange={setConvOpen}
        phone={convPhone}
        clientName={convName}
      />
    </div>
  );
}
