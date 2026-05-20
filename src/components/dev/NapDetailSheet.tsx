import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { toast } from "@/hooks/use-toast";

type ClienteAtivo = {
  id_cliente: number;
  nome: string | null;
  login_pppoe: string | null;
  endereco: string | null;
};

type ClienteCancelado = {
  id_cliente: number;
  nome: string | null;
  login_pppoe: string | null;
  data_cancelamento: string | null;
};

type NapMeta = {
  prefixo_nap: string;
  descricao: string | null;
  logradouro_base: string | null;
  bairro_base: string | null;
  num_min: number | null;
  num_max: number | null;
  total_clientes: number | null;
  qtd_logradouros: number | null;
  logradouros: string[] | null;
};

export type NapDetailRow = {
  id?: number | string;
  numero_nap: string | number | null;
  capacidade: number | null;
  total_ativos: number | null;
  cancelados_ultimo_ano?: number | null;
  ocupacao_pct: number | null;
};

interface Props {
  napNumero: string | number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canEditCapacity?: boolean;
  userEmail?: string | null;
  onCapacityUpdated?: (numero_nap: string, capacidade: number, ocupacao_pct: number | null) => void;
}

interface ContentProps {
  napNumero: string | number | null;
  canEditCapacity?: boolean;
  userEmail?: string | null;
  onCapacityUpdated?: (numero_nap: string, capacidade: number, ocupacao_pct: number | null) => void;
  compact?: boolean;
}

