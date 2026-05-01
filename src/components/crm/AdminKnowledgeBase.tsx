import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Search, BookOpen, Power } from "lucide-react";

const CATEGORIES = [
  "Planos e Preços",
  "Cobertura",
  "Diferenciais Técnicos",
  "Suporte e SLA",
  "Objeções",
  "Processo Comercial",
  "FAQ Geral",
] as const;

type KBEntry = {
  id: string;
  category: string | null;
  title: string | null;
  content: string;
  active: boolean;
  source: string;
  updated_at: string;
};

const emptyEntry = {
  id: "",
  category: CATEGORIES[0] as string,
  title: "",
  content: "",
  active: true,
};

export const AdminKnowledgeBase = () => {
  const [entries, setEntries] = useState<KBEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filterCategory, setFilterCategory] = useState<string>("all");
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<typeof emptyEntry>(emptyEntry);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("whatsapp_knowledge_base")
      .select("id, category, title, content, active, source, updated_at")
      .order("updated_at", { ascending: false });
    if (error) {
      toast.error("Erro ao carregar base: " + error.message);
    } else {
      setEntries(data ?? []);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (filterCategory !== "all" && e.category !== filterCategory) return false;
      if (filterStatus === "active" && !e.active) return false;
      if (filterStatus === "inactive" && e.active) return false;
      if (!s) return true;
      return (
        (e.title ?? "").toLowerCase().includes(s) ||
        (e.content ?? "").toLowerCase().includes(s) ||
        (e.category ?? "").toLowerCase().includes(s)
      );
    });
  }, [entries, search, filterCategory, filterStatus]);

  const stats = useMemo(() => {
    const total = entries.length;
    const active = entries.filter((e) => e.active).length;
    const byCat = entries.reduce<Record<string, number>>((acc, e) => {
      const k = e.category ?? "Sem categoria";
      acc[k] = (acc[k] ?? 0) + 1;
      return acc;
    }, {});
    return { total, active, byCat };
  }, [entries]);

  const openNew = () => {
    setEditing(emptyEntry);
    setDialogOpen(true);
  };

  const openEdit = (entry: KBEntry) => {
    setEditing({
      id: entry.id,
      category: entry.category ?? CATEGORIES[0],
      title: entry.title ?? "",
      content: entry.content,
      active: entry.active,
    });
    setDialogOpen(true);
  };

  const save = async () => {
    if (!editing.content.trim()) {
      toast.error("O conteúdo é obrigatório.");
      return;
    }
    if (!editing.title.trim()) {
      toast.error("O título é obrigatório.");
      return;
    }
    setSaving(true);
    const payload = {
      category: editing.category,
      title: editing.title.trim(),
      content: editing.content.trim(),
      active: editing.active,
      source: "admin",
      updated_at: new Date().toISOString(),
    };

    let error;
    if (editing.id) {
      ({ error } = await supabase
        .from("whatsapp_knowledge_base")
        .update(payload)
        .eq("id", editing.id));
    } else {
      ({ error } = await supabase.from("whatsapp_knowledge_base").insert(payload));
    }

    setSaving(false);
    if (error) {
      toast.error("Erro ao salvar: " + error.message);
    } else {
      toast.success(editing.id ? "Conhecimento atualizado!" : "Conhecimento adicionado!");
      setDialogOpen(false);
      load();
    }
  };

  const toggleActive = async (entry: KBEntry) => {
    const { error } = await supabase
      .from("whatsapp_knowledge_base")
      .update({ active: !entry.active, updated_at: new Date().toISOString() })
      .eq("id", entry.id);
    if (error) {
      toast.error("Erro: " + error.message);
    } else {
      toast.success(!entry.active ? "Ativado" : "Desativado");
      load();
    }
  };

  const remove = async (entry: KBEntry) => {
    if (!confirm(`Excluir "${entry.title}"? Esta ação não pode ser desfeita.`)) return;
    const { error } = await supabase
      .from("whatsapp_knowledge_base")
      .delete()
      .eq("id", entry.id);
    if (error) {
      toast.error("Erro: " + error.message);
    } else {
      toast.success("Excluído");
      load();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <BookOpen className="w-6 h-6 text-primary" />
            Base de Conhecimento da Cecília
          </h2>
          <p className="text-muted-foreground text-sm mt-1">
            Estes textos são consultados pela IA quando ela responde no WhatsApp. Quanto mais
            específico e atualizado, melhores as respostas.
          </p>
        </div>
        <Button onClick={openNew} className="gap-2">
          <Plus className="w-4 h-4" /> Novo conhecimento
        </Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-muted-foreground">Total</div>
            <div className="text-2xl font-bold">{stats.total}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-muted-foreground">Ativos</div>
            <div className="text-2xl font-bold text-emerald-500">{stats.active}</div>
          </CardContent>
        </Card>
        <Card className="col-span-2">
          <CardContent className="p-4">
            <div className="text-xs text-muted-foreground mb-2">Por categoria</div>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(stats.byCat).map(([k, v]) => (
                <Badge key={k} variant="secondary" className="text-xs">
                  {k}: {v}
                </Badge>
              ))}
              {!Object.keys(stats.byCat).length && (
                <span className="text-xs text-muted-foreground">Nenhum item ainda.</span>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filtros */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Buscar por título, conteúdo ou categoria..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select value={filterCategory} onValueChange={setFilterCategory}>
          <SelectTrigger className="md:w-[220px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas as categorias</SelectItem>
            {CATEGORIES.map((c) => (
              <SelectItem key={c} value={c}>{c}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filterStatus} onValueChange={setFilterStatus}>
          <SelectTrigger className="md:w-[160px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos</SelectItem>
            <SelectItem value="active">Ativos</SelectItem>
            <SelectItem value="inactive">Inativos</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Lista */}
      <div className="space-y-3">
        {loading ? (
          <Card><CardContent className="p-6 text-center text-muted-foreground">Carregando…</CardContent></Card>
        ) : filtered.length === 0 ? (
          <Card>
            <CardContent className="p-10 text-center text-muted-foreground">
              <BookOpen className="w-10 h-10 mx-auto mb-3 opacity-30" />
              Nenhum conhecimento cadastrado{search || filterCategory !== "all" ? " com esses filtros" : ""}.
              <div className="mt-4">
                <Button onClick={openNew} variant="outline" className="gap-2">
                  <Plus className="w-4 h-4" /> Adicionar primeiro
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : (
          filtered.map((e) => (
            <Card key={e.id} className={!e.active ? "opacity-60" : ""}>
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <Badge variant="outline" className="text-xs">{e.category ?? "Sem categoria"}</Badge>
                      {!e.active && <Badge variant="secondary" className="text-xs">Inativo</Badge>}
                      <span className="text-xs text-muted-foreground">
                        atualizado em {new Date(e.updated_at).toLocaleDateString("pt-BR")}
                      </span>
                    </div>
                    <CardTitle className="text-base">{e.title}</CardTitle>
                  </div>
                  <div className="flex gap-1">
                    <Button size="icon" variant="ghost" onClick={() => toggleActive(e)} title={e.active ? "Desativar" : "Ativar"}>
                      <Power className="w-4 h-4" />
                    </Button>
                    <Button size="icon" variant="ghost" onClick={() => openEdit(e)} title="Editar">
                      <Pencil className="w-4 h-4" />
                    </Button>
                    <Button size="icon" variant="ghost" onClick={() => remove(e)} title="Excluir">
                      <Trash2 className="w-4 h-4 text-destructive" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="pt-0">
                <p className="text-sm text-muted-foreground whitespace-pre-wrap line-clamp-4">
                  {e.content}
                </p>
              </CardContent>
            </Card>
          ))
        )}
      </div>

      {/* Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing.id ? "Editar conhecimento" : "Novo conhecimento"}</DialogTitle>
            <DialogDescription>
              Escreva como se estivesse explicando para um colega novo. A Cecília vai usar isso para responder os leads.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div>
              <Label>Categoria</Label>
              <Select value={editing.category} onValueChange={(v) => setEditing({ ...editing, category: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>{c}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label>Título</Label>
              <Input
                value={editing.title}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                placeholder="Ex: Plano 600MB residencial"
              />
            </div>

            <div>
              <Label>Conteúdo</Label>
              <Textarea
                value={editing.content}
                onChange={(e) => setEditing({ ...editing, content: e.target.value })}
                rows={10}
                placeholder="Ex: A K2 oferece o plano 600MB por R$ 99,90/mês com Wi-Fi 6, instalação grátis, suporte 24/7 e SLA de 4h..."
              />
              <p className="text-xs text-muted-foreground mt-1">
                💡 Dica: inclua palavras-chave que o lead provavelmente usaria (ex: "preço", "valor",
                "cobertura", "bairro X").
              </p>
            </div>

            <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/50">
              <Switch
                checked={editing.active}
                onCheckedChange={(v) => setEditing({ ...editing, active: v })}
              />
              <div>
                <div className="text-sm font-medium">Ativo</div>
                <div className="text-xs text-muted-foreground">Quando desativado, a IA ignora este conteúdo.</div>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>Cancelar</Button>
            <Button onClick={save} disabled={saving}>
              {saving ? "Salvando…" : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
