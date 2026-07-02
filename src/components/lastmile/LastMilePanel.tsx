import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { RefreshCw, Router, Wifi, AlertTriangle, Search } from "lucide-react";
import { useLastMileAgregado, triggerLastMileSync, type ModeloAgregado } from "@/hooks/useLastMile";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const catIcon: Record<string, JSX.Element> = {
  ONT: <Wifi className="h-4 w-4 text-cyan-400" />,
  ROTEADOR: <Router className="h-4 w-4 text-emerald-400" />,
};

function fmtPct(n: number) { return `${(n * 100).toFixed(1)}%`; }

export default function LastMilePanel() {
  const qc = useQueryClient();
  const { data, isLoading, totalInstalado, ultimaSync } = useLastMileAgregado();
  const [syncing, setSyncing] = useState(false);
  const [busca, setBusca] = useState("");
  const [selecionado, setSelecionado] = useState<ModeloAgregado | null>(null);

  const totalOnts = data.filter(d => d.categoria === "ONT").reduce((a, b) => a + b.total, 0);
  const totalRoteadores = data.filter(d => d.categoria === "ROTEADOR").reduce((a, b) => a + b.total, 0);
  const modelosAtivos = data.length;
  const totalCancel = data.reduce((a, b) => a + b.cancelados, 0);

  const filtrados = data.filter(d => {
    if (!busca.trim()) return true;
    const q = busca.toLowerCase();
    return d.descricao.toLowerCase().includes(q) || (d.fabricante ?? "").toLowerCase().includes(q) || (d.categoria ?? "").toLowerCase().includes(q);
  });

  async function handleSync() {
    setSyncing(true);
    toast.info("Sincronizando parque… pode levar alguns minutos");
    try {
      await triggerLastMileSync();
      toast.success("Sincronização concluída");
      qc.invalidateQueries({ queryKey: ["last-mile"] });
    } catch (e: any) {
      toast.error("Falha na sincronização: " + (e?.message ?? "erro"));
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="text-xs text-muted-foreground">
          Última sincronização: {ultimaSync ? new Date(ultimaSync).toLocaleString("pt-BR") : "—"}
          <span className="ml-2">· Sync noturno automático 03:00 SP</span>
        </div>
        <Button onClick={handleSync} disabled={syncing} size="sm" className="bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold">
          <RefreshCw className={`h-4 w-4 mr-2 ${syncing ? "animate-spin" : ""}`} />
          {syncing ? "Sincronizando…" : "Sincronizar agora"}
        </Button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <KpiMini label="Total instalado" value={totalInstalado} tone="cyan" />
        <KpiMini label="ONTs" value={totalOnts} icon={<Wifi className="h-4 w-4" />} tone="blue" />
        <KpiMini label="Roteadores" value={totalRoteadores} icon={<Router className="h-4 w-4" />} tone="emerald" />
        <KpiMini label="Modelos ativos" value={modelosAtivos} tone="violet" />
        <KpiMini label="Em cancelamento" value={totalCancel} icon={<AlertTriangle className="h-4 w-4" />} tone="amber" />
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle className="text-base">Equipamentos por modelo</CardTitle>
          <div className="relative w-64">
            <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Buscar modelo/fabricante" value={busca} onChange={e => setBusca(e.target.value)} className="pl-8 h-9" />
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="text-sm text-muted-foreground">Carregando…</div>
          ) : filtrados.length === 0 ? (
            <div className="text-sm text-muted-foreground py-6 text-center">
              Nenhum dado ainda. Clique em <b>Sincronizar agora</b> para popular a base.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Modelo</TableHead>
                  <TableHead>Categoria</TableHead>
                  <TableHead>Fabricante</TableHead>
                  <TableHead className="text-right">Instalado</TableHead>
                  <TableHead className="text-right">OS abertas (30d)</TableHead>
                  <TableHead className="text-right">OS/equip (90d)</TableHead>
                  <TableHead className="text-right">Cancel.</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtrados.map((m) => (
                  <TableRow key={m.modelo_id ?? m.descricao} className="cursor-pointer hover:bg-muted/50" onClick={() => setSelecionado(m)}>
                    <TableCell className="font-medium">
                      <span className="inline-flex items-center gap-2">
                        {catIcon[m.categoria]}
                        {m.descricao}
                      </span>
                    </TableCell>
                    <TableCell><Badge variant="outline">{m.categoria}</Badge></TableCell>
                    <TableCell className="text-xs text-muted-foreground">{m.fabricante ?? "—"}</TableCell>
                    <TableCell className="text-right font-mono">{m.total.toLocaleString("pt-BR")}</TableCell>
                    <TableCell className="text-right font-mono">
                      {m.os_abertas_30d > 0
                        ? <span className="text-amber-400">{m.os_abertas_30d}</span>
                        : <span className="text-muted-foreground">0</span>}
                    </TableCell>
                    <TableCell className="text-right font-mono">{fmtPct(m.taxa_os)}</TableCell>
                    <TableCell className="text-right font-mono">
                      {m.cancelados > 0
                        ? <span className="text-red-400">{m.cancelados} ({fmtPct(m.taxa_cancel)})</span>
                        : <span className="text-muted-foreground">0</span>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <ModeloDetalheModal modelo={selecionado} onClose={() => setSelecionado(null)} />
    </div>
  );
}

function KpiMini({ label, value, icon, tone }: { label: string; value: number; icon?: JSX.Element; tone: "cyan" | "blue" | "emerald" | "violet" | "amber" }) {
  const map = {
    cyan: "border-cyan-500/30 bg-cyan-500/5 text-cyan-300",
    blue: "border-blue-500/30 bg-blue-500/5 text-blue-300",
    emerald: "border-emerald-500/30 bg-emerald-500/5 text-emerald-300",
    violet: "border-violet-500/30 bg-violet-500/5 text-violet-300",
    amber: "border-amber-500/30 bg-amber-500/5 text-amber-300",
  };
  return (
    <div className={`rounded-lg border p-3 ${map[tone]}`}>
      <div className="text-[11px] uppercase tracking-wide opacity-80 flex items-center gap-1">{icon}{label}</div>
      <div className="text-2xl font-bold mt-1">{value.toLocaleString("pt-BR")}</div>
    </div>
  );
}

function ModeloDetalheModal({ modelo, onClose }: { modelo: ModeloAgregado | null; onClose: () => void }) {
  const [rows, setRows] = useState<any[]>([]);
  const [busca, setBusca] = useState("");
  const [loading, setLoading] = useState(false);

  const carregar = async (m: ModeloAgregado) => {
    setLoading(true);
    const q = supabase
      .from("last_mile_equipamento")
      .select("id, mac, serial, patrimonio, cliente_nome, cliente_telefone, ixc_contrato_id, os_abertas_30d, os_totais_90d, cancelamento_flag, contrato_status, data_comodato")
      .eq("status_comodato", "E")
      .eq("cancelamento_flag", false)
      .limit(1000);
    if (m.modelo_id) q.eq("modelo_id", m.modelo_id);
    else if (m.ixc_produto_id) q.eq("ixc_produto_id", m.ixc_produto_id);
    const { data } = await q;
    setRows(data ?? []);
    setLoading(false);
  };

  const filtrados = rows.filter(r => {
    if (!busca.trim()) return true;
    const q = busca.toLowerCase();
    return [r.mac, r.serial, r.patrimonio, r.cliente_nome, r.cliente_telefone, r.ixc_contrato_id]
      .some(v => String(v ?? "").toLowerCase().includes(q));
  });

  return (
    <Dialog open={!!modelo} onOpenChange={(o) => { if (!o) { onClose(); setRows([]); setBusca(""); } else if (modelo) carregar(modelo); }}>
      <DialogContent className="max-w-5xl">
        <DialogHeader>
          <DialogTitle>{modelo?.descricao}</DialogTitle>
        </DialogHeader>
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="text-xs text-muted-foreground">
            {modelo?.total.toLocaleString("pt-BR")} equipamentos · {modelo?.categoria} · {modelo?.fabricante ?? "—"}
          </div>
          <Input placeholder="MAC, serial, cliente, contrato…" value={busca} onChange={e => setBusca(e.target.value)} className="h-9 w-64" />
        </div>
        <div className="max-h-[60vh] overflow-auto">
          {loading ? <div className="text-sm text-muted-foreground py-6 text-center">Carregando…</div> :
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Cliente</TableHead>
                  <TableHead>Contrato</TableHead>
                  <TableHead>MAC / Serial</TableHead>
                  <TableHead>Instalação</TableHead>
                  <TableHead className="text-right">OS 30d</TableHead>
                  <TableHead className="text-right">OS 90d</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtrados.map(r => (
                  <TableRow key={r.id}>
                    <TableCell className="text-sm">{r.cliente_nome ?? "—"}<div className="text-xs text-muted-foreground">{r.cliente_telefone ?? ""}</div></TableCell>
                    <TableCell className="font-mono text-xs">{r.ixc_contrato_id ?? "—"}</TableCell>
                    <TableCell className="font-mono text-xs">{r.mac ?? "—"}<div className="text-muted-foreground">{r.serial ?? ""}</div></TableCell>
                    <TableCell className="text-xs">{r.data_comodato ?? "—"}</TableCell>
                    <TableCell className="text-right font-mono">{r.os_abertas_30d}</TableCell>
                    <TableCell className="text-right font-mono">{r.os_totais_90d}</TableCell>
                    <TableCell>
                      {r.cancelamento_flag
                        ? <Badge variant="destructive">Cancel.</Badge>
                        : <Badge variant="outline">{r.contrato_status ?? "—"}</Badge>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
