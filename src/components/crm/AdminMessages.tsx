import { useState } from "react";
import { motion } from "framer-motion";
import { MessageSquare, Reply, ChevronDown, ChevronUp, User, Mail, Phone, Inbox } from "lucide-react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { EmptyState } from "@/components/crm/EmptyState";

interface Message {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  subject: string;
  message: string;
  created_at: string;
  lead_id: string | null;
}

interface Lead {
  id: string;
  name: string;
  download: number | null;
  upload: number | null;
  ping: number | null;
  provider: string;
  city: string | null;
  created_at: string;
}

interface MessageGroup {
  email: string | null;
  name: string;
  messages: Message[];
}

interface AdminMessagesProps {
  messages: Message[];
  leads: Lead[];
  loading: boolean;
}

function buildLastTestSnippet(leads: Lead[], leadId: string | null, email: string | null): string {
  // Tenta achar pelo lead_id primeiro
  const byId = leadId ? leads.find((l) => l.id === leadId) : null;
  const lead = byId || null;
  if (!lead || lead.download == null) return "";

  return `\n\n---\nSeu último teste registrado:\n` +
    `• Download: ${lead.download.toFixed(1)} Mbps\n` +
    `• Upload: ${lead.upload?.toFixed(1) ?? "—"} Mbps\n` +
    `• Ping: ${lead.ping ?? "—"} ms\n` +
    `• Provedor: ${lead.provider}\n` +
    `• Cidade: ${lead.city ?? "—"}\n` +
    `• Data: ${format(new Date(lead.created_at), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}`;
}

function groupMessages(messages: Message[]): MessageGroup[] {
  const map = new Map<string, MessageGroup>();

  for (const msg of messages) {
    const key = msg.email?.toLowerCase().trim() || "__no_email__";
    if (!map.has(key)) {
      map.set(key, { email: msg.email || null, name: msg.name, messages: [] });
    }
    map.get(key)!.messages.push(msg);
  }

  // Sort each group by date desc, groups by latest message desc
  return Array.from(map.values())
    .map((g) => ({
      ...g,
      messages: [...g.messages].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      ),
    }))
    .sort(
      (a, b) =>
        new Date(b.messages[0].created_at).getTime() -
        new Date(a.messages[0].created_at).getTime()
    );
}

function MessageGroupCard({
  group,
  leads,
}: {
  group: MessageGroup;
  leads: Lead[];
}) {
  const [expanded, setExpanded] = useState(false);
  const latest = group.messages[0];
  const hasEmail = !!group.email;
  const showAll = group.messages.length > 1;

  const handleReply = (msg: Message, includeTest: boolean) => {
    const testSnippet = includeTest
      ? buildLastTestSnippet(leads, msg.lead_id, group.email)
      : "";

    const subject = encodeURIComponent(`Re: ${msg.subject}`);
    const body = encodeURIComponent(
      `Olá, ${msg.name}!\n\nObrigado pelo seu contato.\n\n[Escreva sua resposta aqui]${testSnippet}\n\n---\nMensagem original:\n"${msg.message}"`
    );

    window.location.href = `mailto:${group.email}?subject=${subject}&body=${body}`;
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="bg-card border border-border rounded-2xl overflow-hidden"
    >
      {/* Cabeçalho do grupo */}
      <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border bg-muted/20">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
            <User className="w-4 h-4 text-primary" />
          </div>
          <div className="min-w-0">
            <p className="font-display text-sm text-foreground truncate">{group.name}</p>
            <div className="flex items-center gap-3 text-xs text-muted-foreground mt-0.5">
              {group.email ? (
                <span className="flex items-center gap-1">
                  <Mail className="w-3 h-3" />
                  {group.email}
                </span>
              ) : (
                <span className="text-muted-foreground/60 italic">Sem e-mail</span>
              )}
              {latest.phone && (
                <span className="flex items-center gap-1">
                  <Phone className="w-3 h-3" />
                  {latest.phone}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <span className="text-xs text-muted-foreground">
            {group.messages.length} {group.messages.length === 1 ? "mensagem" : "mensagens"}
          </span>
          {showAll && (
            <button
              onClick={() => setExpanded((v) => !v)}
              className="text-xs text-primary hover:underline flex items-center gap-1"
            >
              {expanded ? (
                <><ChevronUp className="w-3 h-3" /> Recolher</>
              ) : (
                <><ChevronDown className="w-3 h-3" /> Ver todas</>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Mensagens */}
      <div className="divide-y divide-border">
        {(expanded ? group.messages : [latest]).map((msg) => (
          <div key={msg.id} className="px-5 py-4">
            <div className="flex items-start justify-between gap-4 mb-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground truncate">{msg.subject}</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {format(new Date(msg.created_at), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}
                </p>
              </div>

              {hasEmail && (
                <div className="flex items-center gap-2 flex-shrink-0">
                  {/* Responder simples */}
                  <button
                    onClick={() => handleReply(msg, false)}
                    className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-border hover:border-primary/50 hover:bg-primary/5 text-muted-foreground hover:text-primary transition-all"
                  >
                    <Reply className="w-3.5 h-3.5" />
                    Responder
                  </button>
                  {/* Responder com teste */}
                  {msg.lead_id && (
                    <button
                      onClick={() => handleReply(msg, true)}
                      className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-primary/30 bg-primary/5 hover:bg-primary/10 text-primary transition-all"
                    >
                      <Reply className="w-3.5 h-3.5" />
                      + Teste
                    </button>
                  )}
                </div>
              )}
            </div>
            <p className="text-sm text-foreground/80 whitespace-pre-wrap leading-relaxed">
              {msg.message}
            </p>
          </div>
        ))}
      </div>
    </motion.div>
  );
}

export function AdminMessages({ messages, leads, loading }: AdminMessagesProps) {
  const groups = groupMessages(messages);
  const withEmail = groups.filter((g) => g.email !== null);
  const withoutEmail = groups.filter((g) => g.email === null);

  if (loading) {
    return (
      <div className="space-y-3">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-24 bg-slate-900/40 rounded-2xl border border-white/5 skeleton-shimmer"
          />
        ))}
      </div>
    );
  }

  if (messages.length === 0) {
    return (
      <EmptyState
        icon={Inbox}
        title="Nenhuma mensagem recebida"
        description="Quando um lead enviar uma mensagem pelo formulário de contato, ela vai aparecer aqui agrupada por e-mail."
      />
    );
  }

  return (
    <div className="space-y-8">
      {/* Com e-mail */}
      {withEmail.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 mb-1">
            <MessageSquare className="w-4 h-4 text-primary" />
            <h3 className="font-display text-sm text-foreground">
              Contatos identificados
              <span className="text-muted-foreground font-normal ml-1">({withEmail.length})</span>
            </h3>
          </div>
          {withEmail.map((group) => (
            <MessageGroupCard key={group.email} group={group} leads={leads} />
          ))}
        </div>
      )}

      {/* Sem e-mail */}
      {withoutEmail.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 mb-1">
            <MessageSquare className="w-4 h-4 text-muted-foreground" />
            <h3 className="font-display text-sm text-muted-foreground">
              Sem identificação de e-mail
              <span className="font-normal ml-1">({withoutEmail[0].messages.length})</span>
            </h3>
          </div>
          {withoutEmail.map((group, i) => (
            <MessageGroupCard key={i} group={group} leads={leads} />
          ))}
        </div>
      )}
    </div>
  );
}
