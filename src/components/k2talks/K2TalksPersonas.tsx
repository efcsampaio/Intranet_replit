import { useEffect, useState } from "react";
import {
  Bot,
  Plus,
  Pencil,
  Trash2,
  Save,
  X,
  Loader2,
  Link2,
  Sparkles,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface Persona {
  id: string;
  name: string;
  description: string | null;
  tone: string | null;
  instructions: string;
  model: string;
  temperature: number;
  active: boolean;
}

interface Queue {
  key: string;
  name: string;
  persona_id: string | null;
  persona_name: string;
}

const MODEL_OPTIONS = [
  { value: "google/gemini-2.5-flash", label: "Gemini 2.5 Flash (rápido, padrão)" },
  { value: "google/gemini-2.5-pro", label: "Gemini 2.5 Pro (mais inteligente)" },
  { value: "openai/gpt-5-mini", label: "GPT-5 Mini (econômico)" },
  { value: "openai/gpt-5", label: "GPT-5 (premium)" },
];

const EMPTY: Persona = {
  id: "",
  name: "",
  description: "",
  tone: "",
  instructions: "",
  model: "google/gemini-2.5-flash",
  temperature: 0.6,
  active: true,
};

export function K2TalksPersonas() {
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [queues, setQueues] = useState<Queue[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Persona | null>(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    const [pRes, qRes] = await Promise.all([
      supabase.from("k2talks_personas" as any).select("*").order("name"),
      supabase
        .from("k2talks_queues" as any)
        .select("key,name,persona_id,persona_name")
        .order("name"),
    ]);
    setPersonas(((pRes.data as any) ?? []) as Persona[]);
    setQueues(((qRes.data as any) ?? []) as Queue[]);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const save = async () => {
    if (!editing) return;
    if (!editing.name.trim() || !editing.instructions.trim()) {
      toast.error("Nome e instruções são obrigatórios.");
      return;
    }
    setSaving(true);
    const payload = {
      name: editing.name.trim(),
      description: editing.description || null,
      tone: editing.tone || null,
      instructions: editing.instructions,
      model: editing.model,
      temperature: editing.temperature,
      active: editing.active,
    };
    const { error } = editing.id
      ? await supabase.from("k2talks_personas" as any).update(payload).eq("id", editing.id)
      : await supabase.from("k2talks_personas" as any).insert(payload);
    setSaving(false);
    if (error) {
      toast.error("Erro ao salvar: " + error.message);
      return;
    }
    toast.success("Persona salva.");
    setEditing(null);
    load();
  };

  const remove = async (p: Persona) => {
    if (!confirm(`Remover persona "${p.name}"? Filas vinculadas voltam ao padrão.`)) return;
    const { error } = await supabase.from("k2talks_personas" as any).delete().eq("id", p.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Persona removida.");
    load();
  };

  const assignPersona = async (queueKey: string, personaId: string | null) => {
    const { error } = await supabase
      .from("k2talks_queues" as any)
      .update({ persona_id: personaId })
      .eq("key", queueKey);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Fila atualizada.");
    load();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin mr-2" />
        Carregando personas...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-cyan-400" />
            Personas IA
          </h2>
          <p className="text-xs text-muted-foreground">
            Defina personalidades reutilizáveis e vincule a cada fila. O bot usa o tom, modelo e
            instruções da persona vinculada à fila.
          </p>
        </div>
        <Button onClick={() => setEditing({ ...EMPTY })} size="sm" className="gap-2">
          <Plus className="h-4 w-4" />
          Nova persona
        </Button>
      </div>

      <Card className="p-4 bg-slate-900/40 border-slate-800">
        <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
          <Link2 className="h-4 w-4 text-cyan-400" />
          Vínculo fila → persona
        </h3>
        <div className="grid gap-2 md:grid-cols-2">
          {queues.map((q) => {
            const linked = personas.find((p) => p.id === q.persona_id);
            return (
              <div
                key={q.key}
                className="flex items-center justify-between gap-3 p-2.5 rounded-lg border border-slate-800 bg-slate-950/40"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">{q.name}</div>
                  <div className="text-[11px] text-muted-foreground">
                    Atual: {linked?.name || q.persona_name || "—"}
                  </div>
                </div>
                <Select
                  value={q.persona_id ?? "none"}
                  onValueChange={(v) => assignPersona(q.key, v === "none" ? null : v)}
                >
                  <SelectTrigger className="w-[180px] h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">— sem persona —</SelectItem>
                    {personas
                      .filter((p) => p.active)
                      .map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            );
          })}
        </div>
      </Card>

      <div className="grid gap-3 md:grid-cols-2">
        {personas.length === 0 ? (
          <Card className="p-8 text-center text-muted-foreground col-span-full">
            Nenhuma persona cadastrada.
          </Card>
        ) : (
          personas.map((p) => {
            const queuesUsing = queues.filter((q) => q.persona_id === p.id);
            return (
              <Card
                key={p.id}
                className="p-4 bg-slate-900/40 border-slate-800 hover:border-cyan-500/30 transition-colors"
              >
                <div className="flex items-start justify-between gap-3 mb-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Bot className="h-4 w-4 text-cyan-400" />
                      <h4 className="text-sm font-semibold">{p.name}</h4>
                      {!p.active && (
                        <Badge variant="secondary" className="text-[9px]">
                          inativa
                        </Badge>
                      )}
                    </div>
                    {p.description && (
                      <p className="text-[11px] text-muted-foreground mt-0.5">{p.description}</p>
                    )}
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <Button size="icon" variant="ghost" onClick={() => setEditing({ ...p })}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => remove(p)}
                      className="text-destructive hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-[10px] mb-2">
                  <div className="rounded bg-slate-950/60 px-2 py-1">
                    <div className="text-muted-foreground">Modelo</div>
                    <div className="font-medium truncate">{p.model.split("/")[1] || p.model}</div>
                  </div>
                  <div className="rounded bg-slate-950/60 px-2 py-1">
                    <div className="text-muted-foreground">Temp.</div>
                    <div className="font-medium">{p.temperature}</div>
                  </div>
                  <div className="rounded bg-slate-950/60 px-2 py-1">
                    <div className="text-muted-foreground">Filas</div>
                    <div className="font-medium">{queuesUsing.length}</div>
                  </div>
                </div>

                {p.tone && (
                  <p className="text-[11px] text-slate-400 mb-2">
                    <span className="text-muted-foreground">Tom:</span> {p.tone}
                  </p>
                )}

                <p className="text-[11px] text-slate-500 line-clamp-3">{p.instructions}</p>

                {queuesUsing.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-slate-800 flex flex-wrap gap-1">
                    {queuesUsing.map((q) => (
                      <Badge key={q.key} variant="outline" className="text-[9px]">
                        {q.name}
                      </Badge>
                    ))}
                  </div>
                )}
              </Card>
            );
          })
        )}
      </div>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Bot className="h-5 w-5 text-cyan-400" />
              {editing?.id ? "Editar persona" : "Nova persona"}
            </DialogTitle>
          </DialogHeader>

          {editing && (
            <div className="space-y-4 py-2">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs">Nome *</Label>
                  <Input
                    value={editing.name}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    placeholder="Isabela, Elis, Bruno..."
                  />
                </div>
                <div>
                  <Label className="text-xs">Tom</Label>
                  <Input
                    value={editing.tone || ""}
                    onChange={(e) => setEditing({ ...editing, tone: e.target.value })}
                    placeholder="Cordial, objetiva..."
                  />
                </div>
              </div>

              <div>
                <Label className="text-xs">Descrição curta</Label>
                <Input
                  value={editing.description || ""}
                  onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                  placeholder="Para que essa persona serve?"
                />
              </div>

              <div>
                <Label className="text-xs">Instruções (system prompt) *</Label>
                <Textarea
                  value={editing.instructions}
                  onChange={(e) => setEditing({ ...editing, instructions: e.target.value })}
                  rows={8}
                  className="font-mono text-xs"
                  placeholder="Você é... Sua função é... Nunca faça..."
                />
                <p className="text-[10px] text-muted-foreground mt-1">
                  Contexto operacional (calendário, dados do cliente, regras de negócio) é
                  injetado automaticamente pelo bot — não precisa repetir aqui.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <Label className="text-xs">Modelo</Label>
                  <Select
                    value={editing.model}
                    onValueChange={(v) => setEditing({ ...editing, model: v })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {MODEL_OPTIONS.map((m) => (
                        <SelectItem key={m.value} value={m.value}>
                          {m.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs">Temperatura</Label>
                  <Input
                    type="number"
                    min={0}
                    max={2}
                    step={0.1}
                    value={editing.temperature}
                    onChange={(e) =>
                      setEditing({ ...editing, temperature: parseFloat(e.target.value) || 0 })
                    }
                  />
                </div>
              </div>

              <div className="flex items-center justify-between p-3 rounded-lg border border-slate-800 bg-slate-950/40">
                <div>
                  <Label className="text-sm">Ativa</Label>
                  <p className="text-[10px] text-muted-foreground">
                    Personas inativas não aparecem na seleção das filas.
                  </p>
                </div>
                <Switch
                  checked={editing.active}
                  onCheckedChange={(c) => setEditing({ ...editing, active: c })}
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              <X className="h-4 w-4 mr-1" /> Cancelar
            </Button>
            <Button onClick={save} disabled={saving} className="gap-2">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
