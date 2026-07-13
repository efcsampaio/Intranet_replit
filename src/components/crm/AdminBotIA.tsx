import { useEffect, useState, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import {
  Bot, Save, RefreshCw, MessageCircle, BookOpen, Sliders, BarChart3,
  Plus, Trash2, UserCheck, Send, FileImage, MessagesSquare, DoorOpen, UserCog, Link2,
} from "lucide-react";
import { AdminMarketingMaterials } from "./AdminMarketingMaterials";
import { cn } from "@/lib/utils";
import { KpiCard } from "./KpiCard";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import ReactMarkdown from "react-markdown";
import { ChatDayDivider } from "@/components/chat/ChatDayDivider";

interface AIConfig {
  id: string;
  enabled: boolean;
  model: string;
  system_prompt: string;
  temperature: number;
  rag_top_k: number;
  rag_threshold: number;
  handoff_keywords: string[] | null;
  max_messages_per_conversation: number;

  // Campos avançados (humanização + áudio)
  churn_model: string | null;
  elis_base_prompt: string;
  humanization_guide: string;
  max_response_chars: number;

  tts_enabled: boolean;
  tts_provider: string;
  tts_voice_id: string;
  tts_voice_name: string;
  tts_model_id: string;
  tts_stability: number;
  tts_similarity_boost: number;
  tts_style: number;
  tts_use_speaker_boost: boolean;
  tts_speed: number;
  tts_max_chars: number;
  tts_trigger: "cliente_pediu" | "cliente_mandou_audio" | "ambos" | "nunca";
  tts_ambient_enabled: boolean;
  tts_ambient_volume: number;
  tts_ambient_url: string | null;
}

interface Conversation {
  id: string;
  phone: string;
  status: string;
  human_handoff: boolean;
  last_message_at: string;
  created_at: string;
  interest_score: number | null;
  summary: string | null;
  lead_id: string | null;
}

interface Message {
  id: string;
  role: string;
  content: string;
  created_at: string;
  metadata: any;
}

interface KBItem {
  id: string;
  source: string;
  category: string | null;
  title: string | null;
  content: string;
  active: boolean;
  created_at: string;
}

const MODELS = [
  { value: "google/gemini-2.5-flash", label: "Gemini 2.5 Flash (rápido e barato)" },
  { value: "google/gemini-2.5-pro", label: "Gemini 2.5 Pro (mais inteligente)" },
  { value: "google/gemini-2.5-flash-lite", label: "Gemini 2.5 Flash Lite (mais barato)" },
];

// Mesmas opções, mas inclui "auto" pra usar o modelo padrão.
const CHURN_MODELS = [
  { value: "", label: "Padrão (mesmo modelo geral)" },
  ...MODELS,
];

const TTS_MODELS = [
  { value: "eleven_turbo_v2_5", label: "Turbo v2.5 (mais natural em PT-BR, recomendado)" },
  { value: "eleven_multilingual_v2", label: "Multilingual v2 (mais estável, menos expressivo)" },
  { value: "eleven_turbo_v2", label: "Turbo v2 (legado)" },
];

const TTS_TRIGGERS = [
  { value: "ambos", label: "Quando o cliente pedir OU mandar áudio" },
  { value: "cliente_pediu", label: "Só quando o cliente pedir explicitamente" },
  { value: "cliente_mandou_audio", label: "Só quando o cliente mandar áudio" },
  { value: "nunca", label: "Nunca (sempre responder em texto)" },
];

export function AdminBotIA() {
  const [config, setConfig] = useState<AIConfig | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedConv, setSelectedConv] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [kb, setKb] = useState<KBItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // KB add form
  const [kbTitle, setKbTitle] = useState("");
  const [kbCategory, setKbCategory] = useState("");
  const [kbContent, setKbContent] = useState("");
  const [kbAdding, setKbAdding] = useState(false);

  async function loadAll() {
    setLoading(true);
    const [cfgRes, convRes, kbRes] = await Promise.all([
      supabase.from("whatsapp_ai_config").select("*").limit(1).maybeSingle(),
      supabase
        .from("whatsapp_conversations")
        .select("*")
        .order("last_message_at", { ascending: false })
        .limit(100),
      supabase
        .from("whatsapp_knowledge_base")
        .select("id, source, category, title, content, active, created_at")
        .order("created_at", { ascending: false })
        .limit(200),
    ]);
    if (cfgRes.data) setConfig(cfgRes.data as AIConfig);
    if (convRes.data) setConversations(convRes.data as Conversation[]);
    if (kbRes.data) setKb(kbRes.data as KBItem[]);
    setLoading(false);
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function loadMessages(conv: Conversation) {
    setSelectedConv(conv);
    const { data } = await supabase
      .from("whatsapp_messages")
      .select("*")
      .eq("conversation_id", conv.id)
      .order("created_at", { ascending: true });
    setMessages((data ?? []) as Message[]);
  }

  async function saveConfig() {
    if (!config) return;
    setSaving(true);
    const { error } = await supabase
      .from("whatsapp_ai_config")
      .update({
        enabled: config.enabled,
        model: config.model,
        system_prompt: config.system_prompt,
        temperature: config.temperature,
        rag_top_k: config.rag_top_k,
        rag_threshold: config.rag_threshold,
        handoff_keywords: config.handoff_keywords,
        max_messages_per_conversation: config.max_messages_per_conversation,

        // Avançados
        churn_model: config.churn_model || null,
        elis_base_prompt: config.elis_base_prompt,
        humanization_guide: config.humanization_guide,
        max_response_chars: config.max_response_chars,

        tts_enabled: config.tts_enabled,
        tts_provider: config.tts_provider,
        tts_voice_id: config.tts_voice_id,
        tts_voice_name: config.tts_voice_name,
        tts_model_id: config.tts_model_id,
        tts_stability: config.tts_stability,
        tts_similarity_boost: config.tts_similarity_boost,
        tts_style: config.tts_style,
        tts_use_speaker_boost: config.tts_use_speaker_boost,
        tts_speed: config.tts_speed,
        tts_max_chars: config.tts_max_chars,
        tts_trigger: config.tts_trigger,
        tts_ambient_enabled: config.tts_ambient_enabled,
        tts_ambient_volume: config.tts_ambient_volume,
        tts_ambient_url: config.tts_ambient_url,
      })
      .eq("id", config.id);
    setSaving(false);
    if (error) {
      toast({ title: "Erro ao salvar", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Configuração salva! 🤖" });
    }
  }

  async function toggleHandoff(conv: Conversation) {
    const newVal = !conv.human_handoff;
    const { error } = await supabase
      .from("whatsapp_conversations")
      .update({
        human_handoff: newVal,
        status: newVal ? "handoff" : "open",
      })
      .eq("id", conv.id);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    toast({
      title: newVal ? "🙋 Bot pausado nesta conversa" : "🤖 Bot reativado",
    });
    await loadAll();
    if (selectedConv?.id === conv.id) {
      setSelectedConv({ ...conv, human_handoff: newVal });
    }
  }

  async function addKB() {
    if (!kbContent.trim()) {
      toast({ title: "Conteúdo é obrigatório", variant: "destructive" });
      return;
    }
    setKbAdding(true);
    const { data, error } = await supabase.functions.invoke("opasuite-ingest", {
      body: {
        items: [
          {
            title: kbTitle || null,
            category: kbCategory || null,
            content: kbContent,
            source: "manual",
          },
        ],
      },
    });
    setKbAdding(false);
    if (error || (data as any)?.error) {
      toast({
        title: "Erro ao adicionar",
        description: error?.message || (data as any)?.error,
        variant: "destructive",
      });
      return;
    }
    toast({ title: "📚 Conhecimento adicionado!" });
    setKbTitle("");
    setKbCategory("");
    setKbContent("");
    await loadAll();
  }

  async function deleteKB(id: string) {
    const { error } = await supabase.from("whatsapp_knowledge_base").delete().eq("id", id);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Removido" });
    await loadAll();
  }

  async function toggleKB(item: KBItem) {
    await supabase
      .from("whatsapp_knowledge_base")
      .update({ active: !item.active })
      .eq("id", item.id);
    await loadAll();
  }

  // Métricas
  const metrics = useMemo(() => {
    const total = conversations.length;
    const open = conversations.filter((c) => c.status === "open").length;
    const handoff = conversations.filter((c) => c.human_handoff).length;
    const linkedToLead = conversations.filter((c) => c.lead_id).length;
    return { total, open, handoff, linkedToLead };
  }, [conversations]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <RefreshCw className="w-6 h-6 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3 animate-fade-in">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-k2-cyan/20 to-k2-blue-accent/10 border border-k2-cyan/30 shadow-[0_0_20px_rgba(0,217,163,0.15)]">
            <Bot className="w-5 h-5 text-k2-cyan" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-100">Bot IA — Cecília</h2>
            <p className="text-sm text-slate-400">
              Consultora virtual via WhatsApp (Gemini + RAG)
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge
            className={cn(
              "font-medium border",
              config?.enabled
                ? "bg-k2-cyan/10 border-k2-cyan/30 text-k2-cyan"
                : "bg-slate-800/60 border-white/10 text-slate-400",
            )}
          >
            <div
              className={cn(
                "h-1.5 w-1.5 rounded-full mr-1.5",
                config?.enabled ? "bg-k2-cyan animate-pulse shadow-[0_0_8px_rgba(0,217,163,0.6)]" : "bg-slate-500",
              )}
            />
            {config?.enabled ? "Ativo" : "Pausado"}
          </Badge>
          <Button onClick={loadAll} variant="outline" size="sm" className="border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10 hover:text-emerald-200 transition-all duration-200 active:scale-95">
            <RefreshCw className="w-4 h-4 mr-2" />
            Atualizar
          </Button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <KpiCard label="Conversas totais" value={metrics.total} icon={MessagesSquare} tone="neutral" delay={0} />
        <KpiCard label="Abertas" value={metrics.open} icon={DoorOpen} tone="info" delay={0.05} />
        <KpiCard label="Em handoff humano" value={metrics.handoff} icon={UserCog} tone="warning" delay={0.1} />
        <KpiCard label="Vinculadas a lead" value={metrics.linkedToLead} icon={Link2} tone="success" delay={0.15} />
      </div>

      <Tabs defaultValue="conversas">
        <TabsList>
          <TabsTrigger value="conversas" className="gap-2">
            <MessageCircle className="w-4 h-4" />
            Conversas
          </TabsTrigger>
          <TabsTrigger value="conhecimento" className="gap-2">
            <BookOpen className="w-4 h-4" />
            Conhecimento
            <Badge variant="secondary" className="ml-1 h-5">
              {kb.length}
            </Badge>
          </TabsTrigger>
          <TabsTrigger value="config" className="gap-2">
            <Sliders className="w-4 h-4" />
            Configuração
          </TabsTrigger>
          <TabsTrigger value="materiais" className="gap-2">
            <FileImage className="w-4 h-4" />
            Materiais
          </TabsTrigger>
          <TabsTrigger value="metricas" className="gap-2">
            <BarChart3 className="w-4 h-4" />
            Métricas
          </TabsTrigger>
        </TabsList>

        {/* CONVERSAS */}
        <TabsContent value="conversas" className="mt-4">
          <div className="grid md:grid-cols-3 gap-4">
            {/* Lista */}
            <Card className="bg-slate-900/60 border-white/10 backdrop-blur p-3 md:col-span-1 max-h-[600px] overflow-y-auto">
              <h3 className="font-semibold mb-2 text-sm text-slate-100">
                Conversas recentes ({conversations.length})
              </h3>
              {conversations.length === 0 && (
                <p className="text-xs text-slate-400 py-4 text-center">
                  Nenhuma conversa ainda. Configure o webhook na Evolution API. 👇
                </p>
              )}
              <div className="space-y-1">
                {conversations.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => loadMessages(c)}
                    className={`w-full text-left p-2 rounded-lg text-xs transition-all duration-200 ${
                      selectedConv?.id === c.id
                        ? "bg-k2-cyan/10 border border-k2-cyan/30 text-k2-cyan"
                        : "border border-transparent text-slate-200 hover:bg-white/5 hover:border-white/10"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono">{c.phone}</span>
                      {c.human_handoff && (
                        <Badge variant="outline" className="text-[10px] h-4 border-amber-400/30 text-amber-400">
                          🙋 humano
                        </Badge>
                      )}
                    </div>
                    <p className={`mt-0.5 ${selectedConv?.id === c.id ? "text-k2-cyan/80" : "text-slate-400"}`}>
                      {format(new Date(c.last_message_at), "dd/MM HH:mm", { locale: ptBR })}
                      {c.lead_id && " · 🎯 lead"}
                    </p>
                  </button>
                ))}
              </div>
            </Card>

            {/* Chat */}
            <Card className="bg-slate-900/60 border-white/10 backdrop-blur p-4 md:col-span-2 max-h-[600px] flex flex-col">
              {selectedConv ? (
                <>
                  <div className="flex items-center justify-between border-b border-border pb-2 mb-3">
                    <div>
                      <p className="font-semibold text-sm">{selectedConv.phone}</p>
                      <p className="text-xs text-muted-foreground">
                        Iniciada{" "}
                        {format(new Date(selectedConv.created_at), "dd/MM/yyyy HH:mm", {
                          locale: ptBR,
                        })}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant={selectedConv.human_handoff ? "default" : "outline"}
                      onClick={() => toggleHandoff(selectedConv)}
                    >
                      <UserCheck className="w-4 h-4 mr-2" />
                      {selectedConv.human_handoff ? "Reativar bot" : "Pausar bot"}
                    </Button>
                  </div>
                  <div className="flex-1 overflow-y-auto space-y-3 pr-2">
                    {messages.map((m, idx) => {
                      const prev = idx > 0 ? messages[idx - 1] : null;
                      return (
                        <div key={m.id}>
                          <ChatDayDivider currentIso={m.created_at} previousIso={prev?.created_at} />
                          <div
                            className={`flex ${m.role === "user" ? "justify-start" : "justify-end"}`}
                          >
                            <div
                              className={`max-w-[80%] p-3 rounded-2xl text-sm ${
                                m.role === "user"
                                  ? "bg-muted rounded-bl-sm"
                                  : "bg-primary text-primary-foreground rounded-br-sm"
                              }`}
                            >
                              <div className="prose prose-sm dark:prose-invert max-w-none [&>*]:m-0 [&>*+*]:mt-2">
                                <ReactMarkdown>{m.content}</ReactMarkdown>
                              </div>
                              <p className="text-[10px] opacity-60 mt-1">
                                {format(new Date(m.created_at), "HH:mm", { locale: ptBR })}
                                {m.metadata?.rag_hits && " · 📚 RAG"}
                              </p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    {messages.length === 0 && (
                      <p className="text-center text-xs text-muted-foreground py-8">
                        Sem mensagens ainda
                      </p>
                    )}
                  </div>
                </>
              ) : (
                <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
                  ← Selecione uma conversa
                </div>
              )}
            </Card>
          </div>
        </TabsContent>

        {/* CONHECIMENTO */}
        <TabsContent value="conhecimento" className="mt-4 space-y-4">
          <Card className="bg-slate-900/60 border-white/10 backdrop-blur p-4">
            <h3 className="font-semibold mb-3 flex items-center gap-2">
              <Plus className="w-4 h-4" /> Adicionar conhecimento
            </h3>
            <div className="grid md:grid-cols-2 gap-3 mb-3">
              <div>
                <Label className="text-xs">Título (opcional)</Label>
                <Input
                  value={kbTitle}
                  onChange={(e) => setKbTitle(e.target.value)}
                  placeholder="Ex: Plano Fibra 600MB"
                />
              </div>
              <div>
                <Label className="text-xs">Categoria (opcional)</Label>
                <Input
                  value={kbCategory}
                  onChange={(e) => setKbCategory(e.target.value)}
                  placeholder="Ex: planos, suporte, faq"
                />
              </div>
            </div>
            <Label className="text-xs">Conteúdo *</Label>
            <Textarea
              value={kbContent}
              onChange={(e) => setKbContent(e.target.value)}
              placeholder="Cole aqui informações sobre planos, FAQ, processos comerciais, scripts de vendas..."
              rows={5}
            />
            <Button onClick={addKB} disabled={kbAdding} className="mt-3">
              {kbAdding ? (
                <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Plus className="w-4 h-4 mr-2" />
              )}
              Adicionar à base
            </Button>
          </Card>

          <Card className="bg-slate-900/60 border-white/10 backdrop-blur p-4">
            <h3 className="font-semibold mb-3">Base de conhecimento ({kb.length})</h3>
            {kb.length === 0 && (
              <p className="text-sm text-muted-foreground py-4 text-center">
                Vazia. Adicione informações acima para o bot aprender. 📚
              </p>
            )}
            <div className="space-y-2 max-h-[500px] overflow-y-auto">
              {kb.map((item) => (
                <div
                  key={item.id}
                  className="border border-border rounded-lg p-3 flex items-start gap-3"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      {item.title && <span className="font-semibold text-sm">{item.title}</span>}
                      {item.category && (
                        <Badge variant="outline" className="text-[10px]">
                          {item.category}
                        </Badge>
                      )}
                      <Badge variant="secondary" className="text-[10px]">
                        {item.source}
                      </Badge>
                      {!item.active && (
                        <Badge variant="destructive" className="text-[10px]">
                          inativo
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                      {item.content}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Switch
                      checked={item.active}
                      onCheckedChange={() => toggleKB(item)}
                    />
                    <Button size="icon" variant="ghost" onClick={() => deleteKB(item.id)}>
                      <Trash2 className="w-4 h-4 text-destructive" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </TabsContent>

        {/* CONFIGURAÇÃO */}
        <TabsContent value="config" className="mt-4 space-y-4">
          {config && (
            <>
              {/* === GERAL === */}
              <Card className="bg-slate-900/60 border-white/10 backdrop-blur p-4 space-y-4">
                <div className="flex items-center gap-2 border-b border-border pb-2">
                  <Sliders className="w-4 h-4 text-primary" />
                  <h3 className="font-semibold">Geral</h3>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <Label className="text-base">Bot ativo</Label>
                    <p className="text-xs text-muted-foreground">
                      Quando desligado, mensagens recebidas não geram resposta automática
                    </p>
                  </div>
                  <Switch
                    checked={config.enabled}
                    onCheckedChange={(v) => setConfig({ ...config, enabled: v })}
                  />
                </div>

                <div className="grid md:grid-cols-2 gap-3">
                  <div>
                    <Label>Modelo padrão (Cecília / atendimento geral)</Label>
                    <Select
                      value={config.model}
                      onValueChange={(v) => setConfig({ ...config, model: v })}
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {MODELS.map((m) => (
                          <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>Modelo da campanha de churn (Elis)</Label>
                    <Select
                      value={config.churn_model || "auto"}
                      onValueChange={(v) => setConfig({ ...config, churn_model: v === "auto" ? null : v })}
                    >
                      <SelectTrigger><SelectValue placeholder="Padrão" /></SelectTrigger>
                      <SelectContent>
                        {CHURN_MODELS.map((m) => (
                          <SelectItem key={m.value || "auto"} value={m.value || "auto"}>
                            {m.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-[10px] text-muted-foreground mt-1">
                      Recomendado: Gemini 2.5 Pro (prompt mais complexo, ticket maior)
                    </p>
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-3">
                  <div>
                    <Label>Temperatura ({config.temperature})</Label>
                    <Input
                      type="number" step="0.1" min="0" max="2"
                      value={config.temperature}
                      onChange={(e) => setConfig({ ...config, temperature: Number(e.target.value) })}
                    />
                    <p className="text-[10px] text-muted-foreground mt-1">
                      0 = determinístico · 1 = criativo
                    </p>
                  </div>
                  <div>
                    <Label>Histórico máximo de mensagens</Label>
                    <Input
                      type="number" min="5" max="100"
                      value={config.max_messages_per_conversation}
                      onChange={(e) => setConfig({ ...config, max_messages_per_conversation: Number(e.target.value) })}
                    />
                  </div>
                  <div>
                    <Label>RAG: top K resultados</Label>
                    <Input
                      type="number" min="1" max="20"
                      value={config.rag_top_k}
                      onChange={(e) => setConfig({ ...config, rag_top_k: Number(e.target.value) })}
                    />
                  </div>
                  <div>
                    <Label>RAG: similaridade mínima ({config.rag_threshold})</Label>
                    <Input
                      type="number" step="0.05" min="0" max="1"
                      value={config.rag_threshold}
                      onChange={(e) => setConfig({ ...config, rag_threshold: Number(e.target.value) })}
                    />
                  </div>
                </div>

                <div>
                  <Label>Palavras-chave para handoff humano (separadas por vírgula)</Label>
                  <Input
                    value={(config.handoff_keywords ?? []).join(", ")}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        handoff_keywords: e.target.value
                          .split(",").map((s) => s.trim()).filter(Boolean),
                      })
                    }
                    placeholder="humano, atendente, pessoa, falar com alguém"
                  />
                </div>

                <div>
                  <Label>Limite de caracteres por resposta de texto ({config.max_response_chars})</Label>
                  <Input
                    type="number" min="50" max="2000"
                    value={config.max_response_chars}
                    onChange={(e) => setConfig({ ...config, max_response_chars: Number(e.target.value) })}
                  />
                  <p className="text-[10px] text-muted-foreground mt-1">
                    Orienta o modelo. Padrão: 280 (mensagens curtas estilo WhatsApp).
                  </p>
                </div>
              </Card>

              {/* === PROMPTS / PERSONAS === */}
              <Card className="bg-slate-900/60 border-white/10 backdrop-blur p-4 space-y-4">
                <div className="flex items-center gap-2 border-b border-border pb-2">
                  <Bot className="w-4 h-4 text-primary" />
                  <h3 className="font-semibold">Prompts e personas</h3>
                </div>

                <div>
                  <Label>Prompt do sistema — Cecília (atendimento geral)</Label>
                  <Textarea
                    value={config.system_prompt}
                    onChange={(e) => setConfig({ ...config, system_prompt: e.target.value })}
                    rows={10}
                    className="font-mono text-xs"
                  />
                </div>

                <div>
                  <Label>Prompt base — Elis (campanha de win-back)</Label>
                  <Textarea
                    value={config.elis_base_prompt}
                    onChange={(e) => setConfig({ ...config, elis_base_prompt: e.target.value })}
                    rows={6}
                    className="font-mono text-xs"
                  />
                  <p className="text-[10px] text-muted-foreground mt-1">
                    Identidade da Elis. O contexto do cliente cancelado é injetado automaticamente abaixo deste texto.
                  </p>
                </div>

                <div>
                  <Label>Guia de humanização (aplicado às duas personas)</Label>
                  <Textarea
                    value={config.humanization_guide}
                    onChange={(e) => setConfig({ ...config, humanization_guide: e.target.value })}
                    rows={14}
                    className="font-mono text-xs"
                  />
                  <p className="text-[10px] text-muted-foreground mt-1">
                    Regras de tom, vocabulário, ritmo e anti-tom-de-bot.
                  </p>
                </div>
              </Card>

              {/* === ÁUDIO / TTS === */}
              <Card className="bg-slate-900/60 border-white/10 backdrop-blur p-4 space-y-4">
                <div className="flex items-center gap-2 border-b border-border pb-2">
                  <MessageCircle className="w-4 h-4 text-primary" />
                  <h3 className="font-semibold">Resposta em áudio (ElevenLabs)</h3>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <Label className="text-base">Áudio habilitado</Label>
                    <p className="text-xs text-muted-foreground">
                      Quando desligado, o bot sempre responde em texto.
                    </p>
                  </div>
                  <Switch
                    checked={config.tts_enabled}
                    onCheckedChange={(v) => setConfig({ ...config, tts_enabled: v })}
                  />
                </div>

                <div className="grid md:grid-cols-2 gap-3">
                  <div>
                    <Label>Quando responder em áudio</Label>
                    <Select
                      value={config.tts_trigger}
                      onValueChange={(v) => setConfig({ ...config, tts_trigger: v as AIConfig["tts_trigger"] })}
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {TTS_TRIGGERS.map((t) => (
                          <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>Modelo do ElevenLabs</Label>
                    <Select
                      value={config.tts_model_id}
                      onValueChange={(v) => setConfig({ ...config, tts_model_id: v })}
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {TTS_MODELS.map((m) => (
                          <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-3">
                  <div>
                    <Label>Nome da voz (exibição)</Label>
                    <Input
                      value={config.tts_voice_name}
                      onChange={(e) => setConfig({ ...config, tts_voice_name: e.target.value })}
                      placeholder="Roberta"
                    />
                  </div>
                  <div>
                    <Label>Voice ID (ElevenLabs)</Label>
                    <Input
                      value={config.tts_voice_id}
                      onChange={(e) => setConfig({ ...config, tts_voice_id: e.target.value })}
                      placeholder="RGymW84CSmfVugnA5tvA"
                      className="font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-3">
                  <div>
                    <Label>Estabilidade ({config.tts_stability})</Label>
                    <Input
                      type="number" step="0.05" min="0" max="1"
                      value={config.tts_stability}
                      onChange={(e) => setConfig({ ...config, tts_stability: Number(e.target.value) })}
                    />
                    <p className="text-[10px] text-muted-foreground mt-1">
                      Menor = mais expressiva (recomendado 0.30 pra conversa)
                    </p>
                  </div>
                  <div>
                    <Label>Similaridade ({config.tts_similarity_boost})</Label>
                    <Input
                      type="number" step="0.05" min="0" max="1"
                      value={config.tts_similarity_boost}
                      onChange={(e) => setConfig({ ...config, tts_similarity_boost: Number(e.target.value) })}
                    />
                    <p className="text-[10px] text-muted-foreground mt-1">
                      Quão fiel à voz original (recomendado 0.72)
                    </p>
                  </div>
                  <div>
                    <Label>Estilo ({config.tts_style})</Label>
                    <Input
                      type="number" step="0.05" min="0" max="1"
                      value={config.tts_style}
                      onChange={(e) => setConfig({ ...config, tts_style: Number(e.target.value) })}
                    />
                    <p className="text-[10px] text-muted-foreground mt-1">
                      Maior = mais "personalidade" (recomendado 0.65)
                    </p>
                  </div>
                  <div>
                    <Label>Velocidade ({config.tts_speed}x)</Label>
                    <Input
                      type="number" step="0.02" min="0.7" max="1.2"
                      value={config.tts_speed}
                      onChange={(e) => setConfig({ ...config, tts_speed: Number(e.target.value) })}
                    />
                    <p className="text-[10px] text-muted-foreground mt-1">
                      1.0 = normal · 1.06 = ligeiramente coloquial
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <Label>Reforço de clareza (speaker boost)</Label>
                    <p className="text-xs text-muted-foreground">
                      Melhora a inteligibilidade — manter ligado em quase todos os casos.
                    </p>
                  </div>
                  <Switch
                    checked={config.tts_use_speaker_boost}
                    onCheckedChange={(v) => setConfig({ ...config, tts_use_speaker_boost: v })}
                  />
                </div>

                <div>
                  <Label>Tamanho máximo de texto que vira áudio ({config.tts_max_chars} caracteres)</Label>
                  <Input
                    type="number" min="50" max="2000"
                    value={config.tts_max_chars}
                    onChange={(e) => setConfig({ ...config, tts_max_chars: Number(e.target.value) })}
                  />
                  <p className="text-[10px] text-muted-foreground mt-1">
                    Acima deste limite, a resposta vai como texto pra evitar áudios longos demais.
                  </p>
                </div>

                {/* Som ambiente de call center */}
                <div className="border-t pt-4 mt-2 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <Label className="text-base">Som ambiente de call center</Label>
                      <p className="text-xs text-muted-foreground">
                        Mistura um murmúrio de fundo no áudio para deixar mais natural (efeito sutil).
                      </p>
                    </div>
                    <Switch
                      checked={config.tts_ambient_enabled}
                      onCheckedChange={(v) => setConfig({ ...config, tts_ambient_enabled: v })}
                    />
                  </div>

                  <div>
                    <Label>Volume do ambiente ({Math.round((config.tts_ambient_volume ?? 0.15) * 100)}%)</Label>
                    <Input
                      type="range" min="0" max="0.4" step="0.01"
                      value={config.tts_ambient_volume ?? 0.15}
                      onChange={(e) => setConfig({ ...config, tts_ambient_volume: Number(e.target.value) })}
                      disabled={!config.tts_ambient_enabled}
                    />
                    <p className="text-[10px] text-muted-foreground mt-1">
                      Recomendado entre 10% e 20%. Acima disso pode atrapalhar a fala.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={async () => {
                        toast({ title: "Gerando áudio ambiente...", description: "Isso leva uns 15s." });
                        const { data, error } = await supabase.functions.invoke("generate-call-center-ambient", {});
                        if (error || !data?.url) {
                          toast({ title: "Falhou", description: error?.message || "Tente novamente", variant: "destructive" });
                          return;
                        }
                        setConfig({ ...config, tts_ambient_url: data.url });
                        toast({ title: "Ambiente gerado! ✅", description: "Lembre de salvar as configurações." });
                      }}
                    >
                      <RefreshCw className="w-3 h-3 mr-2" />
                      {config.tts_ambient_url ? "Regenerar áudio ambiente" : "Gerar áudio ambiente"}
                    </Button>
                    {config.tts_ambient_url && (
                      <span className="text-[10px] text-muted-foreground truncate">
                        ✓ Áudio configurado
                      </span>
                    )}
                  </div>
                </div>
              </Card>

              <Button onClick={saveConfig} disabled={saving} size="lg" className="w-full md:w-auto">
                {saving ? (
                  <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <Save className="w-4 h-4 mr-2" />
                )}
                Salvar todas as configurações
              </Button>
            </>
          )}
        </TabsContent>

        {/* MÉTRICAS */}
        {/* MATERIAIS */}
        <TabsContent value="materiais" className="mt-4">
          <AdminMarketingMaterials />
        </TabsContent>

        <TabsContent value="metricas" className="mt-4 space-y-4">
          <Card className="bg-slate-900/60 border-white/10 backdrop-blur p-4">
            <h3 className="font-semibold mb-3">📊 Resumo</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
              <div>
                <p className="text-3xl font-bold text-primary">{metrics.total}</p>
                <p className="text-xs text-muted-foreground">Conversas totais</p>
              </div>
              <div>
                <p className="text-3xl font-bold text-k2-cyan">{metrics.linkedToLead}</p>
                <p className="text-xs text-muted-foreground">Vinculadas a lead</p>
              </div>
              <div>
                <p className="text-3xl font-bold text-amber-400">{metrics.handoff}</p>
                <p className="text-xs text-muted-foreground">Em handoff</p>
              </div>
              <div>
                <p className="text-3xl font-bold">
                  {metrics.total > 0
                    ? `${Math.round((metrics.linkedToLead / metrics.total) * 100)}%`
                    : "—"}
                </p>
                <p className="text-xs text-muted-foreground">Taxa de qualificação</p>
              </div>
            </div>
          </Card>

          <Card className="bg-slate-900/60 border-white/10 backdrop-blur p-4">
            <h3 className="font-semibold mb-2">🔌 Configuração do Webhook</h3>
            <p className="text-sm text-muted-foreground mb-3">
              No painel da Evolution API, configure o webhook da instância apontando para:
            </p>
            <code className="block bg-muted p-3 rounded text-xs break-all">
              https://gbmcwnaidgnnihriqebk.supabase.co/functions/v1/whatsapp-webhook
            </code>
            <p className="text-xs text-muted-foreground mt-2">
              Eventos necessários: <code>MESSAGES_UPSERT</code>
            </p>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
