// Painel flutuante de camadas do mapa. Genérico para qualquer Radar do Atlas.
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Layers } from "lucide-react";

export interface LayerOption {
  id: string;
  label: string;
  color: string;
  enabled: boolean;
}

interface Props {
  layers: LayerOption[];
  onToggle: (id: string, enabled: boolean) => void;
  className?: string;
}

export function MapLayerToggle({ layers, onToggle, className }: Props) {
  return (
    <Card className={`bg-slate-900/85 border-white/10 backdrop-blur p-3 space-y-2 shadow-xl ${className ?? ""}`}>
      <div className="flex items-center gap-2 text-slate-200 text-xs font-semibold uppercase tracking-wider">
        <Layers className="h-3.5 w-3.5" /> Camadas
      </div>
      <div className="space-y-1.5">
        {layers.map((l) => (
          <div key={l.id} className="flex items-center justify-between gap-3 py-0.5">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-block h-2.5 w-2.5 rounded-full shrink-0" style={{ background: l.color }} />
              <Label htmlFor={`layer-${l.id}`} className="text-xs cursor-pointer text-slate-300">
                {l.label}
              </Label>
            </div>
            <Switch
              id={`layer-${l.id}`}
              checked={l.enabled}
              onCheckedChange={(v) => onToggle(l.id, v)}
            />
          </div>
        ))}
      </div>
    </Card>
  );
}
