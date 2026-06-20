import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useProfiles } from "@/hooks/useProfiles";
import { Loader2, Plus, Trash2, Pencil, Check, X } from "lucide-react";

type Mapeamento = {
  id: string;
  vehicle_id: string;
  placa: string | null;
  nome_tecnico: string;
  ixc_funcionario_id: string | null;
  user_id: string | null;
  ativo: boolean;
  observacoes: string | null;
};

const empty = {
  vehicle_id: "",
  placa: "",
  nome_tecnico: "",
  ixc_funcionario_id: "",
  user_id: "",
  ativo: true,
  observacoes: "",
};

export default function TorreMapeamentoAdmin() {
  const { toast } = useToast();
  const { data: profiles } = useProfiles();
  const [rows, setRows] = useState<Mapeamento[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(empty);
  const [editingId, setEditingId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("torre_veiculos_mapeamento" as any)
      .select("*")
      .order("nome_tecnico");
    if (error) toast({ title: "Erro ao carregar", description: error.message, variant: "destructive" });
    setRows((data as any) ?? []);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const reset = () => { setForm(empty); setEditingId(null); };

  const save = async () => {
    if (!form.vehicle_id.trim() || !form.nome_tecnico.trim()) {
      toast({ title: "Preencha veículo e técnico", variant: "destructive" });
      return;
    }
    setSaving(true);
    const payload = {
      vehicle_id: form.vehicle_id.trim(),
      placa: form.placa.trim() || null,
      nome_tecnico: form.nome_tecnico.trim(),
      ixc_funcionario_id: form.ixc_funcionario_id.trim() || null,
      user_id: form.user_id || null,
      ativo: form.ativo,
      observacoes: form.observacoes.trim() || null,
    };
    const { error } = editingId
      ? await supabase.from("torre_veiculos_mapeamento" as any).update(payload).eq("id", editingId)
      : await supabase.from("torre_veiculos_mapeamento" as any).insert(payload);
    setSaving(false);
    if (error) {
      toast({ title: "Erro ao salvar", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: editingId ? "Mapeamento atualizado" : "Mapeamento criado" });
    reset();
    load();
  };

  const remove = async (id: string) => {
    if (!confirm("Remover este mapeamento?")) return;
    const { error } = await supabase.from("torre_veiculos_mapeamento" as any).delete().eq("id", id);
    if (error) return toast({ title: "Erro", description: error.message, variant: "destructive" });
    toast({ title: "Removido" });
    load();
  };

  const edit = (r: Mapeamento) => {
    setEditingId(r.id);
    setForm({
      vehicle_id: r.vehicle_id,
      placa: r.placa ?? "",
      nome_tecnico: r.nome_tecnico,
      ixc_funcionario_id: r.ixc_funcionario_id ?? "",
      user_id: r.user_id ?? "",
      ativo: r.ativo,
      observacoes: r.observacoes ?? "",
    });
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {editingId ? "Editar mapeamento" : "Novo mapeamento"}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <Label>ID veículo (Mobiltracker) *</Label>
            <Input value={form.vehicle_id} onChange={(e) => setForm({ ...form, vehicle_id: e.target.value })} placeholder="ex: 12345" />
          </div>
          <div>
            <Label>Placa</Label>
            <Input value={form.placa} onChange={(e) => setForm({ ...form, placa: e.target.value.toUpperCase() })} placeholder="ABC1D23" />
          </div>
          <div>
            <Label>Nome do técnico *</Label>
            <Input value={form.nome_tecnico} onChange={(e) => setForm({ ...form, nome_tecnico: e.target.value })} />
          </div>
          <div>
            <Label>ID funcionário no IXC</Label>
            <Input value={form.ixc_funcionario_id} onChange={(e) => setForm({ ...form, ixc_funcionario_id: e.target.value })} />
          </div>
          <div>
            <Label>Usuário da intranet</Label>
            <Select value={form.user_id || "none"} onValueChange={(v) => setForm({ ...form, user_id: v === "none" ? "" : v })}>
              <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">— sem vínculo —</SelectItem>
                {(profiles ?? []).map((p: any) => (
                  <SelectItem key={p.id} value={p.id}>{p.full_name || p.email}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-end gap-3">
            <div className="flex items-center gap-2">
              <Switch checked={form.ativo} onCheckedChange={(v) => setForm({ ...form, ativo: v })} id="ativo" />
              <Label htmlFor="ativo">Ativo</Label>
            </div>
          </div>
          <div className="md:col-span-2">
            <Label>Observações</Label>
            <Input value={form.observacoes} onChange={(e) => setForm({ ...form, observacoes: e.target.value })} />
          </div>
          <div className="md:col-span-2 flex gap-2 justify-end">
            {editingId && (
              <Button variant="ghost" onClick={reset}><X className="h-4 w-4 mr-1" />Cancelar</Button>
            )}
            <Button onClick={save} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : editingId ? <Check className="h-4 w-4 mr-1" /> : <Plus className="h-4 w-4 mr-1" />}
              {editingId ? "Salvar" : "Adicionar"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Mapeamentos cadastrados ({rows.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-8 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">Nenhum veículo mapeado ainda.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs uppercase text-muted-foreground border-b">
                  <tr>
                    <th className="text-left py-2 px-2">Veículo</th>
                    <th className="text-left py-2 px-2">Placa</th>
                    <th className="text-left py-2 px-2">Técnico</th>
                    <th className="text-left py-2 px-2">IXC</th>
                    <th className="text-left py-2 px-2">Usuário</th>
                    <th className="text-left py-2 px-2">Ativo</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const profile = (profiles ?? []).find((p: any) => p.id === r.user_id);
                    return (
                      <tr key={r.id} className="border-b last:border-0">
                        <td className="py-2 px-2 font-mono text-xs">{r.vehicle_id}</td>
                        <td className="py-2 px-2">{r.placa ?? "—"}</td>
                        <td className="py-2 px-2">{r.nome_tecnico}</td>
                        <td className="py-2 px-2">{r.ixc_funcionario_id ?? "—"}</td>
                        <td className="py-2 px-2 text-xs text-muted-foreground">{profile ? (profile as any).full_name || (profile as any).email : "—"}</td>
                        <td className="py-2 px-2">
                          <span className={`text-xs px-2 py-0.5 rounded ${r.ativo ? "bg-emerald-500/15 text-emerald-400" : "bg-zinc-500/15 text-zinc-400"}`}>
                            {r.ativo ? "sim" : "não"}
                          </span>
                        </td>
                        <td className="py-2 px-2 text-right whitespace-nowrap">
                          <Button size="sm" variant="ghost" onClick={() => edit(r)}><Pencil className="h-3.5 w-3.5" /></Button>
                          <Button size="sm" variant="ghost" onClick={() => remove(r.id)}><Trash2 className="h-3.5 w-3.5 text-red-400" /></Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
