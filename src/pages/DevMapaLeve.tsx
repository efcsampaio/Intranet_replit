import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { ChevronRight, MapPin, Loader2 } from "lucide-react";

type NapResumo = {
  prefixo_nap: string;
  total_clientes_nap: number;
  ocupacao_pct: number;
  status_cor: "verde" | "amarelo" | "vermelho";
  bairros: string[];
  qtd_ruas: number;
};

type NapRua = {
  prefixo_nap: string;
  rua: string;
  bairro: string;
  qtd_clientes_na_rua: number;
  total_clientes_nap: number;
  ocupacao_pct: number;
  status_cor: "verde" | "amarelo" | "vermelho";
};

const COR_ORDER = { vermelho: 0, amarelo: 1, verde: 2 } as const;

const corStyles: Record<NapResumo["status_cor"], {
  badge: string;
  border: string;
  label: string;
}> = {
  verde: {
    badge: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
    border: "border-l-emerald-500",
    label: "Saudável",
  },
  amarelo: {
    badge: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
    border: "border-l-amber-500",
    label: "Atenção",
  },
  vermelho: {
    badge: "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30",
    border: "border-l-red-500",
    label: "Crítico",
  },
};

export default function DevMapaLeve() {
  const [resumos, setResumos] = useState<NapResumo[]>([]);
  const [ruas, setRuas] = useState<NapRua[]>([]);
  const [loading, setLoading] = useState(true);
  const [bairroFiltro, setBairroFiltro] = useState<string>("__all__");
  const [busca, setBusca] = useState("");

  useEffect(() => {
    (async () => {
      setLoading(true);
      const [{ data: resumoData, error: e1 }, { data: ruasData, error: e2 }] =
        await Promise.all([
          supabase.from("nap_resumo" as any).select("*"),
          supabase.from("nap_ruas" as any).select("*"),
        ]);
      if (e1) console.error(e1);
      if (e2) console.error(e2);
      setResumos((resumoData as any) || []);
      setRuas((ruasData as any) || []);
      setLoading(false);
    })();
  }, []);

  const bairrosDistintos = useMemo(() => {
    const s = new Set<string>();
    ruas.forEach((r) => r.bairro && s.add(r.bairro));
    return Array.from(s).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [ruas]);

  const ruasPorNap = useMemo(() => {
    const map = new Map<string, NapRua[]>();
    ruas.forEach((r) => {
      const arr = map.get(r.prefixo_nap) || [];
      arr.push(r);
      map.set(r.prefixo_nap, arr);
    });
    map.forEach((arr) =>
      arr.sort((a, b) => b.qtd_clientes_na_rua - a.qtd_clientes_na_rua)
    );
    return map;
  }, [ruas]);

  const napsBairrosFiltrados = useMemo(() => {
    if (bairroFiltro === "__all__") return null;
    const set = new Set<string>();
    ruas.forEach((r) => {
      if (r.bairro === bairroFiltro) set.add(r.prefixo_nap);
    });
    return set;
  }, [ruas, bairroFiltro]);

  const lista = useMemo(() => {
    let l = resumos.slice();
    if (napsBairrosFiltrados) {
      l = l.filter((n) => napsBairrosFiltrados.has(n.prefixo_nap));
    }
    if (busca.trim()) {
      const q = busca.trim().toLowerCase();
      l = l.filter((n) => n.prefixo_nap.toLowerCase().includes(q));
    }
    l.sort((a, b) => {
      const c = COR_ORDER[a.status_cor] - COR_ORDER[b.status_cor];
      if (c !== 0) return c;
      return b.total_clientes_nap - a.total_clientes_nap;
    });
    return l;
  }, [resumos, napsBairrosFiltrados, busca]);

  const totais = useMemo(() => {
    return {
      total: resumos.length,
      verde: resumos.filter((r) => r.status_cor === "verde").length,
      amarelo: resumos.filter((r) => r.status_cor === "amarelo").length,
      vermelho: resumos.filter((r) => r.status_cor === "vermelho").length,
    };
  }, [resumos]);

  return (
    <div className="min-h-screen bg-background">
      <div className="border-b bg-card">
        <div className="container mx-auto px-4 py-4 flex items-center gap-3">
          <MapPin className="h-5 w-5 text-primary" />
          <div>
            <h1 className="text-xl font-semibold">Mapa Leve de NAPs</h1>
            <p className="text-xs text-muted-foreground">
              Visão consolidada de ocupação das caixas por prefixo
            </p>
          </div>
        </div>
      </div>

      <div className="container mx-auto px-4 py-6 grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-6">
        {/* Sidebar de filtros */}
        <aside className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Filtros</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
                  Bairro
                </label>
                <Select value={bairroFiltro} onValueChange={setBairroFiltro}>
                  <SelectTrigger>
                    <SelectValue placeholder="Todos" />
                  </SelectTrigger>
                  <SelectContent className="max-h-[300px]">
                    <SelectItem value="__all__">Todos os bairros</SelectItem>
                    {bairrosDistintos.map((b) => (
                      <SelectItem key={b} value={b}>
                        {b}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
                  Buscar NAP
                </label>
                <Input
                  placeholder="ex: 117"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                />
              </div>
              {(bairroFiltro !== "__all__" || busca) && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full"
                  onClick={() => {
                    setBairroFiltro("__all__");
                    setBusca("");
                  }}
                >
                  Limpar filtros
                </Button>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Resumo</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Total de NAPs</span>
                <span className="font-medium">{totais.total}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-emerald-600 dark:text-emerald-400">Saudáveis</span>
                <span className="font-medium">{totais.verde}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-amber-600 dark:text-amber-400">Atenção</span>
                <span className="font-medium">{totais.amarelo}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-red-600 dark:text-red-400">Críticas</span>
                <span className="font-medium">{totais.vermelho}</span>
              </div>
            </CardContent>
          </Card>
        </aside>

        {/* Área principal */}
        <main>
          {loading ? (
            <div className="flex items-center justify-center py-20">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : lista.length === 0 ? (
            <div className="text-center py-20 text-muted-foreground">
              Nenhuma NAP encontrada com os filtros atuais.
            </div>
          ) : (
            <>
              <div className="mb-3 text-sm text-muted-foreground">
                Exibindo {lista.length} NAP{lista.length !== 1 && "s"}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {lista.map((nap) => {
                  const styles = corStyles[nap.status_cor];
                  const ruasNap = ruasPorNap.get(nap.prefixo_nap) || [];
                  return (
                    <Card
                      key={nap.prefixo_nap}
                      className={`border-l-4 ${styles.border}`}
                    >
                      <CardContent className="p-4">
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <div className="min-w-0">
                            <div className="font-semibold text-base">
                              NAP {nap.prefixo_nap}
                            </div>
                            <div className="text-xs text-muted-foreground truncate">
                              {(nap.bairros || []).join(" / ") || "—"} ·{" "}
                              {nap.qtd_ruas} rua{nap.qtd_ruas !== 1 && "s"}
                            </div>
                          </div>
                          <Badge variant="outline" className={styles.badge}>
                            {styles.label}
                          </Badge>
                        </div>

                        <div className="grid grid-cols-2 gap-2 mt-3 text-sm">
                          <div>
                            <div className="text-xs text-muted-foreground">
                              Clientes
                            </div>
                            <div className="font-medium">
                              {nap.total_clientes_nap} / 24
                            </div>
                          </div>
                          <div>
                            <div className="text-xs text-muted-foreground">
                              Ocupação
                            </div>
                            <div className="font-medium">
                              {Number(nap.ocupacao_pct).toFixed(1)}%
                            </div>
                          </div>
                        </div>

                        <div className="mt-3 h-1.5 w-full bg-muted rounded-full overflow-hidden">
                          <div
                            className={
                              nap.status_cor === "vermelho"
                                ? "h-full bg-red-500"
                                : nap.status_cor === "amarelo"
                                ? "h-full bg-amber-500"
                                : "h-full bg-emerald-500"
                            }
                            style={{
                              width: `${Math.min(
                                100,
                                Number(nap.ocupacao_pct)
                              )}%`,
                            }}
                          />
                        </div>

                        <Accordion type="single" collapsible className="mt-2">
                          <AccordionItem
                            value="detalhes"
                            className="border-none"
                          >
                            <AccordionTrigger className="py-2 text-xs hover:no-underline">
                              <span className="flex items-center gap-1 text-muted-foreground">
                                <ChevronRight className="h-3 w-3" />
                                Ver detalhes por rua
                              </span>
                            </AccordionTrigger>
                            <AccordionContent>
                              <ul className="space-y-1.5 text-xs">
                                {ruasNap.map((r, i) => (
                                  <li
                                    key={`${r.rua}-${r.bairro}-${i}`}
                                    className="flex justify-between gap-2 py-1 border-b border-border/40 last:border-0"
                                  >
                                    <div className="min-w-0">
                                      <div className="truncate font-medium">
                                        {r.rua}
                                      </div>
                                      <div className="text-muted-foreground truncate">
                                        {r.bairro}
                                      </div>
                                    </div>
                                    <div className="shrink-0 text-right">
                                      <span className="font-medium">
                                        {r.qtd_clientes_na_rua}
                                      </span>
                                      <span className="text-muted-foreground">
                                        {" "}
                                        cli.
                                      </span>
                                    </div>
                                  </li>
                                ))}
                              </ul>
                            </AccordionContent>
                          </AccordionItem>
                        </Accordion>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
