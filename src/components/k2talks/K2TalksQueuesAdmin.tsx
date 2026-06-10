import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { Loader2, Plus, Pencil, Trash2, Power, PowerOff, MessagesSquare, Headset, ShieldCheck } from "lucide-react";

interface Persona {
  id: string;
  name: string;
  tone: string | null;
}

interface Queue {
  key: string;
  name: string;
  description: string | null;
  persona_name: string;
  persona_role: string | null;
  persona_id: string | null;
  allowed_roles: string[];
  conversations_table: string;
  messages_table: string;
  send_function: string;
  route_path: string | null;
  icon: string | null;
  color: string | null;
  active: boolean;
  is_default: boolean;
}

const ROLE_OPTIONS = [
  "admin",
  "supervisor",
  "operador",
  "comercial",
  "financeiro",
  "tecnico",
  "atendimento",
];

const ICON_OPTIONS = ["MessagesSquare", "Headset", "ShieldCheck"];

const empty: Queue = {
  key: "",
  name: "",
  description: "",
  persona_name: "",
  persona_role: "",
  persona_id: null,
  allowed_roles: ["admin"],
  conversations_table: "k2cob_conversations",
  messages_table: "k2cob_messages",
  send_function: "k2cob-send-message",
  route_path: "",
  icon: "MessagesSquare",
  color: "#06b6d4",
  active: true,
  is_default: false,
};

