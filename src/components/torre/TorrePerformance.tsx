import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Loader2, Sparkles } from "lucide-react";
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

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from("torre_performance_diaria" as any)
        .select("*")
        .order("dia", { ascending: false })
        .limit(200);
      setRows((data as any) ?? []);
      setLoading(false);
    })();
  }, []);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Performance diária (últimos 200 registros)</CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="py-8 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground py-8 text-center">
            Sem dados ainda. A consolidação diária é gerada após a primeira sincronização Mobiltracker + IXC.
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
