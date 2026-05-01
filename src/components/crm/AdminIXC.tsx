import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { Loader2, CheckCircle2, XCircle, Search, RefreshCw, Database } from "lucide-react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";

interface LogRow {
  id: string;
  action: string;
  ok: boolean;
  details: any;
  created_at: string;
}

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
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Database className="w-5 h-5" />
            Integração IXC (sistemak2.com.br)
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="test" className="w-full">
            <TabsList>
              <TabsTrigger value="test">Testar conexão</TabsTrigger>
              <TabsTrigger value="search">Buscar cliente</TabsTrigger>
              <TabsTrigger value="logs">Histórico de consultas</TabsTrigger>
            </TabsList>

            {/* PING */}
            <TabsContent value="test" className="space-y-4 mt-4">
              <p className="text-sm text-muted-foreground">
                Testa autenticação e disponibilidade da API do IXC.
              </p>
              <Button onClick={handlePing} disabled={pinging}>
                {pinging ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4 mr-2" />
                )}
                Testar conexão
              </Button>
              {pingResult && (
                <div
                  className={`p-4 rounded-lg border ${
                    pingResult.ok
                      ? "bg-green-500/10 border-green-500/30"
                      : "bg-destructive/10 border-destructive/30"
                  }`}
                >
                  <div className="flex items-center gap-2 font-medium">
                    {pingResult.ok ? (
                      <CheckCircle2 className="w-5 h-5 text-green-500" />
                    ) : (
                      <XCircle className="w-5 h-5 text-destructive" />
                    )}
                    {pingResult.ok ? "Conectado!" : "Falhou"}
                  </div>
                  <pre className="mt-2 text-xs overflow-auto max-h-60">
                    {JSON.stringify(pingResult, null, 2)}
                  </pre>
                </div>
              )}
            </TabsContent>

            {/* SEARCH */}
            <TabsContent value="search" className="space-y-4 mt-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <Label>WhatsApp</Label>
                  <Input
                    placeholder="11999998888 ou +5511999998888"
                    value={whatsapp}
                    onChange={(e) => {
                      setWhatsapp(e.target.value);
                      if (e.target.value) setCpf("");
                    }}
                  />
                </div>
                <div>
                  <Label>CPF</Label>
                  <Input
                    placeholder="00011122233"
                    value={cpf}
                    onChange={(e) => {
                      setCpf(e.target.value);
                      if (e.target.value) setWhatsapp("");
                    }}
                  />
                </div>
              </div>
              <Button onClick={handleSearch} disabled={searching}>
                {searching ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <Search className="w-4 h-4 mr-2" />
                )}
                Buscar cliente
              </Button>

              {searchResult?.found && searchResult.client && (
                <div className="p-4 rounded-lg border bg-card space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-semibold">{searchResult.client.razao}</h3>
                      <p className="text-sm text-muted-foreground">
                        ID #{searchResult.client.id} · CPF {searchResult.client.cnpj_cpf}
                      </p>
                    </div>
                    <Badge variant={searchResult.client.ativo === "S" ? "default" : "secondary"}>
                      {searchResult.client.ativo === "S" ? "Ativo" : "Inativo"}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <div><span className="text-muted-foreground">Tel:</span> {searchResult.client.telefone_celular}</div>
                    <div><span className="text-muted-foreground">Email:</span> {searchResult.client.email}</div>
                    <div><span className="text-muted-foreground">Cidade:</span> {searchResult.client.cidade}</div>
                    <div><span className="text-muted-foreground">Bairro:</span> {searchResult.client.bairro}</div>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={handleLoadContracts} disabled={searching}>
                      Ver contratos
                    </Button>
                    <Button size="sm" variant="outline" onClick={handleLoadTickets} disabled={searching}>
                      Ver chamados
                    </Button>
                  </div>

                  {searchResult.contracts && (
                    <div className="border-t pt-3">
                      <h4 className="font-medium mb-2">Contratos ({searchResult.contracts.length})</h4>
                      <div className="space-y-2">
                        {searchResult.contracts.map((c: any) => (
                          <div key={c.id} className="text-xs p-2 bg-muted/40 rounded">
                            <div className="flex justify-between">
                              <span>#{c.id} · {c.endereco}</span>
                              <Badge variant="outline">{c.status}/{c.status_internet}</Badge>
                            </div>
                            <div className="text-muted-foreground mt-1">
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
                    <div className="border-t pt-3">
                      <h4 className="font-medium mb-2">Chamados ({searchResult.tickets.length})</h4>
                      <div className="space-y-2">
                        {searchResult.tickets.map((t: any) => (
                          <div key={t.id} className="text-xs p-2 bg-muted/40 rounded">
                            <div className="flex justify-between">
                              <span className="font-medium">#{t.id} {t.titulo ?? ""}</span>
                              <Badge variant="outline">{t.status}</Badge>
                            </div>
                            <div className="text-muted-foreground mt-1">
                              Aberto: {t.data_abertura ?? "—"}
                              {t.data_finalizacao && ` · Finalizado: ${t.data_finalizacao}`}
                            </div>
                            {t.mensagem && <div className="mt-1 line-clamp-2">{t.mensagem}</div>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {searchResult && !searchResult.found && searchResult.ok && (
                <div className="p-4 rounded-lg border bg-yellow-500/10 border-yellow-500/30">
                  Nenhum cliente encontrado.
                </div>
              )}

              {searchResult && !searchResult.ok && (
                <div className="p-4 rounded-lg border bg-destructive/10 border-destructive/30">
                  <pre className="text-xs">{JSON.stringify(searchResult, null, 2)}</pre>
                </div>
              )}
            </TabsContent>

            {/* LOGS */}
            <TabsContent value="logs" className="space-y-4 mt-4">
              <div className="flex justify-between items-center">
                <p className="text-sm text-muted-foreground">
                  Últimas 50 consultas que a Cecília fez no IXC.
                </p>
                <Button size="sm" variant="outline" onClick={loadLogs} disabled={loadingLogs}>
                  <RefreshCw className={`w-4 h-4 mr-2 ${loadingLogs ? "animate-spin" : ""}`} />
                  Atualizar
                </Button>
              </div>
              <div className="border rounded-lg overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50">
                    <tr className="text-left">
                      <th className="p-2">Quando</th>
                      <th className="p-2">Ação</th>
                      <th className="p-2">Status</th>
                      <th className="p-2">Detalhes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logs.map((l) => (
                      <tr key={l.id} className="border-t">
                        <td className="p-2 whitespace-nowrap text-xs">
                          {format(new Date(l.created_at), "dd/MM HH:mm:ss", { locale: ptBR })}
                        </td>
                        <td className="p-2"><Badge variant="outline">{l.action}</Badge></td>
                        <td className="p-2">
                          {l.ok ? (
                            <CheckCircle2 className="w-4 h-4 text-green-500" />
                          ) : (
                            <XCircle className="w-4 h-4 text-destructive" />
                          )}
                        </td>
                        <td className="p-2 text-xs text-muted-foreground max-w-md truncate">
                          {JSON.stringify(l.details)}
                        </td>
                      </tr>
                    ))}
                    {!logs.length && (
                      <tr>
                        <td colSpan={4} className="p-8 text-center text-muted-foreground">
                          Nenhuma consulta ainda.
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
