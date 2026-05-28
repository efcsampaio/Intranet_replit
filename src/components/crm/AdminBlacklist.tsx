// src/components/crm/AdminBlacklist.tsx — Lista de exclusão de win-back/outreach
import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { Loader2, ShieldOff, Trash2, Plus, Search } from "lucide-react";

export const REASON_CATEGORIES: { value: string; label: string }[] = [
  { value: "falecimento", label: "Falecimento / luto na família" },
  { value: "pedido_cliente", label: "Pedido do cliente (não contatar)" },
  { value: "juridico", label: "Jurídico / Procon" },
  { value: "saude", label: "Questão de saúde" },
  { value: "outro", label: "Outro" },
];

function categoryLabel(v?: string | null) {
  return REASON_CATEGORIES.find((c) => c.value === v)?.label ?? v ?? "Outro";
}

interface BlacklistRow {
  id: string;
  phone: string | null;
  client_name: string | null;
  ixc_client_id: string | null;
  ixc_contract_id: string | null;
  reason: string;
  reason_category: string;
  active: boolean;
  created_at: string;
}

function sanitizePhone(raw: string): string {
  const d = (raw || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("55")) return d;
  if (d.length === 10 || d.length === 11) return `55${d}`;
  return d;
}

export function AdminBlacklist() {
  const [rows, setRows] = useState<BlacklistRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [category, setCategory] = useState("falecimento");
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("crm_blacklist")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) {
      toast({ title: "Erro ao carregar", description: error.message, variant: "destructive" });
    } else {
      setRows((data ?? []) as BlacklistRow[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleAdd = async () => {
    if (!reason.trim()) {
      toast({ title: "Informe o motivo", description: "Descreva por que o cliente entra na lista.", variant: "destructive" });
      return;
    }
    if (!phone.trim() && !name.trim()) {
      toast({ title: "Dados insuficientes", description: "Informe ao menos telefone ou nome.", variant: "destructive" });
      return;
    }
    setSaving(true);
    const { data: userData } = await supabase.auth.getUser();
    const { error } = await supabase.from("crm_blacklist").insert({
      phone: phone.trim() ? sanitizePhone(phone) : null,
      client_name: name.trim() || null,
      reason: reason.trim(),
      reason_category: category,
      created_by: userData.user?.id ?? null,
    });
    setSaving(false);
    if (error) {
      toast({ title: "Erro ao salvar", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Adicionado à blacklist", description: "Este contato não receberá novas abordagens." });
    setName(""); setPhone(""); setReason(""); setCategory("falecimento");
    load();
  };

  const toggleActive = async (row: BlacklistRow) => {
    const { error } = await supabase
      .from("crm_blacklist")
      .update({ active: !row.active })
      .eq("id", row.id);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    load();
  };

  const remove = async (row: BlacklistRow) => {
    if (!confirm(`Remover ${row.client_name || row.phone} da blacklist?`)) return;
    const { error } = await supabase.from("crm_blacklist").delete().eq("id", row.id);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Removido da blacklist" });
    load();
  };

  const filtered = rows.filter((r) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      (r.client_name ?? "").toLowerCase().includes(q) ||
      (r.phone ?? "").includes(q.replace(/\D/g, "")) ||
      (r.reason ?? "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {/* Form de adição */}
      <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-5">
        <div className="mb-4 flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-rose-500/15 border border-rose-500/30">
            <ShieldOff className="h-4 w-4 text-rose-400" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-100">Adicionar à lista de exclusão</h3>
            <p className="text-xs text-slate-400">Contatos aqui não recebem win-back nem remarketing.</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-300">Nome do cliente</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Bruenda Silva" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-300">Telefone (WhatsApp)</Label>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Ex.: 11999990000" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-300">Categoria do motivo</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {REASON_CATEGORIES.map((c) => (
                  <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5 md:row-span-2">
            <Label className="text-xs text-slate-300">Motivo / observação</Label>
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Descreva o contexto sensível para registro interno."
              className="min-h-[88px]"
            />
          </div>
        </div>

        <div className="mt-4 flex justify-end">
          <Button onClick={handleAdd} disabled={saving} className="gap-2">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Adicionar à blacklist
          </Button>
        </div>
      </div>

      {/* Lista */}
      <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-100">
            Contatos na blacklist <span className="text-slate-400">({filtered.length})</span>
          </h3>
          <div className="relative w-64 max-w-full">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar nome, telefone, motivo..."
              className="pl-8"
            />
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-10 text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : filtered.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-400">Nenhum contato na blacklist.</p>
        ) : (
          <div className="space-y-2">
            {filtered.map((r) => (
              <div
                key={r.id}
                className="flex flex-col gap-2 rounded-xl border border-white/5 bg-slate-950/40 p-3 md:flex-row md:items-center md:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-slate-100">{r.client_name || "—"}</span>
                    {r.phone && <span className="text-xs text-slate-400">{r.phone}</span>}
                    <Badge variant="outline" className="border-rose-500/30 text-rose-300">
                      {categoryLabel(r.reason_category)}
                    </Badge>
                    {!r.active && (
                      <Badge variant="outline" className="border-slate-500/30 text-slate-400">inativo</Badge>
                    )}
                  </div>
                  {r.reason && <p className="mt-1 text-xs text-slate-400 line-clamp-2">{r.reason}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button size="sm" variant="ghost" onClick={() => toggleActive(r)}>
                    {r.active ? "Desativar" : "Reativar"}
                  </Button>
                  <Button size="sm" variant="ghost" className="text-rose-400 hover:text-rose-300" onClick={() => remove(r)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