export function NapDetailContent({ napNumero, canEditCapacity, userEmail, onCapacityUpdated, compact }: ContentProps) {
  const [row, setRow] = useState<NapDetailRow | null>(null);
  const [ativos, setAtivos] = useState<ClienteAtivo[]>([]);
  const [cancelados, setCancelados] = useState<ClienteCancelado[]>([]);
  const [napMeta, setNapMeta] = useState<NapMeta | null>(null);
  const [loading, setLoading] = useState(false);
  const [ativos, setAtivos] = useState<ClienteAtivo[]>([]);
  const [cancelados, setCancelados] = useState<ClienteCancelado[]>([]);
  const [napMeta, setNapMeta] = useState<NapMeta | null>(null);
  const [loading, setLoading] = useState(false);
  const [editCap, setEditCap] = useState("");
  const [savingCap, setSavingCap] = useState(false);

  useEffect(() => {
    if (!open || napNumero == null) return;
    const napStr = String(napNumero);
    setLoading(true);
    setAtivos([]);
    setCancelados([]);
    setNapMeta(null);
    setRow(null);

    const umAnoAtras = new Date();
    umAnoAtras.setFullYear(umAnoAtras.getFullYear() - 1);
    const isoLimite = umAnoAtras.toISOString().slice(0, 10);

    (async () => {
      const [napRow, a, c, meta] = await Promise.all([
        supabase
          .from("nap_ocupacao" as never)
          .select("*")
          .eq("numero_nap", napStr)
          .maybeSingle(),
        supabase
          .from("clientes_ixc")
          .select("id_cliente,nome,login_pppoe,endereco")
          .eq("prefixo_nap", napStr)
          .eq("status_internet", "A")
          .order("endereco", { ascending: true })
          .limit(500),
        supabase
          .from("clientes_ixc")
          .select("id_cliente,nome,login_pppoe,data_cancelamento")
          .eq("prefixo_nap", napStr)
          .eq("status_internet", "D")
          .gte("data_cancelamento", isoLimite)
          .order("data_cancelamento", { ascending: false })
          .limit(500),
        supabase
          .from("naps" as never)
          .select("prefixo_nap,descricao,logradouro_base,bairro_base,num_min,num_max,total_clientes,qtd_logradouros,logradouros")
          .eq("prefixo_nap", napStr)
          .maybeSingle(),
      ]);
      const r = (napRow.data as NapDetailRow | null) ?? null;
      setRow(r);
      setEditCap(r?.capacidade != null ? String(r.capacidade) : "");
      setAtivos((a.data as ClienteAtivo[]) || []);
      setCancelados((c.data as ClienteCancelado[]) || []);
      setNapMeta((meta.data as NapMeta | null) ?? null);
      setLoading(false);
    })();
  }, [open, napNumero]);

  async function saveCapacity() {
    if (!row) return;
    const napStr = String(row.numero_nap ?? "").trim();
    const numeroCaixa = Number(napStr);
    const parsed = parseInt(editCap, 10);
    if (!napStr || !Number.isFinite(numeroCaixa) || numeroCaixa <= 0 || !Number.isFinite(parsed) || parsed <= 0) {
      toast({ title: "Capacidade inválida", description: "Informe um número inteiro positivo.", variant: "destructive" });
      return;
    }
    setSavingCap(true);
    const { error } = await (supabase as any).from("caixas_nap").upsert(
      {
        prefixo_login: napStr,
        numero_caixa: numeroCaixa,
        capacidade_portas: parsed,
        atualizado_em: new Date().toISOString(),
        atualizado_por: userEmail ?? null,
      },
      { onConflict: "numero_caixa" },
    );
    setSavingCap(false);
    if (error) {
      toast({ title: "Erro ao salvar", description: error.message, variant: "destructive" });
      return;
    }
    const tot = row.total_ativos ?? 0;
    const newPct = parsed > 0 ? (tot / parsed) * 100 : null;
    setRow({ ...row, capacidade: parsed, ocupacao_pct: newPct });
    toast({ title: "Capacidade atualizada", description: `NAP ${napStr} agora tem capacidade ${parsed}.` });
    onCapacityUpdated?.(napStr, parsed, newPct);
    supabase.functions
      .invoke("sync-nap-faixa-numeracao", { body: { prefixo_nap: napStr } })
      .catch((e) => console.warn("sync-nap-faixa-numeracao falhou:", e));
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-2xl overflow-y-auto z-[2000]">
        <SheetHeader>
          <SheetTitle className="text-base sm:text-lg leading-snug">
            {napMeta?.descricao
              ? napMeta.descricao
              : `NAP ${napNumero}${
                  napMeta?.total_clientes != null ? ` (${napMeta.total_clientes} clientes ativos)` : ""
                }`}
          </SheetTitle>
          {napMeta?.qtd_logradouros != null && napMeta.qtd_logradouros > 1 && (
            <div className="mt-2">
              <TooltipProvider delayDuration={150}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Badge variant="secondary" className="cursor-help">
                      {napMeta.qtd_logradouros} ruas diferentes
                    </Badge>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs">
                    <div className="text-xs font-semibold mb-1">Logradouros atendidos:</div>
                    <ul className="text-xs space-y-0.5 list-disc list-inside">
                      {(napMeta.logradouros ?? []).map((l) => (
                        <li key={l}>{l}</li>
                      ))}
                    </ul>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>
          )}
        </SheetHeader>

        {row && (
          <div className="mt-4 space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground">Ativos</div>
                <div className="text-lg font-semibold">{row.total_ativos ?? 0}</div>
              </div>
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground">Capacidade</div>
                {canEditCapacity ? (
                  <div className="flex items-center gap-2 mt-1">
                    <Input
                      type="number"
                      min={1}
                      value={editCap}
                      onChange={(e) => setEditCap(e.target.value)}
                      className="h-8 w-20 text-sm"
                    />
                    <Button size="sm" onClick={saveCapacity} disabled={savingCap || editCap === String(row.capacidade ?? "")}>
                      {savingCap ? "Salvando..." : "Salvar"}
                    </Button>
                  </div>
                ) : (
                  <div className="text-lg font-semibold">{row.capacidade ?? "-"}</div>
                )}
              </div>
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground">Ocupação</div>
                <div className="text-lg font-semibold">
                  {row.ocupacao_pct != null ? `${Number(row.ocupacao_pct).toFixed(1)}%` : "-"}
                </div>
              </div>
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground">Cancelados (1a)</div>
                <div className="text-lg font-semibold">{row.cancelados_ultimo_ano ?? 0}</div>
              </div>
            </div>

            <div>
              <h3 className="font-semibold mb-2">Clientes ativos ({ativos.length})</h3>
              <div className="rounded-md border max-h-80 overflow-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>ID</TableHead>
                      <TableHead>Nome</TableHead>
                      <TableHead>Login</TableHead>
                      <TableHead>Endereço</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading && (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center text-muted-foreground">Carregando...</TableCell>
                      </TableRow>
                    )}
                    {!loading && ativos.map((c) => (
                      <TableRow key={`a-${c.id_cliente}`}>
                        <TableCell>{c.id_cliente}</TableCell>
                        <TableCell>{c.nome}</TableCell>
                        <TableCell className="font-mono text-xs">{c.login_pppoe}</TableCell>
                        <TableCell className="text-xs">{c.endereco}</TableCell>
                      </TableRow>
                    ))}
                    {!loading && ativos.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center text-muted-foreground">Nenhum ativo</TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>

            <div>
              <h3 className="font-semibold mb-2">Cancelados no último ano ({cancelados.length})</h3>
              <div className="rounded-md border max-h-80 overflow-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>ID</TableHead>
                      <TableHead>Nome</TableHead>
                      <TableHead>Login</TableHead>
                      <TableHead>Cancelamento</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {!loading && cancelados.map((c) => (
                      <TableRow key={`c-${c.id_cliente}`}>
                        <TableCell>{c.id_cliente}</TableCell>
                        <TableCell>{c.nome}</TableCell>
                        <TableCell className="font-mono text-xs">{c.login_pppoe}</TableCell>
                        <TableCell>{c.data_cancelamento}</TableCell>
                      </TableRow>
                    ))}
                    {!loading && cancelados.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center text-muted-foreground">Nenhum cancelamento no último ano</TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

export default NapDetailSheet;
