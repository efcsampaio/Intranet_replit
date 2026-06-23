import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Loader2, Sparkles, Route } from "lucide-react";
import { toast } from "sonner";

type Row = {
  id: string;
  dia: string;
  nome_tecnico: string | null;
  km_rodado: number;
  horas_ignicao: number;
  paradas_qtd: number;
  almoco_minutos: number;
  ociosidade_minutos: number;
  os_concluidas: number;
  tempo_medio_os_min: number;
  aderencia_rota_pct: number | null;
};

export default function TorrePerformance() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [cruzando, setCruzando] = useState(false);
  const [importando, setImportando] = useState(false);

  const load = async () => {
    const { data } = await supabase
      .from("torre_performance_diaria" as any)
      .select("*")
      .order("dia", { ascending: false })
      .limit(200);
    setRows((data as any) ?? []);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const cruzar = async () => {
    setCruzando(true);
    try {
      const { data, error } = await supabase.functions.invoke("torre-cruza-os-telemetria");
      if (error) throw error;
      const r: any = data;
      toast.success(`Cruzamento OK — ${r?.veiculos ?? 0} veículos processados`);
      await load();
    } catch (e: any) {
      toast.error(e?.message ?? "Falha no cruzamento");
    } finally {
      setCruzando(false);
    }
  };

  const importarTrilha = async () => {
    setImportando(true);
    try {
      const { data, error } = await supabase.functions.invoke("torre-mobiltracker-trail");
      if (error) throw error;
      const r: any = data;
      toast.success(`Trilha importada — ${r?.inseridos ?? 0} pontos novos (${r?.veiculos ?? 0} veículos)`);
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao importar trilha");
    } finally {
      setImportando(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 flex-wrap">
        <CardTitle className="text-base">Performance diária (últimos 200 registros)</CardTitle>
        <div className="flex gap-2">
          <Button size="sm" onClick={importarTrilha} disabled={importando} className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold shadow-lg shadow-emerald-500/30">
            {importando ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Route className="h-4 w-4 mr-1" />}
            Importar trilha (hoje)
          </Button>
          <Button size="sm" onClick={cruzar} disabled={cruzando} className="bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold shadow-lg shadow-cyan-500/30">
            {cruzando ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Sparkles className="h-4 w-4 mr-1" />}
            Cruzar OS × telemetria (hoje)
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="py-8 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground py-8 text-center">
            Sem dados ainda. Rode a sync Mobiltracker + o cruzamento OS × telemetria.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs uppercase text-muted-foreground border-b">
                <tr>
                  <th className="text-left py-2 px-2">Dia</th>
                  <th className="text-left py-2 px-2">Técnico</th>
                  <th className="text-right py-2 px-2">Km</th>
                  <th className="text-right py-2 px-2">Hrs ignição</th>
                  <th className="text-right py-2 px-2">Paradas</th>
                  <th className="text-right py-2 px-2">Almoço (min)</th>
                  <th className="text-right py-2 px-2">Ocioso (min)</th>
                  <th className="text-right py-2 px-2">OSs</th>
                  <th className="text-right py-2 px-2">Médio/OS</th>
                  <th className="text-right py-2 px-2">Aderência %</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b last:border-0">
                    <td className="py-2 px-2">{new Date(r.dia).toLocaleDateString("pt-BR")}</td>
                    <td className="py-2 px-2">{r.nome_tecnico ?? "—"}</td>
                    <td className="py-2 px-2 text-right">{Number(r.km_rodado).toFixed(1)}</td>
                    <td className="py-2 px-2 text-right">{Number(r.horas_ignicao).toFixed(1)}</td>
                    <td className="py-2 px-2 text-right">{r.paradas_qtd}</td>
                    <td className="py-2 px-2 text-right">{r.almoco_minutos}</td>
                    <td className="py-2 px-2 text-right">{r.ociosidade_minutos}</td>
                    <td className="py-2 px-2 text-right">{r.os_concluidas}</td>
                    <td className="py-2 px-2 text-right">{r.tempo_medio_os_min}</td>
                    <td className="py-2 px-2 text-right">{r.aderencia_rota_pct ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