export const K2TalksQueuesAdmin = () => {
  const [queues, setQueues] = useState<Queue[]>([]);
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Queue | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<Queue | null>(null);

  const load = async () => {
    setLoading(true);
    const [{ data: qs }, { data: ps }] = await Promise.all([
      supabase.from("k2talks_queues" as any).select("*").order("is_default", { ascending: false }).order("name"),
      supabase.from("k2talks_personas" as any).select("id, name, tone").order("name"),
    ]);
    setQueues(((qs as any) ?? []) as Queue[]);
    setPersonas(((ps as any) ?? []) as Persona[]);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const openNew = () => {
    setEditing({ ...empty });
    setIsNew(true);
  };

  const openEdit = (q: Queue) => {
    setEditing({ ...q, description: q.description ?? "", persona_role: q.persona_role ?? "", route_path: q.route_path ?? "" });
    setIsNew(false);
  };

  const toggleRole = (role: string) => {
    if (!editing) return;
    const has = editing.allowed_roles.includes(role);
    setEditing({
      ...editing,
      allowed_roles: has ? editing.allowed_roles.filter((r) => r !== role) : [...editing.allowed_roles, role],
    });
  };

  const save = async () => {
    if (!editing) return;
    if (!editing.key.trim() || !editing.name.trim() || !editing.persona_name.trim()) {
      toast.error("Preencha key, nome e persona");
      return;
    }
    if (!/^[a-z0-9_]+$/.test(editing.key)) {
      toast.error("Key deve ser minúscula, sem espaços (use _)");
      return;
    }
    setSaving(true);
    const payload = {
      key: editing.key.trim(),
      name: editing.name.trim(),
      description: editing.description || null,
      persona_name: editing.persona_name.trim(),
      persona_role: editing.persona_role || null,
      persona_id: editing.persona_id,
      allowed_roles: editing.allowed_roles,
      conversations_table: editing.conversations_table,
      messages_table: editing.messages_table,
      send_function: editing.send_function,
      route_path: editing.route_path || null,
      icon: editing.icon,
      color: editing.color,
      active: editing.active,
      is_default: editing.is_default,
    };

    const { error } = isNew
      ? await supabase.from("k2talks_queues" as any).insert(payload)
      : await supabase.from("k2talks_queues" as any).update(payload).eq("key", editing.key);

    setSaving(false);
    if (error) {
      toast.error("Erro ao salvar: " + error.message);
      return;
    }
    toast.success(isNew ? "Fila criada" : "Fila atualizada");
    setEditing(null);
    load();
  };

  const toggleActive = async (q: Queue) => {
    const { error } = await supabase
      .from("k2talks_queues" as any)
      .update({ active: !q.active })
      .eq("key", q.key);
    if (error) return toast.error(error.message);
    toast.success(q.active ? "Fila desativada" : "Fila ativada");
    load();
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    const { error } = await supabase.from("k2talks_queues" as any).delete().eq("key", deleting.key);
    if (error) {
      toast.error("Erro ao excluir: " + error.message);
    } else {
      toast.success("Fila excluída");
    }
    setDeleting(null);
    load();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin mr-2" /> Carregando filas...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Administração de Filas</h2>
          <p className="text-xs text-muted-foreground">
            Crie, edite, ative/desative ou exclua filas K2Talks.
          </p>
        </div>
        <Button onClick={openNew} className="gap-2">
          <Plus className="h-4 w-4" /> Nova fila
        </Button>
      </div>

      <div className="grid gap-3">
        {queues.map((q) => (
          <Card
            key={q.key}
            className="p-4 border-slate-800 bg-slate-900/40 flex items-center justify-between gap-4"
            style={{ borderLeftColor: q.color || "#06b6d4", borderLeftWidth: 3 }}
          >
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold">{q.name}</span>
                <Badge variant="outline" className="text-[10px] font-mono">{q.key}</Badge>
                {q.is_default && <Badge className="text-[10px]">default</Badge>}
                {!q.active && <Badge variant="destructive" className="text-[10px]">inativa</Badge>}
              </div>
              <p className="text-xs text-muted-foreground mt-1 line-clamp-1">{q.description || "—"}</p>
              <div className="text-[11px] text-muted-foreground mt-1 flex gap-3 flex-wrap">
                <span>Persona: <span className="text-slate-300">{q.persona_name}</span></span>
                <span>Roles: <span className="text-slate-300">{q.allowed_roles.join(", ")}</span></span>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <Button size="sm" variant="ghost" onClick={() => toggleActive(q)} title={q.active ? "Desativar" : "Ativar"}>
                {q.active ? <PowerOff className="h-4 w-4" /> : <Power className="h-4 w-4 text-emerald-400" />}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => openEdit(q)}>
                <Pencil className="h-4 w-4" />
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setDeleting(q)} className="text-red-400 hover:text-red-300">
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          </Card>
        ))}
      </div>

      {/* Edit/Create Dialog */}
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{isNew ? "Nova fila" : `Editar: ${editing?.name}`}</DialogTitle>
          </DialogHeader>
          {editing && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Key (identificador)</Label>
                  <Input
                    value={editing.key}
                    onChange={(e) => setEditing({ ...editing, key: e.target.value })}
                    placeholder="ex: comercial"
                    disabled={!isNew}
                    className="font-mono text-sm"
                  />
                </div>
                <div>
                  <Label>Nome</Label>
                  <Input
                    value={editing.name}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    placeholder="ex: Comercial"
                  />
                </div>
              </div>

              <div>
                <Label>Descrição</Label>
                <Textarea
                  value={editing.description ?? ""}
                  onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                  rows={2}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Persona vinculada</Label>
                  <Select
                    value={editing.persona_id ?? "__none"}
                    onValueChange={(v) => {
                      const id = v === "__none" ? null : v;
                      const p = personas.find((x) => x.id === id);
                      setEditing({
                        ...editing,
                        persona_id: id,
                        persona_name: p?.name || editing.persona_name,
                        persona_role: p?.tone || editing.persona_role,
                      });
                    }}
                  >
                    <SelectTrigger><SelectValue placeholder="—" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none">Nenhuma (manual)</SelectItem>
                      {personas.map((p) => (
                        <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Nome persona (legado)</Label>
                  <Input
                    value={editing.persona_name}
                    onChange={(e) => setEditing({ ...editing, persona_name: e.target.value })}
                  />
                </div>
              </div>

              <div>
                <Label>Roles permitidos</Label>
                <div className="flex flex-wrap gap-2 mt-2">
                  {ROLE_OPTIONS.map((r) => (
                    <Badge
                      key={r}
                      variant={editing.allowed_roles.includes(r) ? "default" : "outline"}
                      onClick={() => toggleRole(r)}
                      className="cursor-pointer"
                    >
                      {r}
                    </Badge>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <Label>Ícone</Label>
                  <Select value={editing.icon ?? "MessagesSquare"} onValueChange={(v) => setEditing({ ...editing, icon: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ICON_OPTIONS.map((i) => <SelectItem key={i} value={i}>{i}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Cor</Label>
                  <Input
                    type="color"
                    value={editing.color ?? "#06b6d4"}
                    onChange={(e) => setEditing({ ...editing, color: e.target.value })}
                    className="h-10 p-1"
                  />
                </div>
                <div>
                  <Label>Route path</Label>
                  <Input
                    value={editing.route_path ?? ""}
                    onChange={(e) => setEditing({ ...editing, route_path: e.target.value })}
                    placeholder="/k2cob"
                  />
                </div>
              </div>

              <div className="border-t border-slate-800 pt-3">
                <p className="text-xs text-muted-foreground mb-2">⚙️ Avançado — backend bindings</p>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <Label className="text-xs">Conversations table</Label>
                    <Input
                      value={editing.conversations_table}
                      onChange={(e) => setEditing({ ...editing, conversations_table: e.target.value })}
                      className="font-mono text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Messages table</Label>
                    <Input
                      value={editing.messages_table}
                      onChange={(e) => setEditing({ ...editing, messages_table: e.target.value })}
                      className="font-mono text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Send function</Label>
                    <Input
                      value={editing.send_function}
                      onChange={(e) => setEditing({ ...editing, send_function: e.target.value })}
                      className="font-mono text-xs"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-6 pt-2">
                <div className="flex items-center gap-2">
                  <Switch checked={editing.active} onCheckedChange={(v) => setEditing({ ...editing, active: v })} />
                  <Label>Ativa</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch checked={editing.is_default} onCheckedChange={(v) => setEditing({ ...editing, is_default: v })} />
                  <Label>Default</Label>
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditing(null)}>Cancelar</Button>
            <Button onClick={save} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir fila "{deleting?.name}"?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação remove a fila e seus agentes vinculados. As conversas/mensagens
              nas tabelas próprias <strong>não</strong> são afetadas. Não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-red-600 hover:bg-red-700">
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
