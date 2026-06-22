// Repositório de materiais de marketing usados pelo Bot IA (Elis/Cecília).
// Permite upload, listagem, marcação como "padrão de planos" e exclusão.
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { Upload, Trash2, Star, RefreshCw, FileImage, FileText, Video, Copy, FolderOpen } from "lucide-react";
import { EmptyState } from "@/components/crm/EmptyState";

interface Material {
  id: string;
  title: string;
  description: string | null;
  kind: string;
  file_url: string;
  mime_type: string | null;
  caption: string | null;
  tags: string[] | null;
  is_default_for_plans: boolean;
  active: boolean;
  created_at: string;
}

const KIND_ICON: Record<string, any> = { image: FileImage, pdf: FileText, document: FileText, video: Video };

export function AdminMarketingMaterials() {
  const [items, setItems] = useState<Material[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);

  // form
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState<"image" | "pdf" | "document" | "video">("image");
  const [caption, setCaption] = useState("");
  const [tags, setTags] = useState("");
  const [defaultPlans, setDefaultPlans] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("bot_marketing_materials" as any)
      .select("*")
      .order("created_at", { ascending: false });
    if (error) toast({ title: "Erro ao carregar", description: error.message, variant: "destructive" });
    const rows = (data as any[] as Material[]) ?? [];
    // Bucket privado: gerar signed URLs (1h) para preview/copiar
    const enriched = await Promise.all(rows.map(async (m) => {
      const raw = m.file_url ?? "";
      const path = raw.includes("/bot-marketing/")
        ? raw.split("/bot-marketing/")[1].split("?")[0]
        : (raw.startsWith("http") ? null : raw.replace(/^\/+/, ""));
      if (!path) return m;
      const { data: s } = await supabase.storage.from("bot-marketing").createSignedUrl(path, 60 * 60);
      return s?.signedUrl ? { ...m, file_url: s.signedUrl } : m;
    }));
    setItems(enriched);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const handleUpload = async () => {
    const file = fileRef.current?.files?.[0];
    if (!file) return toast({ title: "Selecione um arquivo", variant: "destructive" });
    if (!title.trim()) return toast({ title: "Título é obrigatório", variant: "destructive" });

    setUploading(true);
    try {
      const ext = file.name.split(".").pop() ?? "bin";
      const safe = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      const path = `${safe}-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from("bot-marketing").upload(path, file, {
        contentType: file.type, upsert: false,
      });
      if (upErr) throw upErr;
      // Bucket privado: armazenamos apenas o path. Signed URL é gerado na hora do envio/preview.
      const fileUrlValue = path;

      // se vai virar default, desmarca outros antes (evita conflito do índice único)
      if (defaultPlans) {
        await supabase.from("bot_marketing_materials" as any)
          .update({ is_default_for_plans: false })
          .eq("is_default_for_plans", true);
      }

      const { error: insErr } = await supabase.from("bot_marketing_materials" as any).insert({
        title: title.trim(),
        description: description.trim() || null,
        kind,
        file_url: fileUrlValue,
        mime_type: file.type,
        caption: caption.trim() || null,
        tags: tags.split(",").map(t => t.trim()).filter(Boolean),
        is_default_for_plans: defaultPlans,
        active: true,
      });
      if (insErr) throw insErr;

      toast({ title: "Material enviado!" });
      setTitle(""); setDescription(""); setCaption(""); setTags(""); setDefaultPlans(false);
      if (fileRef.current) fileRef.current.value = "";
      await load();
    } catch (e: any) {
      toast({ title: "Erro no upload", description: e.message, variant: "destructive" });
    } finally {
      setUploading(false);
    }
  };

  const setDefault = async (id: string) => {
    await supabase.from("bot_marketing_materials" as any)
      .update({ is_default_for_plans: false })
      .eq("is_default_for_plans", true);
    const { error } = await supabase.from("bot_marketing_materials" as any)
      .update({ is_default_for_plans: true })
      .eq("id", id);
    if (error) return toast({ title: "Erro", description: error.message, variant: "destructive" });
    toast({ title: "Marcado como padrão de planos" });
    load();
  };

  const remove = async (m: Material) => {
    if (!confirm(`Excluir "${m.title}"?`)) return;
    // remove do storage (best effort)
    const path = m.file_url.split("/bot-marketing/")[1];
    if (path) await supabase.storage.from("bot-marketing").remove([path]);
    const { error } = await supabase.from("bot_marketing_materials" as any).delete().eq("id", m.id);
    if (error) return toast({ title: "Erro", description: error.message, variant: "destructive" });
    toast({ title: "Excluído" });
    load();
  };

  const copy = (url: string) => {
    navigator.clipboard.writeText(url);
    toast({ title: "URL copiada" });
  };

  return (
    <div className="space-y-6">
      <Card className="bg-slate-900/60 border-white/10 backdrop-blur p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-semibold">Novo material</h3>
            <p className="text-sm text-muted-foreground">
              Folders, tabelas de preço, PDFs e imagens promocionais que a Elis/Cecília podem enviar no WhatsApp.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={load}>
            <RefreshCw className="h-4 w-4 mr-2" /> Recarregar
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label>Título *</Label>
            <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="Folder Planos K2 — 2026" />
          </div>
          <div className="space-y-1">
            <Label>Tipo</Label>
            <Select value={kind} onValueChange={v => setKind(v as any)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="image">Imagem</SelectItem>
                <SelectItem value="pdf">PDF</SelectItem>
                <SelectItem value="document">Documento</SelectItem>
                <SelectItem value="video">Vídeo</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1 md:col-span-2">
            <Label>Descrição interna</Label>
            <Textarea rows={2} value={description} onChange={e => setDescription(e.target.value)}
              placeholder="Quando usar, o que contém..." />
          </div>
          <div className="space-y-1 md:col-span-2">
            <Label>Legenda enviada no WhatsApp</Label>
            <Textarea rows={2} value={caption} onChange={e => setCaption(e.target.value)}
              placeholder="Ex.: Olha aqui nossos planos atualizados 👇" />
          </div>
          <div className="space-y-1 md:col-span-2">
            <Label>Tags (separadas por vírgula)</Label>
            <Input value={tags} onChange={e => setTags(e.target.value)} placeholder="planos, precos, condominios" />
          </div>
          <div className="space-y-1">
            <Label>Arquivo *</Label>
            <Input ref={fileRef} type="file" accept="image/*,application/pdf,video/*" />
          </div>
          <div className="flex items-end gap-3">
            <div className="flex items-center gap-2">
              <Switch checked={defaultPlans} onCheckedChange={setDefaultPlans} />
              <Label className="cursor-pointer">Padrão para planos</Label>
            </div>
          </div>
        </div>

        <Button onClick={handleUpload} disabled={uploading} className="w-full md:w-auto">
          <Upload className="h-4 w-4 mr-2" />
          {uploading ? "Enviando..." : "Enviar material"}
        </Button>
      </Card>

      <div className="space-y-3">
        <h3 className="font-semibold text-slate-100">Materiais cadastrados ({items.length})</h3>
        {loading && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-36 bg-slate-900/40 rounded-2xl border border-white/5 skeleton-shimmer"
              />
            ))}
          </div>
        )}
        {!loading && items.length === 0 && (
          <EmptyState
            icon={FolderOpen}
            title="Nenhum material cadastrado"
            description="Faça upload de folders, tabelas de preço, PDFs e imagens promocionais que a Elis/Cecília vão enviar no WhatsApp."
          />
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {items.map((m, idx) => {
            const Icon = KIND_ICON[m.kind] ?? FileText;
            return (
              <Card
                key={m.id}
                className="rounded-2xl bg-slate-900/60 border-white/10 backdrop-blur p-4 space-y-3 transition-all duration-200 animate-fade-in hover:border-k2-cyan/30 hover:bg-slate-900/80 hover:-translate-y-0.5"
                style={{ animationDelay: `${Math.min(idx * 0.04, 0.3)}s` }}
              >
                <div className="flex items-start gap-3">
                  {m.kind === "image" ? (
                    <img src={m.file_url} alt={m.title} className="h-20 w-20 object-cover rounded-xl border border-white/10" />
                  ) : (
                    <div className="h-20 w-20 rounded-xl border border-white/10 flex items-center justify-center bg-gradient-to-br from-slate-800/80 to-slate-900/60 shadow-[0_0_16px_rgba(0,217,163,0.06)]">
                      <Icon className="h-8 w-8 text-k2-cyan/70" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-medium truncate text-slate-100">{m.title}</h4>
                      {m.is_default_for_plans && (
                        <Badge className="gap-1 bg-k2-cyan/10 border border-k2-cyan/30 text-k2-cyan text-[10px]">
                          <Star className="h-3 w-3" /> Padrão planos
                        </Badge>
                      )}
                      {!m.active && (
                        <Badge className="bg-slate-800/60 border border-white/10 text-slate-400 text-[10px]">
                          Inativo
                        </Badge>
                      )}
                    </div>
                    {m.description && (
                      <p className="text-xs text-slate-400 mt-1 line-clamp-2">{m.description}</p>
                    )}
                    {m.tags && m.tags.length > 0 && (
                      <div className="flex gap-1 flex-wrap mt-1.5">
                        {m.tags.map(t => (
                          <Badge key={t} className="bg-k2-blue-accent/10 border border-k2-blue-accent/30 text-k2-blue-accent text-[10px]">
                            {t}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex gap-2 flex-wrap">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => window.open(m.file_url, "_blank")}
                    className="border-white/10 hover:bg-white/5 hover:border-k2-cyan/30 transition-all duration-200 active:scale-95"
                  >
                    Abrir
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => copy(m.file_url)}
                    className="border-white/10 hover:bg-white/5 hover:border-k2-cyan/30 transition-all duration-200 active:scale-95"
                  >
                    <Copy className="h-3 w-3 mr-1" /> URL
                  </Button>
                  {!m.is_default_for_plans && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setDefault(m.id)}
                      className="border-white/10 hover:bg-k2-cyan/5 hover:border-k2-cyan/30 hover:text-k2-cyan transition-all duration-200 active:scale-95"
                    >
                      <Star className="h-3 w-3 mr-1" /> Tornar padrão
                    </Button>
                  )}
                  <Button
                    size="sm"
                    onClick={() => remove(m)}
                    className="ml-auto bg-destructive/10 border border-destructive/30 hover:bg-destructive/20 text-destructive hover:text-destructive transition-all duration-200 active:scale-95"
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}
