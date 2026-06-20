import { Card, CardContent } from "@/components/ui/card";
import { Map } from "lucide-react";

export default function TorreMapaFrota() {
  return (
    <Card>
      <CardContent className="p-10 flex flex-col items-center gap-3 text-center">
        <Map className="h-10 w-10 text-cyan-400" />
        <h3 className="text-base font-semibold">Mapa de frota em tempo real</h3>
        <p className="text-sm text-muted-foreground max-w-md">
          Esta visualização entra no ar logo após a primeira sincronização com a API do Mobiltracker.
          Vamos plotar a última posição GPS de cada veículo cadastrado e o estado da ignição.
        </p>
      </CardContent>
    </Card>
  );
}
