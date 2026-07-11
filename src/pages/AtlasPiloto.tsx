import { useEffect, useMemo, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import {
  pageBgClass,
  cardClass,
  cardLabelClass,
  cardValueClass,
  emptyStateClass,
  sectionTitleClass,
} from "@/lib/theme";
import { MessageSquare, Send, Target, Percent, RefreshCw, AlertTriangle, User, Check, CheckCheck, Clock, X as XIcon, Handshake, Trophy, Sparkles, Gauge, CalendarClock, HelpCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { AtlasIntelligencePanel, HowItWorksDialog, LeadIntelligenceBadge } from "@/components/atlas/AtlasIntelligencePanel";

const DEFAULT_NAP_ID = "1096";
const DEFAULT_CAMPAIGN_ID = "ded5e68d-02c9-47ae-a871-eb7da54fa1c0";
const CAMPAIGN_STORAGE_KEY = "atlas_piloto_campaign_id";
const REFRESH_MS = 10_000;
const CONV_REFRESH_MS = 5_000;

type CampaignOption = {
  id: string;
  name: string;
  status: string;
  pilot_mode: boolean | null;
  created_at: string;
  source_nap_id: string | null;
  leads_count?: number;
};

type Opp = {
  id: number;
  cpf: string;
  nome: string | null;
  idade: number | null;
  telefone: string | null;
  whatsapp: string | null;
  logradouro: string | null;
  numero: string | null;
  bairro: string | null;
  cidade: string | null;
  cep: string | null;
  status: string;
  score: number | null;
  intent_score: number;
  first_contact_at: string | null;
  last_contact_at: string | null;
  created_at: string | null;
  notes: string | null;
  handoff_at: string | null;
  handoff_summary: string | null;
  handoff_intent: string | null;
  handoff_suggested_plan: string | null;
  handoff_conversation_id: string | null;
  converted_at: string | null;
  current_provider: string | null;
  main_complaints: string | null;
  contract_status: string | null;
  willingness_to_change: string | null;
  best_contact_window: string | null;
  enrichment_score: number | null;
  enriched_at: string | null;
  reposition_scheduled_at: string | null;
  reposition_count: number | null;
  last_repositioned_at: string | null;
};

type Attachment = {
  url: string;
  mime_type?: string | null;
  caption?: string | null;
  kind?: string | null;
  title?: string | null;
};

type Msg = {
  id: string;
  role: string;
  content: string;
  created_at: string;
  status: string | null;
  attachment?: Attachment | null;
};

type CampaignEvent = {
  id: string;
  event_type: string;
  payload: any;
  created_at: string;
};


const STATUS_TONE: Record<string, string> = {
  NOVO: "bg-slate-700/50 text-slate-200 border-slate-500/30",
  EM_QUALIFICACAO_ELIS: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  QUALIFICADO_PARA_HANDOFF: "bg-violet-500/15 text-violet-300 border-violet-500/30",
  EM_ATENDIMENTO_K2TALKS: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  INSTALACAO_AGENDADA: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  CLIENTE: "bg-emerald-500/20 text-emerald-200 border-emerald-500/40",
  PERDIDO: "bg-red-500/15 text-red-300 border-red-500/30",
  PERDIDO_K2TALKS: "bg-red-500/15 text-red-300 border-red-500/30",
  REABORDAR: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  ENRIQUECIDO_AGUARDANDO_REPOSICIONAMENTO: "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30",
};

const fmtDate = (iso: string | null) => {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
};

const onlyDigits = (value: string | null | undefined) => (value ?? "").replace(/\D/g, "");

const phoneCandidates = (value: string | null | undefined) => {
  const digits = onlyDigits(value);
  const candidates = new Set<string>();
  if (digits) candidates.add(digits);
  if (digits.startsWith("55") && digits.length > 11) {
    candidates.add(digits.slice(2));
  } else if (digits.length === 10 || digits.length === 11) {
    candidates.add(`55${digits}`);
  }
  return Array.from(candidates);
};

const phonesMatch = (left: string | null | undefined, right: string | null | undefined) => {
  const leftCandidates = phoneCandidates(left);
  const rightCandidates = new Set(phoneCandidates(right));
  return leftCandidates.some((phone) => rightCandidates.has(phone));
};

function Kpi({
  label,
  value,
  icon: Icon,
  tone = "cyan",
  onClick,
}: {
  label: string;
  value: string | number;
  icon: any;
  tone?: "cyan" | "emerald" | "amber" | "red" | "violet";
  onClick?: () => void;
}) {
  const toneMap = {
    cyan: "text-cyan-300 border-cyan-500/30 bg-cyan-500/10",
    emerald: "text-emerald-300 border-emerald-500/30 bg-emerald-500/10",
    amber: "text-amber-300 border-amber-500/30 bg-amber-500/10",
    red: "text-red-300 border-red-500/30 bg-red-500/10",
    violet: "text-violet-300 border-violet-500/30 bg-violet-500/10",
  }[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={cn(
        cardClass,
        "text-left w-full",
        onClick && "hover:border-white/20 hover:bg-white/[0.06] transition cursor-pointer",
      )}
    >
      <div className="flex items-start justify-between">
        <div>
          <div className={cardLabelClass}>{label}</div>
          <div className={cn(cardValueClass, "mt-2")}>{value}</div>
          {onClick && <div className="text-[10px] text-slate-500 mt-1">clique para ver detalhes</div>}
        </div>
        <div className={cn("h-10 w-10 rounded-xl border flex items-center justify-center", toneMap)}>
          <Icon className="h-5 w-5" />
        </div>
      </div>
    </button>
  );
}

// WhatsApp-style delivery ticks
function DeliveryTick({ status }: { status: string | null }) {
  const s = (status ?? "").toLowerCase();
  if (s.includes("fail") || s.includes("error")) {
    return <span className="text-red-400 text-[11px]" title="Falha">⚠</span>;
  }
  if (s === "read" || s.includes("lido") || s.includes("read")) {
    return <CheckCheck className="h-3 w-3 text-sky-400" aria-label="Lido" />;
  }
  if (s === "delivered" || s.includes("entregue") || s.includes("deliver")) {
    return <CheckCheck className="h-3 w-3 text-slate-400" aria-label="Entregue" />;
  }
  if (s === "sent" || s.includes("sent") || s.includes("enviado") || s.startsWith("template")) {
    return <Check className="h-3 w-3 text-slate-400" aria-label="Enviado" />;
  }
  return <Clock className="h-3 w-3 text-slate-500" aria-label="Pendente" />;
}

export default function AtlasPiloto({ embedded = false }: { embedded?: boolean } = {}) {
  const [campaigns, setCampaigns] = useState<CampaignOption[]>([]);
  const [campaignId, setCampaignId] = useState<string>(() => {
    if (typeof window === "undefined") return DEFAULT_CAMPAIGN_ID;
    return window.localStorage.getItem(CAMPAIGN_STORAGE_KEY) || DEFAULT_CAMPAIGN_ID;
  });
  const [napId, setNapId] = useState<string>(DEFAULT_NAP_ID);
  const [opps, setOpps] = useState<Opp[]>([]);
  const [respostas, setRespostas] = useState(0);
  const [respondedPhones, setRespondedPhones] = useState<Set<string>>(new Set());
  const [events, setEvents] = useState<CampaignEvent[]>([]);
  const [templateByCpf, setTemplateByCpf] = useState<Record<string, string>>({});
  const [templateNames, setTemplateNames] = useState<Record<string, string>>({});
  const [selectedPhone, setSelectedPhone] = useState<string>("");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [minScore, setMinScore] = useState<number>(0);
  const [oppsPage, setOppsPage] = useState<number>(1);
  const OPPS_PAGE_SIZE = 10;
  const [eventFilter, setEventFilter] = useState<string>("ALL");
  const [loading, setLoading] = useState(true);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  const [detailOpp, setDetailOpp] = useState<Opp | null>(null);
  const [chatOpp, setChatOpp] = useState<Opp | null>(null);
  const [kpiDrill, setKpiDrill] = useState<null | "criadas" | "disparos" | "respostas" | "taxa" | "handoffs" | "convertidos" | "enriquecidos" | "score_enriq" | "reposicionar">(null);
  const [howOpen, setHowOpen] = useState(false);
  const [howInitialSection, setHowInitialSection] = useState<"intelligence" | undefined>(undefined);
  const [dispatching, setDispatching] = useState(false);

  const currentCampaign = campaigns.find((c) => c.id === campaignId);
  const canDispatch = !!currentCampaign?.pilot_mode;

  const dispatchBatch = async () => {
    setDispatching(true);
    try {
      const { data, error } = await supabase.functions.invoke("atlas-maestro-pilot-dispatch-batch", {
        body: { campaign_id: campaignId, force: true },
      });
      if (error) throw error;
      const sent = (data as any)?.sent ?? 0;
      const failed = (data as any)?.failed ?? 0;
      const mode = (data as any)?.mode ?? "-";
      alert(`Lote disparado: ${sent} enviados · ${failed} falhas (${mode})`);
      setLastRefresh(new Date());
    } catch (e: any) {
      alert(`Falha ao disparar lote: ${String(e?.message ?? e)}`);
    } finally {
      setDispatching(false);
    }
  };

  const openChat = (o: Opp) => {
    const p = (o.whatsapp || o.telefone || "").replace(/\D/g, "");
    if (!p) return;
    setSelectedPhone(p);
    setChatOpp(o);
  };

  // Carrega lista de campanhas (para o seletor no header)
  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from("atlas_campaigns")
        .select("id,name,status,pilot_mode,created_at,source_nap_id")
        .order("created_at", { ascending: false })
        .limit(50);
      if (data) setCampaigns(data as any);
    })();
  }, [lastRefresh]);

  const load = useCallback(async () => {
    // 1) Obtém leads da campanha selecionada -> CPFs alvo (e telefones, p/ campanhas Kommo)
    const { data: campLeads } = await supabase
      .from("atlas_campaign_leads")
      .select("id,lead_ref,template_id,phone,whatsapp,status,current_stage,created_at")
      .eq("campaign_id", campaignId)
      .limit(2000);
    const cpfs = Array.from(new Set(
      (campLeads ?? [])
        .map((l: any) => String(l?.lead_ref?.cpf ?? "").replace(/\D+/g, ""))
        .filter((c: string) => c.length === 11),
    ));

    // Map cpf/telefone -> template_id + carrega nomes dos templates
    const tplByCpf: Record<string, string> = {};
    const tplIds = new Set<string>();
    for (const l of (campLeads ?? []) as any[]) {
      const cpf = String(l?.lead_ref?.cpf ?? "").replace(/\D+/g, "");
      if (cpf.length === 11 && l?.template_id) {
        tplByCpf[cpf] = l.template_id;
        tplIds.add(l.template_id);
      }
      // Kommo: chave é o telefone (não há CPF)
      const phoneKey = onlyDigits(l?.whatsapp || l?.phone);
      if (phoneKey && l?.template_id) {
        tplByCpf[phoneKey] = l.template_id;
        tplIds.add(l.template_id);
      }
    }
    setTemplateByCpf(tplByCpf);
    if (tplIds.size > 0) {
      const { data: tpls } = await supabase
        .from("atlas_wa_templates")
        .select("id,meta_name")
        .in("id", Array.from(tplIds));
      const names: Record<string, string> = {};
      for (const t of (tpls ?? []) as any[]) names[t.id] = t.meta_name;
      setTemplateNames(names);
    } else {
      setTemplateNames({});
    }

    // 2) Descobre origem + NAP da campanha (para header + fallback)
    const { data: campRow } = await supabase
      .from("atlas_campaigns")
      .select("source,source_nap_id")
      .eq("id", campaignId)
      .maybeSingle();
    const campSource = String((campRow as any)?.source ?? "");
    const isKommoCampaign = campSource.startsWith("kommo");
    const currentNap = (campRow as any)?.source_nap_id
      ?? (isKommoCampaign ? null : DEFAULT_NAP_ID);
    setNapId(currentNap ?? "");

    // 3) Opportunities: por CPF quando houver; por NAP para radar; por telefone p/ Kommo.
    const baseOppsQuery = () => supabase
      .from("atlas_opportunities")
      .select("id,cpf,nome,idade,telefone,whatsapp,logradouro,numero,bairro,cidade,cep,status,score,intent_score,first_contact_at,last_contact_at,created_at,notes,handoff_at,handoff_summary,handoff_intent,handoff_suggested_plan,handoff_conversation_id,converted_at,current_provider,main_complaints,contract_status,willingness_to_change,best_contact_window,enrichment_score,enriched_at,reposition_scheduled_at,reposition_count,last_repositioned_at")
      .order("last_contact_at", { ascending: false, nullsFirst: false })
      .limit(500);

    const leadPhoneCandidates = Array.from(new Set(
      (campLeads ?? [])
        .flatMap((l: any) => phoneCandidates(l?.whatsapp || l?.phone))
        .filter(Boolean),
    ));

    let oppsPromise: Promise<any>;
    if (cpfs.length > 0) {
      oppsPromise = Promise.resolve(baseOppsQuery().in("cpf", cpfs));
    } else if (isKommoCampaign) {
      if (leadPhoneCandidates.length > 0) {
        const orExpr = [
          `whatsapp.in.(${leadPhoneCandidates.join(",")})`,
          `telefone.in.(${leadPhoneCandidates.join(",")})`,
        ].join(",");
        oppsPromise = Promise.resolve(baseOppsQuery().or(orExpr));
      } else {
        oppsPromise = Promise.resolve({ data: [], error: null });
      }
    } else if (currentNap) {
      oppsPromise = Promise.resolve(baseOppsQuery().eq("nap_id", currentNap));
    } else {
      oppsPromise = Promise.resolve({ data: [], error: null });
    }

    const [oppsRes, evRes] = await Promise.all([
      oppsPromise,
      supabase
        .from("atlas_campaign_events")
        .select("id,event_type,payload,created_at")
        .eq("campaign_id", campaignId)
        .order("created_at", { ascending: false })
        .limit(2000),
    ]);

    let finalOpps: any[] = (oppsRes.data as any[]) ?? [];

    // Kommo: sintetiza opps a partir de campaign_leads (Atlas não cria linhas em
    // atlas_opportunities para leads Kommo) e sobrepõe eventuais matches reais.
    if (isKommoCampaign) {
      const realByPhone = new Map<string, any>();
      for (const o of finalOpps) {
        for (const p of phoneCandidates(o.whatsapp || o.telefone)) realByPhone.set(p, o);
      }
      const synthetic: any[] = [];
      let synthId = -1;
      for (const l of (campLeads ?? []) as any[]) {
        const phone = onlyDigits(l?.whatsapp || l?.phone);
        if (!phone) continue;
        const cands = phoneCandidates(phone);
        if (cands.some((p) => realByPhone.has(p))) continue;
        const ref = l?.lead_ref ?? {};
        const stageRaw = String(l?.current_stage ?? "NOVO").toLowerCase();
        const stage = stageRaw.toUpperCase();
        // Considera "disparado" qualquer stage que não seja pendente/selecionado
        const dispatched = !["selecionado", "pending", "novo", ""].includes(stageRaw);
        synthetic.push({
          id: synthId--,
          cpf: phone,
          nome: ref?.nome ?? ref?.first_name ?? null,
          idade: null,
          telefone: phone,
          whatsapp: phone,
          logradouro: null, numero: null, bairro: null, cidade: null, cep: null,
          status: stage === "SELECIONADO" ? "NOVO" : stage,
          score: null,
          intent_score: 0,
          first_contact_at: dispatched ? (l?.created_at ?? null) : null,
          last_contact_at: dispatched ? (l?.created_at ?? null) : null,
          created_at: l?.created_at ?? null,
          notes: null,
          handoff_at: null, handoff_summary: null, handoff_intent: null,
          handoff_suggested_plan: null, handoff_conversation_id: null,
          converted_at: null, current_provider: null, main_complaints: null,
          contract_status: null, willingness_to_change: null,
          best_contact_window: null, enrichment_score: null, enriched_at: null,
          reposition_scheduled_at: null, reposition_count: null, last_repositioned_at: null,
        });
      }
      finalOpps = [...finalOpps, ...synthetic];
    }

    setOpps(finalOpps as any);
    if (!evRes.error && evRes.data) setEvents(evRes.data as any);
    (oppsRes as any).data = finalOpps;

    // Contagem de respostas: SÓ considera opps que Atlas efetivamente disparou
    // (first_contact_at != null) E cuja conversa tem msg do usuário APÓS o disparo.
    // Isso evita contar interações históricas de CRM/Elis/K2Cob como resposta do piloto.
    const dispatchedOpps = (oppsRes.data ?? []).filter((o: any) => !!o.first_contact_at);
    const phones = dispatchedOpps
      .flatMap((o: any) => phoneCandidates(o.whatsapp || o.telefone))
      .filter(Boolean);
    if (phones.length) {
      const { data: convs } = await supabase
        .from("whatsapp_conversations")
        .select("id,phone")
        .in("phone", phones);
      const convByPhone = new Map<string, string[]>();
      for (const c of (convs ?? []) as any[]) {
        for (const p of phoneCandidates(c.phone)) {
          const arr = convByPhone.get(p) ?? [];
          arr.push(c.id);
          convByPhone.set(p, arr);
        }
      }
      const convIds = (convs ?? []).map((c: any) => c.id);
      if (convIds.length) {
        const { data: leadMsgs } = await supabase
          .from("whatsapp_messages")
          .select("conversation_id,created_at")
          .in("conversation_id", convIds)
          .eq("role", "user");
        const msgsByConv = new Map<string, string[]>();
        for (const m of (leadMsgs ?? []) as any[]) {
          const arr = msgsByConv.get(m.conversation_id) ?? [];
          arr.push(m.created_at);
          msgsByConv.set(m.conversation_id, arr);
        }
        const phonesWithReply = new Set<string>();
        for (const o of dispatchedOpps) {
          const dispatchAt = new Date(o.first_contact_at).getTime();
          const cands = phoneCandidates(o.whatsapp || o.telefone);
          const hasReply = cands.some((p) => {
            const ids = convByPhone.get(p) ?? [];
            return ids.some((id) => (msgsByConv.get(id) ?? []).some((ts) => new Date(ts).getTime() > dispatchAt));
          });
          if (hasReply) cands.forEach((p) => phonesWithReply.add(p));
        }
        setRespondedPhones(phonesWithReply);
        // Dedup por CPF (mesmo lead pode ter várias opps em NAPs distintos)
        const seenCpfs = new Set<string>();
        const oppsComResposta = dispatchedOpps.filter((o: any) => {
          const match = phoneCandidates(o.whatsapp || o.telefone).some((p) => phonesWithReply.has(p));
          if (!match) return false;
          if (seenCpfs.has(o.cpf)) return false;
          seenCpfs.add(o.cpf);
          return true;
        });
        setRespostas(oppsComResposta.length);
      } else {
        setRespondedPhones(new Set());
        setRespostas(0);
      }
    } else {
      setRespondedPhones(new Set());
      setRespostas(0);
    }


    setLoading(false);
    setLastRefresh(new Date());
  }, [campaignId]);

  useEffect(() => {
    setLoading(true);
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  // Persiste campanha selecionada
  useEffect(() => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(CAMPAIGN_STORAGE_KEY, campaignId);
    }
  }, [campaignId]);

  // Carregar conversa selecionada
  useEffect(() => {
    if (!selectedPhone) {
      setMsgs([]);
      return;
    }
    const digits = onlyDigits(selectedPhone);
    const selectedPhoneCandidates = phoneCandidates(selectedPhone);
    const nome = chatOpp?.nome ?? "";
    const firstName = nome.trim().split(/\s+/)[0] ?? "";

    const renderTemplate = (body: string, vars: any[]) => {
      let out = body ?? "";
      const values = Array.isArray(vars) && vars.length ? vars : [firstName];
      values.forEach((_, i) => {
        const val = i === 0 ? firstName || String(values[i] ?? "") : String(values[i] ?? "");
        out = out.replace(new RegExp(`\\{\\{\\s*${i + 1}\\s*\\}\\}`, "g"), val);
      });
      // Fallback: substitui qualquer {{n}} remanescente pelo primeiro nome
      out = out.replace(/\{\{\s*\d+\s*\}\}/g, firstName);
      return out;
    };

    const loadConv = async () => {
      // 1) Templates enviados via Atlas (não gravam em whatsapp_messages)
      const { data: sentEvents } = await supabase
        .from("atlas_campaign_events")
        .select("id,event_type,payload,created_at")
        .eq("campaign_id", campaignId)
        .eq("event_type", "pilot_sent")
        .order("created_at", { ascending: true })
        .limit(200);

      const phoneEvents = (sentEvents ?? []).filter((e: any) => {
        const wa = e.payload?.meta_response?.contacts?.[0]?.wa_id
          ?? e.payload?.meta_response?.contacts?.[0]?.input
          ?? "";
        return phonesMatch(digits, String(wa));
      });

      // Carrega bodies dos templates envolvidos
      const templateNames = Array.from(
        new Set(phoneEvents.map((e: any) => e.payload?.template).filter(Boolean)),
      );
      let tplMap: Record<string, { body: string; variables: any[] }> = {};
      if (templateNames.length) {
        const { data: tpls } = await supabase
          .from("atlas_wa_templates")
          .select("meta_name,body_preview,variables")
          .in("meta_name", templateNames);
        (tpls ?? []).forEach((t: any) => {
          tplMap[t.meta_name] = { body: t.body_preview ?? "", variables: t.variables ?? [] };
        });
      }

      const templateMsgs: Msg[] = phoneEvents.map((e: any) => {
        const name = e.payload?.template ?? "template";
        const tpl = tplMap[name];
        const content = tpl?.body
          ? renderTemplate(tpl.body, tpl.variables)
          : `[Template ${name} enviado]`;
        return {
          id: `evt-${e.id}`,
          role: "assistant",
          content,
          created_at: e.created_at,
          status: `template · ${name}`,
        };
      });

      // 2) Mensagens da conversa (respostas do lead + Elis)
      const { data: convs } = await supabase
        .from("whatsapp_conversations")
        .select("id")
        .in("phone", selectedPhoneCandidates)
        .order("last_message_at", { ascending: false })
        .limit(1);
      const cid = convs?.[0]?.id;
      let convMsgs: Msg[] = [];
      if (cid) {
        const { data } = await supabase
          .from("whatsapp_messages")
          .select("id,role,content,created_at,status,metadata")
          .eq("conversation_id", cid)
          .order("created_at", { ascending: true })
          .limit(300);
        const raw = (data ?? []) as any[];

        // Detecta marketing materials enviados (tool_call send_marketing_material)
        const kinds = Array.from(new Set(
          raw.flatMap((m: any) => {
            const calls = m?.metadata?.tool_calls ?? [];
            return calls
              .filter((c: any) => c?.name === "send_marketing_material" && c?.ok !== false)
              .map((c: any) => String(c?.args?.kind ?? ""))
              .filter(Boolean);
          }),
        ));
        let matMap: Record<string, Attachment> = {};
        if (kinds.length) {
          const { data: mats } = await supabase
            .from("bot_marketing_materials")
            .select("kind,file_url,mime_type,caption,title")
            .in("kind", kinds)
            .eq("active", true);
          (mats ?? []).forEach((m: any) => {
            matMap[m.kind] = {
              url: m.file_url,
              mime_type: m.mime_type,
              caption: m.caption,
              kind: m.kind,
              title: m.title,
            };
          });
        }

        convMsgs = raw.map((m: any) => {
          let attachment: Attachment | null = null;
          // Assistant enviou material de marketing (imagem/pdf/vídeo)
          const calls = m?.metadata?.tool_calls ?? [];
          const matCall = calls.find(
            (c: any) => c?.name === "send_marketing_material" && c?.ok !== false,
          );
          const kind = matCall?.args?.kind;
          if (kind && matMap[kind]) attachment = matMap[kind];
          // Lead enviou mídia (imagem, áudio, documento) pelo WhatsApp
          if (!attachment && m?.metadata?.media_url) {
            attachment = {
              url: String(m.metadata.media_url),
              mime_type: m.metadata.media_type ?? null,
              caption: null,
            };
          }
          return {
            id: m.id,
            role: m.role,
            content: m.content,
            created_at: m.created_at,
            status: m.status,
            attachment,
          } as Msg;
        });
      }

      const merged = [...templateMsgs, ...convMsgs].sort(
        (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
      );
      setMsgs(merged);
    };
    loadConv();
    const t = setInterval(loadConv, CONV_REFRESH_MS);
    return () => clearInterval(t);
  }, [selectedPhone, chatOpp]);

  const oppsByKpi = useMemo(() => {
    const criadas = opps.filter((o) =>
      ["NOVO", "EM_QUALIFICACAO_ELIS", "QUALIFICADO_PARA_HANDOFF", "EM_ATENDIMENTO_K2TALKS"].includes(o.status),
    );
    const disparos = opps.filter((o) => o.first_contact_at);
    const respostasSeen = new Set<string>();
    const respostasList = opps.filter((o) => {
      if (!o.first_contact_at) return false;
      const match = phoneCandidates(o.whatsapp || o.telefone).some((p) => respondedPhones.has(p));
      if (!match) return false;
      if (respostasSeen.has(o.cpf)) return false;
      respostasSeen.add(o.cpf);
      return true;
    });
    const handoffs = opps.filter((o) => !!o.handoff_at);
    const convertidos = opps.filter((o) => o.status === "CLIENTE");
    const enriquecidos = opps.filter((o) => !!o.enriched_at);
    const reposicionar = opps.filter((o) => o.status === "ENRIQUECIDO_AGUARDANDO_REPOSICIONAMENTO");
    return { criadas, disparos, respostas: respostasList, handoffs, convertidos, enriquecidos, reposicionar };
  }, [opps, respondedPhones]);

  const kpis = useMemo(() => {
    // Disparos reais = eventos pilot_sent da campanha (fonte da verdade),
    // não first_contact_at nas oportunidades (que pode não existir para
    // leads carregados fora do Radar).
    const disparos = events.filter((e: any) => e.event_type === "pilot_sent").length
      || oppsByKpi.disparos.length;
    const taxa = disparos > 0 ? (respostas / disparos) * 100 : 0;
    const scores = oppsByKpi.enriquecidos.map((o) => Number(o.enrichment_score ?? 0));
    const avgScore = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
    return {
      criadas: oppsByKpi.criadas.length,
      disparos,
      respostas,
      taxa,
      handoffs: oppsByKpi.handoffs.length,
      convertidos: oppsByKpi.convertidos.length,
      enriquecidos: oppsByKpi.enriquecidos.length,
      scoreEnriquecimento: avgScore,
      reposicionar: oppsByKpi.reposicionar.length,
    };
  }, [oppsByKpi, respostas, events]);


  const oppsFiltered = useMemo(() => {
    return opps.filter((o) => {
      if (statusFilter !== "ALL" && o.status !== statusFilter) return false;
      if ((o.score ?? 0) < minScore) return false;
      return true;
    });
  }, [opps, statusFilter, minScore]);

  const oppsTotalPages = Math.max(1, Math.ceil(oppsFiltered.length / OPPS_PAGE_SIZE));
  useEffect(() => { setOppsPage(1); }, [statusFilter, minScore, opps.length]);
  const oppsPageSafe = Math.min(oppsPage, oppsTotalPages);
  const oppsPaged = useMemo(
    () => oppsFiltered.slice((oppsPageSafe - 1) * OPPS_PAGE_SIZE, oppsPageSafe * OPPS_PAGE_SIZE),
    [oppsFiltered, oppsPageSafe],
  );

  const statusOptions = useMemo(() => {
    const set = new Set(opps.map((o) => o.status));
    return Array.from(set);
  }, [opps]);




  const eventsFiltered = useMemo(() => {
    if (eventFilter === "ALL") return events;
    if (eventFilter === "erros") return events.filter((e) => /fail|error|pause/i.test(e.event_type));
    if (eventFilter === "envios") return events.filter((e) => /pilot|dispatch|sent/i.test(e.event_type));
    if (eventFilter === "transicao") return events.filter((e) => /created|confirm|handoff|stage/i.test(e.event_type));
    return events;
  }, [events, eventFilter]);

  return (
    <div className={pageBgClass}>
      {!embedded && <DashboardHeader />}
      <div className="flex">
        {!embedded && <DashboardSidebar />}
        <main className="flex-1 p-4 md:p-6 space-y-6 max-w-[1600px] mx-auto w-full">
          <div className="flex items-start justify-between flex-wrap gap-3">
            <div className="min-w-0">
              <h1 className="text-xl md:text-2xl font-semibold text-slate-100 truncate">
                Piloto Atlas — {campaigns.find((c) => c.id === campaignId)?.name ?? "—"}
              </h1>
              <p className="text-xs text-slate-400 mt-0.5">
                NAP {campaigns.find((c) => c.id === campaignId)?.source_nap_id ?? napId}
                {(() => { const s = campaigns.find((c) => c.id === campaignId)?.status; return s ? ` • ${s}` : ""; })()}
                {" • Atualização automática a cada 10s."}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
              <select
                value={campaignId}
                onChange={(e) => setCampaignId(e.target.value)}
                className="w-full sm:w-auto rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/10 focus:outline-none focus:ring-1 focus:ring-cyan-500/50 max-w-full sm:max-w-[380px]"
                title="Trocar campanha"
              >
                {campaigns.length === 0 && (
                  <option value={campaignId}>Carregando campanhas…</option>
                )}
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>
                    [{c.status}] {c.name}
                  </option>
                ))}
                {!campaigns.some((c) => c.id === campaignId) && (
                  <option value={campaignId}>Campanha atual (fora da lista)</option>
                )}
              </select>
              {canDispatch && (
                <button
                  onClick={dispatchBatch}
                  disabled={dispatching}
                  className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-60"
                  title="Dispara o próximo lote imediatamente"
                >
                  <Send className="h-3.5 w-3.5" />
                  {dispatching ? "Disparando…" : "Disparar próximo lote"}
                </button>
              )}
              <button
                onClick={() => { setHowInitialSection(undefined); setHowOpen(true); }}
                className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/10"
              >
                <HelpCircle className="h-3.5 w-3.5" />
                Como funciona?
              </button>
              <button
                onClick={load}
                className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/10"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {lastRefresh ? `Atualizado ${lastRefresh.toLocaleTimeString("pt-BR")}` : "Atualizar"}
              </button>
            </div>
          </div>

          {/* KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            <Kpi label="Oportunidades" value={loading ? "…" : kpis.criadas} icon={Target} tone="cyan" onClick={() => setKpiDrill("criadas")} />
            <Kpi label="Disparos" value={loading ? "…" : kpis.disparos} icon={Send} tone="amber" onClick={() => setKpiDrill("disparos")} />
            <Kpi label="Respostas" value={loading ? "…" : kpis.respostas} icon={MessageSquare} tone="emerald" onClick={() => setKpiDrill("respostas")} />
            <Kpi
              label="Taxa Resposta"
              value={loading ? "…" : `${kpis.taxa.toFixed(1)}%`}
              icon={Percent}
              tone={kpis.taxa >= 20 ? "emerald" : kpis.taxa >= 5 ? "amber" : "red"}
              onClick={() => setKpiDrill("taxa")}
            />
            <Kpi label="Handoffs" value={loading ? "…" : kpis.handoffs} icon={Handshake} tone="violet" onClick={() => setKpiDrill("handoffs")} />
            <Kpi label="Convertidos" value={loading ? "…" : kpis.convertidos} icon={Trophy} tone="emerald" onClick={() => setKpiDrill("convertidos")} />
            <Kpi label="Leads Enriquecidos" value={loading ? "…" : kpis.enriquecidos} icon={Sparkles} tone="violet" onClick={() => setKpiDrill("enriquecidos")} />
            <Kpi label="Score Enriq. Médio" value={loading ? "…" : kpis.scoreEnriquecimento.toFixed(2)} icon={Gauge} tone="cyan" onClick={() => setKpiDrill("score_enriq")} />
            <Kpi label="Aguardando Reposicionamento" value={loading ? "…" : kpis.reposicionar} icon={CalendarClock} tone="amber" onClick={() => setKpiDrill("reposicionar")} />
          </div>

          {/* Atlas Intelligence */}
          <AtlasIntelligencePanel />



          {/* Timeline */}
          <section className={cardClass}>
            <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
              <h2 className={sectionTitleClass}>Timeline de Oportunidades</h2>
              <div className="flex items-center gap-2 flex-wrap">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="rounded-lg bg-slate-900/60 border border-white/10 px-2 py-1 text-xs text-slate-200"
                >
                  <option value="ALL">Todos status</option>
                  {statusOptions.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <label className="text-xs text-slate-400 flex items-center gap-2">
                  Score ≥
                  <input
                    type="number"
                    value={minScore}
                    onChange={(e) => setMinScore(Number(e.target.value) || 0)}
                    className="w-16 rounded-lg bg-slate-900/60 border border-white/10 px-2 py-1 text-xs text-slate-200"
                  />
                </label>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-400 border-b border-white/10">
                    <th className="py-2 px-2 font-medium">CPF</th>
                    <th className="py-2 px-2 font-medium">Nome</th>
                    <th className="py-2 px-2 font-medium">Template</th>
                    <th className="py-2 px-2 font-medium">Status</th>
                    <th className="py-2 px-2 font-medium text-right">Score</th>
                    <th className="py-2 px-2 font-medium text-right">Intent</th>
                    <th className="py-2 px-2 font-medium">Última interação</th>
                    <th className="py-2 px-2 font-medium">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {oppsFiltered.length === 0 && (
                    <tr>
                      <td colSpan={8}>
                        <div className={cn(emptyStateClass, "my-4")}>Nenhuma oportunidade encontrada.</div>
                      </td>
                    </tr>
                  )}
                  {oppsPaged.map((o) => (
                    <tr
                      key={o.id}
                      onClick={() => setDetailOpp(o)}
                      className="border-b border-white/5 hover:bg-white/[0.04] cursor-pointer"
                    >
                      <td className="py-2 px-2 font-mono text-slate-300">{o.cpf}</td>
                      <td className="py-2 px-2 text-slate-200">{o.nome ?? "—"}</td>
                      <td className="py-2 px-2 text-slate-300">
                        {(() => {
                          const tid = templateByCpf[o.cpf];
                          const nm = tid ? templateNames[tid] : null;
                          return nm ? (
                            <span className="inline-block rounded-md border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] font-mono text-slate-300">
                              {nm}
                            </span>
                          ) : (
                            <span className="text-slate-500">—</span>
                          );
                        })()}
                      </td>
                      <td className="py-2 px-2">
                        <span
                          className={cn(
                            "inline-block rounded-full border px-2 py-0.5 text-[10px] font-medium",
                            STATUS_TONE[o.status] ?? "bg-slate-700/40 text-slate-300 border-slate-500/30",
                          )}
                        >
                          {o.status}
                        </span>
                      </td>
                      <td className="py-2 px-2 text-right text-slate-200">{o.score ?? "—"}</td>
                      <td className="py-2 px-2 text-right text-slate-200">{o.intent_score}</td>
                      <td className="py-2 px-2 text-slate-400">{fmtDate(o.last_contact_at ?? o.first_contact_at)}</td>
                      <td className="py-2 px-2">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            openChat(o);
                          }}
                          disabled={!(o.whatsapp || o.telefone)}
                          className="text-cyan-300 hover:text-cyan-200 disabled:opacity-30 disabled:cursor-not-allowed"
                        >
                          Ver conversa
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {oppsFiltered.length > 0 && (
              <div className="flex items-center justify-between mt-3 text-xs text-slate-400">
                <div>
                  Mostrando {(oppsPageSafe - 1) * OPPS_PAGE_SIZE + 1}
                  –{Math.min(oppsPageSafe * OPPS_PAGE_SIZE, oppsFiltered.length)} de {oppsFiltered.length}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setOppsPage((p) => Math.max(1, p - 1))}
                    disabled={oppsPageSafe <= 1}
                    className="rounded-lg border border-white/10 bg-slate-900/60 px-2 py-1 text-slate-200 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-white/[0.06]"
                  >
                    Anterior
                  </button>
                  <span className="text-slate-300">
                    Página {oppsPageSafe} / {oppsTotalPages}
                  </span>
                  <button
                    onClick={() => setOppsPage((p) => Math.min(oppsTotalPages, p + 1))}
                    disabled={oppsPageSafe >= oppsTotalPages}
                    className="rounded-lg border border-white/10 bg-slate-900/60 px-2 py-1 text-slate-200 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-white/[0.06]"
                  >
                    Próxima
                  </button>
                </div>
              </div>
            )}
          </section>



          {/* Logs */}
          <section className={cardClass}>
            <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
              <h2 className={cn(sectionTitleClass, "flex items-center gap-2")}>
                <AlertTriangle className="h-4 w-4 text-amber-400" /> Logs & Eventos da Campanha
              </h2>
              <select
                value={eventFilter}
                onChange={(e) => setEventFilter(e.target.value)}
                className="rounded-lg bg-slate-900/60 border border-white/10 px-2 py-1 text-xs text-slate-200"
              >
                <option value="ALL">Todos</option>
                <option value="envios">Envios</option>
                <option value="transicao">Transições</option>
                <option value="erros">Erros / Pausa</option>
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-400 border-b border-white/10">
                    <th className="py-2 px-2 font-medium">Timestamp</th>
                    <th className="py-2 px-2 font-medium">Tipo</th>
                    <th className="py-2 px-2 font-medium">Detalhes</th>
                  </tr>
                </thead>
                <tbody>
                  {eventsFiltered.length === 0 && (
                    <tr>
                      <td colSpan={3}>
                        <div className={cn(emptyStateClass, "my-4")}>Sem eventos.</div>
                      </td>
                    </tr>
                  )}
                  {eventsFiltered.map((e) => {
                    const isError = /fail|error|pause/i.test(e.event_type);
                    return (
                      <tr key={e.id} className="border-b border-white/5">
                        <td className="py-2 px-2 text-slate-400 whitespace-nowrap">{fmtDate(e.created_at)}</td>
                        <td className="py-2 px-2">
                          <span
                            className={cn(
                              "inline-block rounded-full border px-2 py-0.5 text-[10px] font-medium",
                              isError
                                ? "bg-red-500/15 text-red-300 border-red-500/30"
                                : "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
                            )}
                          >
                            {e.event_type}
                          </span>
                        </td>
                        <td className="py-2 px-2 text-slate-300 font-mono text-[11px]">
                          <pre className="whitespace-pre-wrap break-words max-w-[720px]">
                            {e.payload && Object.keys(e.payload).length ? JSON.stringify(e.payload, null, 0) : "—"}
                          </pre>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </main>
      </div>

      {/* Modal drill-down por KPI */}
      <Dialog open={!!kpiDrill} onOpenChange={(open) => !open && setKpiDrill(null)}>
        <DialogContent className="max-w-3xl bg-slate-950 border-white/10 text-slate-100">
          <DialogHeader>
            <DialogTitle className="text-slate-100">
              {kpiDrill === "criadas" && "Oportunidades Criadas"}
              {kpiDrill === "disparos" && "Disparos Realizados"}
              {kpiDrill === "respostas" && "Respostas Recebidas"}
              {kpiDrill === "taxa" && "Taxa de Resposta — leads que responderam"}
              {kpiDrill === "handoffs" && "Handoffs para K2Talks Comercial"}
              {kpiDrill === "convertidos" && "Clientes Convertidos"}
              {kpiDrill === "enriquecidos" && "Leads Enriquecidos"}
              {kpiDrill === "score_enriq" && "Score de Enriquecimento"}
              {kpiDrill === "reposicionar" && "Aguardando Reposicionamento"}
            </DialogTitle>
          </DialogHeader>
          {(() => {
            const list =
              kpiDrill === "criadas" ? oppsByKpi.criadas :
              kpiDrill === "disparos" ? oppsByKpi.disparos :
              kpiDrill === "respostas" || kpiDrill === "taxa" ? oppsByKpi.respostas :
              kpiDrill === "handoffs" ? oppsByKpi.handoffs :
              kpiDrill === "convertidos" ? oppsByKpi.convertidos :
              kpiDrill === "enriquecidos" || kpiDrill === "score_enriq" ? oppsByKpi.enriquecidos :
              kpiDrill === "reposicionar" ? oppsByKpi.reposicionar :
              [];
            if (!list.length) {
              return <div className={cn(emptyStateClass, "my-4")}>Nenhum cliente nessa categoria.</div>;
            }
            return (
              <div className="max-h-[60vh] overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-950">
                    <tr className="text-left text-slate-400 border-b border-white/10">
                      <th className="py-2 px-2 font-medium">CPF</th>
                      <th className="py-2 px-2 font-medium">Nome</th>
                      <th className="py-2 px-2 font-medium">WhatsApp</th>
                      <th className="py-2 px-2 font-medium">Status</th>
                      <th className="py-2 px-2 font-medium">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((o) => (
                      <tr key={o.id} className="border-b border-white/5 hover:bg-white/[0.04]">
                        <td className="py-2 px-2 font-mono text-slate-300">{o.cpf}</td>
                        <td className="py-2 px-2 text-slate-200">{o.nome ?? "—"}</td>
                        <td className="py-2 px-2 font-mono text-slate-400">{o.whatsapp ?? o.telefone ?? "—"}</td>
                        <td className="py-2 px-2">
                          <span
                            className={cn(
                              "inline-block rounded-full border px-2 py-0.5 text-[10px] font-medium",
                              STATUS_TONE[o.status] ?? "bg-slate-700/40 text-slate-300 border-slate-500/30",
                            )}
                          >
                            {o.status}
                          </span>
                        </td>
                        <td className="py-2 px-2 flex gap-2">
                          <button
                            onClick={() => { setKpiDrill(null); setDetailOpp(o); }}
                            className="text-cyan-300 hover:text-cyan-200"
                          >
                            Detalhes
                          </button>
                          <button
                            onClick={() => { setKpiDrill(null); openChat(o); }}
                            disabled={!(o.whatsapp || o.telefone)}
                            className="text-emerald-300 hover:text-emerald-200 disabled:opacity-30"
                          >
                            Conversa
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })()}
          <DialogFooter>
            <button
              onClick={() => setKpiDrill(null)}
              className="rounded-lg border border-white/10 bg-white/5 px-4 py-2 text-sm text-slate-300 hover:bg-white/10"
            >
              Fechar
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal 1: Detalhes do cliente */}
      <Dialog open={!!detailOpp} onOpenChange={(open) => !open && setDetailOpp(null)}>
        <DialogContent className="max-w-2xl bg-slate-950 border-white/10 text-slate-100">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-100">
              <User className="h-5 w-5 text-cyan-300" />
              {detailOpp?.nome ?? "Sem nome"}
            </DialogTitle>
          </DialogHeader>
          {detailOpp && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <Field label="CPF" value={detailOpp.cpf} mono />
              <Field
                label="Status"
                value={
                  <span
                    className={cn(
                      "inline-block rounded-full border px-2 py-0.5 text-[10px] font-medium",
                      STATUS_TONE[detailOpp.status] ?? "bg-slate-700/40 text-slate-300 border-slate-500/30",
                    )}
                  >
                    {detailOpp.status}
                  </span>
                }
              />
              <Field label="Score" value={detailOpp.score ?? "—"} />
              <Field label="Intent Score" value={detailOpp.intent_score} />
              <Field label="Idade" value={detailOpp.idade ?? "—"} />
              <Field label="Telefone" value={detailOpp.telefone ?? "—"} mono />
              <Field label="WhatsApp" value={detailOpp.whatsapp ?? "—"} mono />
              <Field label="CEP" value={detailOpp.cep ?? "—"} mono />
              <Field
                label="Endereço"
                value={
                  [
                    detailOpp.logradouro,
                    detailOpp.numero,
                    detailOpp.bairro,
                    detailOpp.cidade,
                  ]
                    .filter(Boolean)
                    .join(", ") || "—"
                }
                colSpan
              />
              <Field label="Criado em" value={fmtDate(detailOpp.created_at)} />
              <Field label="Última interação" value={fmtDate(detailOpp.last_contact_at ?? detailOpp.first_contact_at)} />
              {detailOpp.handoff_at && (
                <>
                  <Field label="Handoff em" value={fmtDate(detailOpp.handoff_at)} />
                  {detailOpp.converted_at && <Field label="Convertido em" value={fmtDate(detailOpp.converted_at)} />}
                  {detailOpp.handoff_suggested_plan && <Field label="Plano sugerido" value={detailOpp.handoff_suggested_plan} />}
                  {detailOpp.handoff_intent && <Field label="Intenção" value={detailOpp.handoff_intent} />}
                  {detailOpp.handoff_summary && (
                    <div className="col-span-2 rounded-lg border border-violet-500/30 bg-violet-500/5 p-3">
                      <div className="text-[10px] uppercase tracking-wide text-violet-300 mb-1 flex items-center gap-1">
                        <Handshake className="h-3 w-3" /> Briefing da Elis para o Comercial
                      </div>
                      <div className="text-xs text-slate-200 whitespace-pre-wrap">{detailOpp.handoff_summary}</div>
                    </div>
                  )}
                </>
              )}
              {detailOpp.enriched_at && (
                <div className="col-span-2 rounded-lg border border-fuchsia-500/30 bg-fuchsia-500/5 p-3 space-y-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-fuchsia-300 mb-1 flex items-center gap-1">
                    <Sparkles className="h-3 w-3" /> Enriquecimento pela Elis
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <Field label="Provedor atual" value={detailOpp.current_provider ?? "—"} />
                    <Field label="Queixas" value={detailOpp.main_complaints ?? "—"} />
                    <Field label="Contrato" value={detailOpp.contract_status ?? "—"} />
                    <Field label="Disposição p/ trocar" value={detailOpp.willingness_to_change ?? "—"} />
                    <Field label="Melhor janela" value={detailOpp.best_contact_window ?? "—"} />
                    <Field label="Score enriq." value={detailOpp.enrichment_score?.toFixed(2) ?? "—"} />
                    <Field label="Enriquecido em" value={fmtDate(detailOpp.enriched_at)} />
                    {detailOpp.reposition_scheduled_at && (
                      <Field label="Reposicionar em" value={fmtDate(detailOpp.reposition_scheduled_at)} />
                    )}
                    {(detailOpp.reposition_count ?? 0) > 0 && (
                      <Field label="Rodadas reposicionamento" value={detailOpp.reposition_count} />
                    )}
                  </div>
                </div>
              )}
              {detailOpp.notes && <Field label="Notas" value={detailOpp.notes} colSpan />}
              <LeadIntelligenceBadge
                templateName="e_desperta_curiosidade"
                score={0.2}
                onOpenHelp={() => {
                  setDetailOpp(null);
                  setHowInitialSection("intelligence");
                  setHowOpen(true);
                }}
              />

            </div>
          )}
          <DialogFooter className="gap-2 sm:gap-2">
            <button
              onClick={() => setDetailOpp(null)}
              className="rounded-lg border border-white/10 bg-white/5 px-4 py-2 text-sm text-slate-300 hover:bg-white/10"
            >
              Fechar
            </button>
            <button
              onClick={() => {
                if (detailOpp) openChat(detailOpp);
                setDetailOpp(null);
              }}
              disabled={!(detailOpp?.whatsapp || detailOpp?.telefone)}
              className="rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-900 font-medium px-4 py-2 text-sm inline-flex items-center gap-2"
            >
              <MessageSquare className="h-4 w-4" />
              Ver Conversa
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal 2: Conversa (chat) */}
      <Dialog
        open={!!chatOpp}
        onOpenChange={(open) => {
          if (!open) {
            setChatOpp(null);
            setSelectedPhone("");
          }
        }}
      >
        <DialogContent className="max-w-2xl bg-slate-950 border-white/10 text-slate-100 p-0 overflow-hidden">
          <DialogHeader className="px-6 py-4 border-b border-white/10">
            <DialogTitle className="text-slate-100">
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span className="font-mono text-slate-300">{chatOpp?.cpf}</span>
                <span className="text-slate-500">·</span>
                <span className="text-slate-100">{chatOpp?.nome ?? "Sem nome"}</span>
                {chatOpp && (
                  <span
                    className={cn(
                      "inline-block rounded-full border px-2 py-0.5 text-[10px] font-medium",
                      STATUS_TONE[chatOpp.status] ?? "bg-slate-700/40 text-slate-300 border-slate-500/30",
                    )}
                  >
                    {chatOpp.status}
                  </span>
                )}
              </div>
            </DialogTitle>
          </DialogHeader>
          <div className="px-6 py-4 max-h-[60vh] overflow-y-auto">
            {!selectedPhone ? (
              <div className={emptyStateClass}>Sem telefone disponível.</div>
            ) : msgs.length === 0 ? (
              <div className={emptyStateClass}>Nenhuma mensagem ainda. Atualizando a cada 5s…</div>
            ) : (
              <div className="space-y-2">
                {msgs.map((m) => {
                  const isLead = m.role === "user";
                  return (
                    <div key={m.id} className={cn("flex", isLead ? "justify-start" : "justify-end")}>
                      <div
                        className={cn(
                          "max-w-[75%] rounded-2xl px-3 py-2 text-xs whitespace-pre-wrap break-words border",
                          isLead
                            ? "bg-slate-800/60 text-slate-100 border-white/10"
                            : "bg-cyan-500/15 text-cyan-100 border-cyan-500/30",
                        )}
                      >
                        <div>{m.content}</div>
                        {m.attachment && (() => {
                          const mime = (m.attachment.mime_type ?? "").toLowerCase();
                          const isImg = mime.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(m.attachment.url);
                          const isVid = mime.startsWith("video/") || /\.(mp4|webm|mov)$/i.test(m.attachment.url);
                          const isAud = mime.startsWith("audio/") || /\.(mp3|ogg|wav|m4a|webm)$/i.test(m.attachment.url);
                          return (
                            <div className="mt-2 space-y-1">
                              {isImg ? (
                                <a href={m.attachment.url} target="_blank" rel="noreferrer" className="block">
                                  <img
                                    src={m.attachment.url}
                                    alt={m.attachment.title ?? "Anexo enviado"}
                                    loading="lazy"
                                    className="rounded-lg border border-white/10 max-h-64 w-auto object-contain bg-slate-900"
                                  />
                                </a>
                              ) : isVid ? (
                                <video src={m.attachment.url} controls className="rounded-lg border border-white/10 max-h-64 w-full" />
                              ) : isAud ? (
                                <audio src={m.attachment.url} controls className="w-full" />
                              ) : (
                                <a
                                  href={m.attachment.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] text-cyan-300 underline"
                                >
                                  📎 {m.attachment.title ?? "Anexo"}
                                </a>
                              )}
                              {m.attachment.caption && (
                                <div className="text-[11px] text-slate-300 italic">{m.attachment.caption}</div>
                              )}
                            </div>
                          );
                        })()}
                        <div className="text-[10px] text-slate-400 mt-1 flex items-center gap-1">
                          <span>{isLead ? "Lead" : "Elis"}</span>
                          <span>·</span>
                          <span>{fmtDate(m.created_at)}</span>
                          {!isLead && (
                            <>
                              <span>·</span>
                              <DeliveryTick status={m.status} />
                              <span className="text-slate-500">
                                {(() => {
                                  const s = (m.status ?? "").toLowerCase();
                                  if (s.includes("fail") || s.includes("error")) return "falhou";
                                  if (s === "read" || s.includes("lido") || s.includes("read")) return "lido";
                                  if (s === "delivered" || s.includes("entregue") || s.includes("deliver")) return "entregue";
                                  if (s === "sent" || s.includes("sent") || s.includes("enviado")) return "enviado";
                                  if (s.startsWith("template")) return "enviado";
                                  return "pendente";
                                })()}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <DialogFooter className="px-6 py-3 border-t border-white/10">
            <button
              onClick={() => {
                setChatOpp(null);
                setSelectedPhone("");
              }}
              className="rounded-lg border border-white/10 bg-white/5 px-4 py-2 text-sm text-slate-300 hover:bg-white/10"
            >
              Fechar
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <HowItWorksDialog
        open={howOpen}
        onOpenChange={(v) => { setHowOpen(v); if (!v) setHowInitialSection(undefined); }}
        initialSection={howInitialSection}
      />
    </div>
  );
}

function Field({
  label,
  value,
  mono,
  colSpan,
}: {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
  colSpan?: boolean;
}) {
  return (
    <div className={cn("rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2", colSpan && "sm:col-span-2")}>
      <div className="text-[10px] uppercase tracking-wider text-slate-400">{label}</div>
      <div className={cn("text-sm text-slate-100 mt-0.5", mono && "font-mono")}>{value}</div>
    </div>
  );
}

