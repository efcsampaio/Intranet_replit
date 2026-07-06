// Sprint 7 · Checklist Pré-Piloto
// Bloqueia o envio real até que todos os itens críticos sejam confirmados.
// Estado persistido em localStorage por campanha (frontend-only).
import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { ClipboardCheck, ShieldAlert } from "lucide-react";
import type { Campaign, CampaignLead, PilotStats } from "../providers/types";

export interface ChecklistItem {
  key: string;
  label: string;
  hint?: string;
  auto?: boolean; // marcado automaticamente a partir do estado da campanha
}

const ITEMS: ChecklistItem[] = [
  { key: "template_aprovado", label: "Template aprovado na Meta", hint: "Categoria e idioma confirmados no WABA." },
  { key: "publico_revisado", label: "Público revisado", hint: "Lista de leads conferida por um humano." },
  { key: "limite_leads", label: "Limite de leads confirmado", auto: true },
  { key: "lotes_configurados", label: "Lotes configurados", auto: true },
  { key: "intervalo_lotes", label: "Intervalo entre lotes configurado", auto: true },
  { key: "responsavel_definido", label: "Vendedor/backoffice responsável definido", hint: "Alguém acompanha as respostas em tempo real." },
  { key: "elis_ativa", label: "Elis ativa para atendimento", hint: "Bot conversacional pronto para receber respostas." },
  { key: "handoff_humano", label: "Handoff humano configurado", hint: "Fluxo de transferência para atendente definido." },
  { key: "optout_ativo", label: "Política de opt-out ativa", hint: "Palavras-chave e blacklist funcionando." },
  { key: "dryrun_testado", label: "Campanha testada em dry-run", hint: "Simulação executada com sucesso antes do envio real." },
];

function storageKey(campaignId: string) {
  return `atlas:pilot:checklist:${campaignId}`;
}

export function loadChecklistState(campaignId: string): Record<string, boolean> {
  try { return JSON.parse(localStorage.getItem(storageKey(campaignId)) || "{}"); }
  catch { return {}; }
}

export function isChecklistComplete(campaign: Campaign, state: Record<string, boolean>): boolean {
  return computeItems(campaign).every((it) => state[it.key] === true || autoValue(it, campaign));
}

function autoValue(it: ChecklistItem, campaign: Campaign): boolean {
  if (!it.auto) return false;
  if (it.key === "limite_leads") return !!campaign.max_leads && campaign.max_leads > 0;
  if (it.key === "lotes_configurados") return !!campaign.batch_size && campaign.batch_size > 0;
  if (it.key === "intervalo_lotes") return !!campaign.batch_interval_minutes && campaign.batch_interval_minutes >= 2;
  return false;
}

function computeItems(_campaign: Campaign): ChecklistItem[] {
  return ITEMS;
}

interface Props {
  campaign: Campaign;
  leads: CampaignLead[];
  stats: PilotStats | null;
  onCompleteChange?: (complete: boolean) => void;
}

export function PilotChecklist({ campaign, leads, stats, onCompleteChange }: Props) {
  const [state, setState] = useState<Record<string, boolean>>(() => loadChecklistState(campaign.id));

  useEffect(() => {
    localStorage.setItem(storageKey(campaign.id), JSON.stringify(state));
  }, [state, campaign.id]);

  const items = computeItems(campaign);
  const merged = useMemo(() => {
    const m: Record<string, boolean> = { ...state };
    items.forEach((it) => { if (it.auto) m[it.key] = autoValue(it, campaign); });
    return m;
  }, [state, campaign, items]);

  const done = items.filter((it) => merged[it.key]).length;
  const total = items.length;
  const complete = done === total;

  useEffect(() => { onCompleteChange?.(complete); }, [complete, onCompleteChange]);

  const alreadyConfirmed = !!campaign.pilot_confirmed_at;

  return (
    <Card className="p-4 bg-slate-900/60 border-white/10 space-y-3">
      <div className="flex items-center gap-2">
        <ClipboardCheck className="h-4 w-4 text-cyan-300" />
        <div className="text-sm font-semibold text-slate-100">Checklist Pré-Piloto</div>
        <Badge variant="outline" className={`ml-auto text-[10px] ${complete ? "border-emerald-500/40 text-emerald-300" : "border-amber-500/40 text-amber-300"}`}>
          {done}/{total} concluídos
        </Badge>
      </div>

      {!alreadyConfirmed && !complete && (
        <div className="flex items-start gap-2 text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded p-2">
          <ShieldAlert className="h-3.5 w-3.5 mt-0.5 shrink-0" />
          <span>O botão "Iniciar envio real" só é liberado quando todos os itens estiverem confirmados. Isto evita erro operacional no primeiro piloto real.</span>
        </div>
      )}

      <div className="grid gap-1.5">
        {items.map((it) => {
          const checked = !!merged[it.key];
          const isAuto = !!it.auto;
          return (
            <label
              key={it.key}
              className={`flex items-start gap-2 text-xs p-2 rounded border ${checked ? "border-emerald-500/20 bg-emerald-500/5" : "border-white/5 bg-slate-900/40"} ${isAuto ? "opacity-90" : "cursor-pointer hover:bg-white/5"}`}
            >
              <Checkbox
                checked={checked}
                disabled={isAuto || alreadyConfirmed}
                onCheckedChange={(v) => !isAuto && setState((s) => ({ ...s, [it.key]: !!v }))}
                className="mt-0.5"
              />
              <div className="flex-1">
                <div className="text-slate-100 flex items-center gap-2">
                  {it.label}
                  {isAuto && <span className="text-[9px] uppercase tracking-wide text-slate-500">auto</span>}
                </div>
                {it.hint && <div className="text-[10px] text-slate-500">{it.hint}</div>}
              </div>
            </label>
          );
        })}
      </div>

      <PilotSummary campaign={campaign} leads={leads} stats={stats} />
    </Card>
  );
}

function PilotSummary({ campaign, leads, stats }: { campaign: Campaign; leads: CampaignLead[]; stats: PilotStats | null }) {
  const napIds = useMemo(() => {
    const set = new Set<string>();
    if (campaign.source_nap_id) set.add(String(campaign.source_nap_id));
    leads.forEach((l) => {
      const ref = (l.lead_ref ?? {}) as any;
      if (ref?.nap_id) set.add(String(ref.nap_id));
    });
    return Array.from(set);
  }, [campaign, leads]);

  const rows: Array<[string, React.ReactNode]> = [
    ["Nome da campanha", campaign.name],
    ["NAPs selecionadas", napIds.length ? napIds.join(", ") : "—"],
    ["Total de leads", String(stats?.total ?? leads.length)],
    ["Template escolhido", campaign.template_id ? campaign.template_id.slice(0, 8) : "—"],
    ["Oferta utilizada", (campaign.rules as any)?.oferta ?? "definida no template"],
    ["Responsável", campaign.assigned_to ?? "não atribuído"],
    ["Riscos monitorados", "Taxa de falha, taxa de opt-out, saldo WABA, resposta humana"],
    ["Critérios de pausa automática", `Falha > 15% (últimos 50) · Opt-out > 3% · Lote ${campaign.batch_size} a cada ${campaign.batch_interval_minutes}min`],
  ];

  return (
    <div className="mt-2 pt-3 border-t border-white/5">
      <div className="text-[11px] uppercase tracking-wide text-slate-500 mb-2">Resumo final</div>
      <div className="grid gap-1 text-xs">
        {rows.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[180px_1fr] gap-2">
            <div className="text-slate-500">{k}</div>
            <div className="text-slate-200">{v}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
