// Painel de filtros — estrutura extensível.
// Novos filtros: adicionar uma linha em FILTERS abaixo.
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Filter, RotateCcw } from "lucide-react";

export interface RadarFilterState {
  cidade: string;
  bairro: string;
  nap: string;
  cobertura: boolean;
  portas_livres_min: number;
  disponibilidade: boolean;
  lead_score_min: number;
  clientes_ativos: boolean;
  clientes_cancelados: boolean;
  campanha_status: "todas" | "ativa" | "pausada" | "encerrada";
  raio_m: number;
  // NAP First
  ocupacao_min: number;
  ocupacao_max: number;
  score_min: number;
  somente_com_capacidade: boolean;
  multiplicador: number;
  layer_naps: boolean;
  layer_cobertura: boolean;
  layer_heatmap: boolean;
  layer_leads: boolean;
}

export const DEFAULT_FILTERS: RadarFilterState = {
  cidade: "",
  bairro: "",
  nap: "",
  cobertura: true,
  portas_livres_min: 0,
  disponibilidade: false,
  lead_score_min: 50,
  clientes_ativos: false,
  clientes_cancelados: false,
  campanha_status: "todas",
  raio_m: 300,
  ocupacao_min: 0,
  ocupacao_max: 100,
  score_min: 0,
  somente_com_capacidade: true,
  multiplicador: 4,
  layer_naps: true,
  layer_cobertura: true,
  layer_heatmap: false,
  layer_leads: false,
};

interface Props {
  value: RadarFilterState;
  onChange: (next: RadarFilterState) => void;
}

export function RadarFilters({ value, onChange }: Props) {
  const set = <K extends keyof RadarFilterState>(k: K, v: RadarFilterState[K]) =>
    onChange({ ...value, [k]: v });

  return (
    <Card className="bg-slate-900/70 border-white/10 backdrop-blur p-3 space-y-3 h-full overflow-auto">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-slate-200 text-xs font-semibold uppercase tracking-wider">
          <Filter className="h-3.5 w-3.5" /> Filtros
        </div>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-slate-400 hover:text-slate-200"
          onClick={() => onChange(DEFAULT_FILTERS)}
        >
          <RotateCcw className="h-3 w-3 mr-1" /> Limpar
        </Button>
      </div>

      <div className="space-y-2">
        <FilterField label="Cidade">
          <Input value={value.cidade} onChange={(e) => set("cidade", e.target.value)}
            placeholder="Todas" className="h-8 bg-slate-950/60 border-white/10 text-xs" />
        </FilterField>

        <FilterField label="Bairro">
          <Input value={value.bairro} onChange={(e) => set("bairro", e.target.value)}
            placeholder="Todos" className="h-8 bg-slate-950/60 border-white/10 text-xs" />
        </FilterField>

        <FilterField label="NAP">
          <Input value={value.nap} onChange={(e) => set("nap", e.target.value)}
            placeholder="ex.: NAP-028" className="h-8 bg-slate-950/60 border-white/10 text-xs" />
        </FilterField>

        <FilterToggle label="Somente com cobertura" checked={value.cobertura}
          onChange={(v) => set("cobertura", v)} />

        <FilterField label={`Portas livres ≥ ${value.portas_livres_min}`}>
          <Slider value={[value.portas_livres_min]} min={0} max={16} step={1}
            onValueChange={([v]) => set("portas_livres_min", v)} />
        </FilterField>

        <FilterToggle label="Somente disponibilidade" checked={value.disponibilidade}
          onChange={(v) => set("disponibilidade", v)} />

        <FilterField label={`Lead score mínimo: ${value.lead_score_min}`}>
          <Slider value={[value.lead_score_min]} min={0} max={100} step={5}
            onValueChange={([v]) => set("lead_score_min", v)} />
        </FilterField>

        <FilterToggle label="Clientes ativos" checked={value.clientes_ativos}
          onChange={(v) => set("clientes_ativos", v)} />
        <FilterToggle label="Clientes cancelados" checked={value.clientes_cancelados}
          onChange={(v) => set("clientes_cancelados", v)} />

        <FilterField label={`Raio da NAP: ${value.raio_m} m`}>
          <Slider value={[value.raio_m]} min={100} max={1000} step={50}
            onValueChange={([v]) => set("raio_m", v)} />
        </FilterField>

        <div className="pt-2 mt-2 border-t border-white/5" />
        <div className="text-[10px] uppercase tracking-widest text-cyan-300/80 font-semibold">NAP First</div>

        <FilterField label={`Ocupação: ${value.ocupacao_min}%–${value.ocupacao_max}%`}>
          <Slider value={[value.ocupacao_min, value.ocupacao_max]} min={0} max={100} step={5}
            onValueChange={(v) => { set("ocupacao_min", v[0]); set("ocupacao_max", v[1]); }} />
        </FilterField>

        <FilterField label={`Score mínimo: ${value.score_min}`}>
          <Slider value={[value.score_min]} min={0} max={100} step={5}
            onValueChange={([v]) => set("score_min", v)} />
        </FilterField>

        <FilterToggle label="Somente NAPs com capacidade" checked={value.somente_com_capacidade}
          onChange={(v) => set("somente_com_capacidade", v)} />

        <FilterField label={`Multiplicador: ${value.multiplicador}x`}>
          <Slider value={[value.multiplicador]} min={1} max={10} step={1}
            onValueChange={([v]) => set("multiplicador", v)} />
        </FilterField>

        <div className="pt-2 mt-2 border-t border-white/5" />
        <div className="text-[10px] uppercase tracking-widest text-cyan-300/80 font-semibold">Camadas</div>
        <FilterToggle label="NAPs" checked={value.layer_naps} onChange={(v) => set("layer_naps", v)} />
        <FilterToggle label="Área de influência" checked={value.layer_cobertura} onChange={(v) => set("layer_cobertura", v)} />
        <FilterToggle label="Heatmap de oportunidade" checked={value.layer_heatmap} onChange={(v) => set("layer_heatmap", v)} />
        <FilterToggle label="Leads elegíveis" checked={value.layer_leads} onChange={(v) => set("layer_leads", v)} />
      </div>

      <div className="pt-2 border-t border-white/5 text-[10px] text-slate-500">
        NAP First — a infraestrutura orienta a prospecção.
      </div>
    </Card>
  );
}

function FilterField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-[10px] uppercase tracking-wider text-slate-400">{label}</Label>
      {children}
    </div>
  );
}

function FilterToggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between py-1">
      <Label className="text-xs text-slate-300 cursor-pointer">{label}</Label>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
