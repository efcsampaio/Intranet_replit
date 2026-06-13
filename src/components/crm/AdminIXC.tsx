import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { Loader2, CheckCircle2, XCircle, Search, RefreshCw, Database, History, AlertTriangle } from "lucide-react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/crm/EmptyState";

interface LogRow {
  id: string;
  action: string;
  ok: boolean;
  details: any;
  created_at: string;
}

const inputClass =
  "bg-slate-900/80 border-white/10 focus:border-k2-cyan/50 focus:ring-2 focus:ring-k2-cyan/20 transition-all duration-200";

const primaryBtnClass =
  "bg-gradient-to-r from-k2-cyan to-cyan-600 hover:from-cyan-400 hover:to-cyan-500 text-slate-900 font-medium shadow-[0_0_20px_rgba(0,217,163,0.25)] hover:shadow-[0_0_28px_rgba(0,217,163,0.4)] transition-all duration-200 active:scale-95 disabled:opacity-50";

const outlineBtnClass =
  "border-white/10 hover:bg-white/5 hover:border-k2-cyan/30 transition-all duration-200 active:scale-95";

export function AdminIXC() {
  const [pinging, setPinging] = useState(false);
  const [pingResult, setPingResult] = useState<any>(null);

  const [whatsapp, setWhatsapp] = useState("");
  const [cpf, setCpf] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResult, setSearchResult] = useState<any>(null);

  const [logs, setLogs] = useState<LogRow[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  const loadLogs = async () => {
    setLoadingLogs(true);
    const { data, error } = await supabase
      .from("ixc_query_log")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) {
      toast.error("Erro ao carregar logs: " + error.message);
    } else {
      setLogs(data ?? []);
    }
    setLoadingLogs(false);
  };

  useEffect(() => {
    loadLogs();
  }, []);

  const handlePing = async () => {
    setPinging(true);
    setPingResult(null);
    const { data, error } = await supabase.functions.invoke("ixc-query", {
      body: { action: "ping" },
    });
    if (error) {
      setPingResult({ ok: false, error: error.message });
      toast.error("Conexão falhou: " + error.message);
    } else {
      setPingResult(data);
      if (data?.ok) toast.success("Conexão IXC OK!");
      else toast.error("Conexão falhou: " + (data?.error ?? "erro desconhecido"));
    }
    setPinging(false);
    loadLogs();
  };

  const handleSearch = async () => {
    if (!whatsapp && !cpf) {
      toast.error("Informe WhatsApp ou CPF");
      return;
    }
    setSearching(true);
    setSearchResult(null);
    const body: any = { action: "find_client" };
    if (cpf) body.cpf = cpf;
    else body.whatsapp = whatsapp;

    const { data, error } = await supabase.functions.invoke("ixc-query", { body });
    if (error) {
      toast.error("Erro: " + error.message);
      setSearchResult({ ok: false, error: error.message });
    } else {
      setSearchResult(data);
      if (data?.found) {
        toast.success(`Cliente encontrado: ${data.client?.razao}`);
      } else if (data?.ok) {
        toast.warning("Cliente não encontrado no IXC");
      } else {
        toast.error(data?.error ?? "Erro desconhecido");
      }
    }
    setSearching(false);
    loadLogs();
  };

  const handleLoadContracts = async () => {
    if (!searchResult?.client?.id) return;
    setSearching(true);
    const { data, error } = await supabase.functions.invoke("ixc-query", {
      body: { action: "get_contracts", client_id: String(searchResult.client.id) },
    });
    if (error) toast.error(error.message);
    else setSearchResult({ ...searchResult, contracts: data?.contracts ?? [] });
    setSearching(false);
    loadLogs();
  };

  const handleLoadTickets = async () => {
    if (!searchResult?.client?.id) return;
    setSearching(true);
    const { data, error } = await supabase.functions.invoke("ixc-query", {
      body: { action: "get_tickets", client_id: String(searchResult.client.id), limit: 10 },
    });
    if (error) toast.error(error.message);
    else setSearchResult({ ...searchResult, tickets: data?.tickets ?? [] });
    setSearching(false);
    loadLogs();
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <Card className="rounded-2xl bg-slate-900/60 border-white/10 backdrop-blur transition-all duration-300 hover:border-k2-cyan/20">
        <CardHeader>
          <CardTitle className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-k2-cyan/10 border border-k2-cyan/30 shadow-[0_0_16px_rgba(0,217,163,0.15)]">
              <Database className="w-5 h-5 text-k2-cyan" />
            </div>
            <div>
              <div className="text-slate-100">Integração IXC (sistemak2.com.br)</div>
              <p className="text-xs text-slate-400 font-normal mt-0.5">Consulta clientes, contratos e chamados</p>
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="test" className="w-full">
            <TabsList className="bg-slate-900/60 border border-white/10 p-1 gap-1 rounded-xl">
              <TabsTrigger
                value="test"
                className="rounded-lg data-[state=active]:bg-k2-cyan/10 data-[state=active]:text-k2-cyan data-[state=active]:shadow-[0_0_12px_rgba(0,217,163,0.15)] transition-all duration-200"
              >
                Testar conexão
              </TabsTrigger>
              <TabsTrigger
                value="search"
                className="rounded-lg data-[state=active]:bg-k2-cyan/10 data-[state=active]:text-k2-cyan data-[state=active]:shadow-[0_0_12px_rgba(0,217,163,0.15)] transition-all duration-200"
              >
                Buscar cliente
              </TabsTrigger>
              <TabsTrigger
                value="logs"
                className="rounded-lg data-[state=active]:bg-k2-cyan/10 data-[state=active]:text-k2-cyan data-[state=active]:shadow-[0_0_12px_rgba(0,217,163,0.15)] transition-all duration-200"
              >
                Histórico
              </TabsTrigger>
            </TabsList>

            {/* PING */}
            <TabsContent value="test" className="space-y-4 mt-4 animate-fade-in">
              <p className="text-sm text-slate-400">
                Testa autenticação e disponibilidade da API do IXC.
              </p>
              <Button onClick={handlePing} disabled={pinging} className={primaryBtnClass}>
                {pinging ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4 mr-2" />
                )}
                Testar conexão
              </Button>
              {pingResult && (
                <div
                  className={cn(
                    "p-4 rounded-xl border animate-fade-in",
                    pingResult.ok
                      ? "bg-k2-cyan/5 border-k2-cyan/30 shadow-[0_0_24px_rgba(0,217,163,0.08)]"
                      : "bg-destructive/5 border-destructive/30",
                  )}
                >
                  <div className="flex items-center gap-2 font-medium text-slate-100">
                    {pingResult.ok ? (
                      <CheckCircle2 className="w-5 h-5 text-k2-cyan" />
                    ) : (
                      <XCircle className="w-5 h-5 text-destructive" />
                    )}
                    {pingResult.ok ? "Conectado!" : "Falhou"}
                  </div>
                  <pre className="mt-2 text-xs overflow-auto max-h-60 text-slate-400 font-mono">
                    {JSON.stringify(pingResult, null, 2)}
                  </pre>
                </div>
              )}
            </TabsContent>

            {/* SEARCH */}
            <TabsContent value="search" className="space-y-4 mt-4 animate-fade-in">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-slate-300">WhatsApp</Label>
                  <Input
                    placeholder="11999998888 ou +5511999998888"
                    value={whatsapp}
                    onChange={(e) => {
                      setWhatsapp(e.target.value);
                      if (e.target.value) setCpf("");
                    }}
                    className={inputClass}
                  />
                </div>
                <div>
                  <Label className="text-slate-300">CPF</Label>
                  <Input
                    placeholder="00011122233"
                    value={cpf}
                    onChange={(e) => {
                      setCpf(e.target.value);
                      if (e.target.value) setWhatsapp("");
                    }}
                    className={inputClass}
                  />
                </div>
              </div>
              <Button onClick={handleSearch} disabled={searching} className={primaryBtnClass}>
                {searching ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <Search className="w-4 h-4 mr-2" />
                )}
                Buscar cliente
              </Button>

              {searchResult?.found && searchResult.client && (
                <div className="p-5 rounded-2xl border border-k2-cyan/20 bg-slate-900/60 backdrop-blur space-y-4 animate-fade-in">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-semibold text-slate-100">{searchResult.client.razao}</h3>
                      <p className="text-sm text-slate-400">
                        ID #{searchResult.client.id} · CPF {searchResult.client.cnpj_cpf}
                      </p>
                    </div>
                    <Badge
                      className={cn(
                        "font-medium border text-[10px]",
                        searchResult.client.ativo === "S"
                          ? "bg-k2-cyan/10 border-k2-cyan/30 text-k2-cyan"
                          : "bg-slate-800/60 border-white/10 text-slate-400",
                      )}
                    >
                      <div
                        className={cn(
                          "h-1.5 w-1.5 rounded-full mr-1.5",
                          searchResult.client.ativo === "S" ? "bg-k2-cyan animate-pulse" : "bg-slate-500",
                        )}
                      />
                      {searchResult.client.ativo === "S" ? "Ativo" : "Inativo"}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div className="rounded-lg bg-slate-900/40 border border-white/5 p-2.5">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500">Telefone</span>
                      <div className="text-slate-200">{searchResult.client.telefone_celular}</div>
                    </div>
                    <div className="rounded-lg bg-slate-900/40 border border-white/5 p-2.5">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500">Email</span>
                      <div className="text-slate-200 truncate">{searchResult.client.email}</div>
                    </div>
                    <div className="rounded-lg bg-slate-900/40 border border-white/5 p-2.5">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500">Cidade</span>
                      <div className="text-slate-200">{searchResult.client.cidade}</div>
                    </div>
                    <div className="rounded-lg bg-slate-900/40 border border-white/5 p-2.5">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500">Bairro</span>
                      <div className="text-slate-200">{searchResult.client.bairro}</div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={handleLoadContracts} disabled={searching} className={outlineBtnClass}>
                      Ver contratos
                    </Button>
                    <Button size="sm" variant="outline" onClick={handleLoadTickets} disabled={searching} className={outlineBtnClass}>
                      Ver chamados
                    </Button>
                  </div>

                  {searchResult.contracts && (
                    <div className="border-t border-white/10 pt-3 animate-fade-in">
                      <h4 className="font-medium mb-2 text-slate-200">Contratos ({searchResult.contracts.length})</h4>
                      <div className="space-y-2">
                        {searchResult.contracts.map((c: any) => (
                          <div key={c.id} className="text-xs p-3 bg-slate-900/40 border border-white/5 rounded-lg hover:border-k2-cyan/20 transition-all">
                            <div className="flex justify-between items-start">
                              <span className="text-slate-200">#{c.id} · {c.endereco}</span>
                              <Badge className="bg-k2-blue-accent/10 border border-k2-blue-accent/30 text-k2-blue-accent text-[10px]">
                                {c.status}/{c.status_internet}
                              </Badge>
                            </div>
                            <div className="text-slate-500 mt-1">
                              Ativação: {c.data_ativacao ?? "—"}
                              {c.data_cancelamento && ` · Cancelado: ${c.data_cancelamento}`}
                              {c.motivo_cancelamento && ` · Motivo: ${c.motivo_cancelamento}`}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {searchResult.tickets && (
                    <div className="border-t border-white/10 pt-3 animate-fade-in">
                      <h4 className="font-medium mb-2 text-slate-200">Chamados ({searchResult.tickets.length})</h4>
                      <div className="space-y-2">
                        {searchResult.tickets.map((t: any) => (
                          <div key={t.id} className="text-xs p-3 bg-slate-900/40 border border-white/5 rounded-lg hover:border-k2-cyan/20 transition-all">
                            <div className="flex justify-between items-start">
                              <span className="font-medium text-slate-200">#{t.id} {t.titulo ?? ""}</span>
                              <Badge className="bg-amber-500/10 border border-amber-500/30 text-amber-400 text-[10px]">{t.status}</Badge>
                            </div>
                            <div className="text-slate-500 mt-1">
                              Aberto: {t.data_abertura ?? "—"}
                              {t.data_finalizacao && ` · Finalizado: ${t.data_finalizacao}`}
                            </div>
                            {t.mensagem && <div className="mt-1 line-clamp-2 text-slate-400">{t.mensagem}</div>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {searchResult && !searchResult.found && searchResult.ok && (
                <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/5 flex items-center gap-2 animate-fade-in">
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                  <span className="text-slate-200 text-sm">Nenhum cliente encontrado.</span>
                </div>
              )}

              {searchResult && !searchResult.ok && (
                <div className="p-4 rounded-xl border border-destructive/30 bg-destructive/5 animate-fade-in">
                  <pre className="text-xs text-slate-300 font-mono">{JSON.stringify(searchResult, null, 2)}</pre>
                </div>
              )}
            </TabsContent>

            {/* LOGS */}
            <TabsContent value="logs" className="space-y-4 mt-4 animate-fade-in">
              <div className="flex justify-between items-center">
                <p className="text-sm text-slate-400">
                  Últimas 50 consultas que a Cecília fez no IXC.
                </p>
                <Button size="sm" variant="outline" onClick={loadLogs} disabled={loadingLogs} className={cn(outlineBtnClass, "border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10 hover:text-emerald-200")}>
                  <RefreshCw className={cn("w-4 h-4 mr-2", loadingLogs && "animate-spin")} />
                  Atualizar
                </Button>
              </div>
              <div className="border border-white/10 rounded-xl overflow-hidden bg-slate-900/40">
                <table className="w-full text-sm">
                  <thead className="bg-slate-900/80 border-b border-white/10">
                    <tr className="text-left">
                      <th className="p-3 text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Quando</th>
                      <th className="p-3 text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Ação</th>
                      <th className="p-3 text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Status</th>
                      <th className="p-3 text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Detalhes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logs.map((l) => (
                      <tr
                        key={l.id}
                        className="border-t border-white/5 transition-colors hover:bg-k2-cyan/[0.03]"
                      >
                        <td className="p-3 whitespace-nowrap text-xs font-mono text-slate-300">
                          {format(new Date(l.created_at), "dd/MM HH:mm:ss", { locale: ptBR })}
                        </td>
                        <td className="p-3">
                          <Badge className="bg-k2-blue-accent/10 border border-k2-blue-accent/30 text-k2-blue-accent text-[10px]">
                            {l.action}
                          </Badge>
                        </td>
                        <td className="p-3">
                          {l.ok ? (
                            <CheckCircle2 className="w-4 h-4 text-k2-cyan" />
                          ) : (
                            <XCircle className="w-4 h-4 text-destructive" />
                          )}
                        </td>
                        <td className="p-3 text-xs text-slate-500 max-w-md truncate font-mono">
                          {JSON.stringify(l.details)}
                        </td>
                      </tr>
                    ))}
                    {!logs.length && (
                      <tr>
                        <td colSpan={4} className="p-0">
                          <EmptyState
                            icon={History}
                            title="Nenhuma consulta ainda"
                            description="As consultas que a Cecília fizer ao IXC aparecerão aqui."
                            className="m-3"
                          />
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}
