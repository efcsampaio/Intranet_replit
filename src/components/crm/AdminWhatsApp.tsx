import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { toast } from "@/hooks/use-toast";
import { Send, Save, MessageCircle, RefreshCw, SendHorizonal, CheckCircle2, XCircle, Bot } from "lucide-react";
import { EvolutionHealthcheck } from "@/components/crm/EvolutionHealthcheck";
import { KpiCard } from "@/components/crm/KpiCard";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";

interface Settings {
  id: string;
  message_template: string;
  cooldown_days: number;
  score_threshold: number;
  auto_send_enabled: boolean;
}

interface OutreachRow {
  id: string;
  phone: string;
  message: string;
  status: string;
  mode: string;
  error: string | null;
  created_at: string;
  lead_id: string | null;
}

export function AdminWhatsApp() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [outreach, setOutreach] = useState<OutreachRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [manualPhone, setManualPhone] = useState("");
  const [manualMessage, setManualMessage] = useState("");
  const [sending, setSending] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    const [s, o] = await Promise.all([
      supabase.from("whatsapp_settings").select("*").limit(1).maybeSingle(),
      supabase
        .from("whatsapp_outreach")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(100),
    ]);
    if (s.data) setSettings(s.data as Settings);
    if (o.data) setOutreach(o.data as OutreachRow[]);
    setLoading(false);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const [searchParams] = useSearchParams();
  useEffect(() => {
    const p = searchParams.get("phone");
    if (p) setManualPhone(p);
  }, [searchParams]);

  const saveSettings = async () => {
    if (!settings) return;
    setSaving(true);
    const { error } = await supabase
      .from("whatsapp_settings")
      .update({
        message_template: settings.message_template,
        cooldown_days: settings.cooldown_days,
        score_threshold: settings.score_threshold,
        auto_send_enabled: settings.auto_send_enabled,
      })
      .eq("id", settings.id);
    setSaving(false);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Configurações salvas" });
    }
  };

  const sendManual = async () => {
    if (!manualPhone) {
      toast({ title: "Informe o telefone", variant: "destructive" });
      return;
    }
    setSending(true);
    const { data, error } = await supabase.functions.invoke("whatsapp-outreach", {
      body: {
        phone: manualPhone,
        message: manualMessage || undefined,
        mode: "manual",
      },
    });
    setSending(false);
    if (error || (data && (data as any).error)) {
      toast({
        title: "Falha no envio",
        description: error?.message || (data as any)?.error,
        variant: "destructive",
      });
    } else if ((data as any)?.skipped) {
      toast({ title: `Ignorado: ${(data as any).skipped}` });
    } else {
      toast({ title: "Mensagem enviada ✅" });
      setManualPhone("");
      setManualMessage("");
      loadAll();
    }
  };

  if (loading) return <div className="text-muted-foreground">Carregando…</div>;

  const stats = {
    total: outreach.length,
    success: outreach.filter((o) => o.status === "success").length,
    failed: outreach.filter((o) => o.status === "failed").length,
    auto: outreach.filter((o) => o.mode === "auto").length,
  };

  return (
    <div className="space-y-6">
      <EvolutionHealthcheck />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <KpiCard label="Total enviado" value={stats.total} icon={SendHorizonal} tone="neutral" delay={0} />
        <KpiCard label="Sucesso" value={stats.success} icon={CheckCircle2} tone="success" delay={0.05} />
        <KpiCard label="Falhas" value={stats.failed} icon={XCircle} tone="danger" delay={0.1} />
        <KpiCard label="Automáticos" value={stats.auto} icon={Bot} tone="info" delay={0.15} />
      </div>

      {/* Settings */}
      {settings && (
        <Card className="p-6 space-y-4 bg-slate-900/60 border-white/10 backdrop-blur animate-fade-in">
          <h3 className="text-lg font-semibold flex items-center gap-2 text-slate-100">
            <MessageCircle className="w-5 h-5 text-k2-cyan" /> Configurações do Bot
          </h3>

          <div className="flex items-center justify-between">
            <div>
              <Label className="text-slate-200">Envio automático</Label>
              <p className="text-xs text-slate-400">
                Dispara mensagem ao detectar lead com score abaixo do limite
              </p>
            </div>
            <Switch
              checked={settings.auto_send_enabled}
              onCheckedChange={(v) =>
                setSettings({ ...settings, auto_send_enabled: v })
              }
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label className="text-slate-200">Score mínimo (limite)</Label>
              <Input
                type="number"
                value={settings.score_threshold}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    score_threshold: parseInt(e.target.value) || 70,
                  })
                }
                className="bg-slate-900/80 border-white/10 text-slate-100 focus:border-k2-cyan/50 focus:ring-2 focus:ring-k2-cyan/20 transition-all duration-200"
              />
            </div>
            <div>
              <Label className="text-slate-200">Cooldown (dias)</Label>
              <Input
                type="number"
                value={settings.cooldown_days}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    cooldown_days: parseInt(e.target.value) || 7,
                  })
                }
                className="bg-slate-900/80 border-white/10 text-slate-100 focus:border-k2-cyan/50 focus:ring-2 focus:ring-k2-cyan/20 transition-all duration-200"
              />
            </div>
          </div>

          <div>
            <Label className="text-slate-200">Template da mensagem</Label>
            <p className="text-xs text-slate-400 mb-1">
              Variáveis: {"{nome}"}, {"{provedor}"}, {"{download}"}, {"{upload}"},{" "}
              {"{ping}"}, {"{plano}"}, {"{score}"}
            </p>
            <Textarea
              rows={6}
              value={settings.message_template}
              onChange={(e) =>
                setSettings({ ...settings, message_template: e.target.value })
              }
              className="bg-slate-900/80 border-white/10 text-slate-100 focus:border-k2-cyan/50 focus:ring-2 focus:ring-k2-cyan/20 transition-all duration-200"
            />
          </div>

          <Button
            onClick={saveSettings}
            disabled={saving}
            className="bg-gradient-to-r from-k2-cyan to-cyan-600 hover:from-cyan-400 hover:to-cyan-500 text-slate-900 font-medium shadow-[0_0_20px_rgba(0,217,163,0.25)] hover:shadow-[0_0_28px_rgba(0,217,163,0.4)] transition-all duration-200 active:scale-95"
          >
            <Save className="w-4 h-4 mr-2" />
            {saving ? "Salvando…" : "Salvar configurações"}
          </Button>
        </Card>
      )}

      {/* Manual send */}
      <Card className="p-6 space-y-4 bg-slate-900/60 border-white/10 backdrop-blur animate-fade-in">
        <h3 className="text-lg font-semibold flex items-center gap-2 text-slate-100">
          <Send className="w-5 h-5 text-k2-cyan" /> Envio manual
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <Label className="text-slate-200">Telefone (com DDD)</Label>
            <Input
              placeholder="11999999999"
              value={manualPhone}
              onChange={(e) => setManualPhone(e.target.value)}
              className="bg-slate-900/80 border-white/10 text-slate-100 placeholder:text-slate-500 focus:border-k2-cyan/50 focus:ring-2 focus:ring-k2-cyan/20 transition-all duration-200"
            />
          </div>
        </div>
        <div>
          <Label className="text-slate-200">Mensagem (opcional — usa template se vazio)</Label>
          <Textarea
            rows={4}
            value={manualMessage}
            onChange={(e) => setManualMessage(e.target.value)}
            className="bg-slate-900/80 border-white/10 text-slate-100 placeholder:text-slate-500 focus:border-k2-cyan/50 focus:ring-2 focus:ring-k2-cyan/20 transition-all duration-200"
          />
        </div>
        <Button
          onClick={sendManual}
          disabled={sending}
          className="bg-gradient-to-r from-k2-cyan to-cyan-600 hover:from-cyan-400 hover:to-cyan-500 text-slate-900 font-medium shadow-[0_0_20px_rgba(0,217,163,0.25)] hover:shadow-[0_0_28px_rgba(0,217,163,0.4)] transition-all duration-200 active:scale-95"
        >
          <Send className="w-4 h-4 mr-2" />
          {sending ? "Enviando…" : "Enviar agora"}
        </Button>
      </Card>

      {/* History */}
      <Card className="p-6 bg-slate-900/60 border-white/10 backdrop-blur animate-fade-in">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-slate-100">Histórico de envios</h3>
          <Button variant="ghost" size="sm" onClick={loadAll} className="text-slate-300 hover:text-k2-cyan hover:bg-k2-cyan/5">
            <RefreshCw className="w-4 h-4 mr-2" />
            Atualizar
          </Button>
        </div>
        <div className="space-y-2 max-h-[480px] overflow-y-auto">
          {outreach.length === 0 && (
            <p className="text-sm text-slate-400">Nenhum envio ainda.</p>
          )}
          {outreach.map((o, idx) => (
            <div
              key={o.id}
              className="flex items-start justify-between gap-4 border border-white/10 bg-slate-900/40 rounded-lg p-3 text-sm hover:border-k2-cyan/20 hover:bg-slate-900/60 transition-all duration-200 animate-fade-in"
              style={{ animationDelay: `${Math.min(idx * 0.03, 0.3)}s` }}
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1 flex-wrap">
                  <span className="font-mono text-slate-200">{o.phone}</span>
                  <Badge
                    className={
                      o.status === "success"
                        ? "bg-k2-cyan/10 border border-k2-cyan/30 text-k2-cyan"
                        : "bg-destructive/10 border border-destructive/30 text-destructive"
                    }
                  >
                    {o.status}
                  </Badge>
                  <Badge variant="outline" className="border-white/15 text-slate-300">{o.mode}</Badge>
                </div>
                <p className="text-slate-300 line-clamp-2 whitespace-pre-line">
                  {o.message}
                </p>
                {o.error && (
                  <p className="text-destructive text-xs mt-1">{o.error}</p>
                )}
              </div>
              <div className="text-xs text-slate-400 whitespace-nowrap">
                {format(new Date(o.created_at), "dd/MM HH:mm", { locale: ptBR })}
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
