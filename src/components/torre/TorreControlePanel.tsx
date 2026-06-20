import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import TorreVisaoGeral from "./TorreVisaoGeral";
import TorreMapaFrota from "./TorreMapaFrota";
import TorreMapeamentoAdmin from "./TorreMapeamentoAdmin";
import TorrePerformance from "./TorrePerformance";

export default function TorreControlePanel() {
  return (
    <Tabs defaultValue="visao" className="w-full">
      <TabsList>
        <TabsTrigger value="visao">Visão Geral</TabsTrigger>
        <TabsTrigger value="mapa">Mapa de Frota</TabsTrigger>
        <TabsTrigger value="performance">Performance</TabsTrigger>
        <TabsTrigger value="mapeamento">Mapeamento</TabsTrigger>
      </TabsList>
      <TabsContent value="visao" className="mt-4"><TorreVisaoGeral /></TabsContent>
      <TabsContent value="mapa" className="mt-4"><TorreMapaFrota /></TabsContent>
      <TabsContent value="performance" className="mt-4"><TorrePerformance /></TabsContent>
      <TabsContent value="mapeamento" className="mt-4"><TorreMapeamentoAdmin /></TabsContent>
    </Tabs>
  );
}
