import { useMemo } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ProviderBadge } from "@/components/crm/ProviderBadge";
import { cn } from "@/lib/utils";

interface ProviderContact {
  id: string;
  client_name: string;
  phone: string;
  ixc_contract_id: string | null;
  current_provider: string | null;
}

interface Props {
  open: boolean;
  onClose: () => void;
  contacts: ProviderContact[];
}

const PROVIDER_COLORS: Record<string, string> = {
  VIVO: "bg-purple-500",
  "CLARO/NET": "bg-red-500",
  CLARO: "bg-red-500",
  NET: "bg-red-500",
  OI: "bg-emerald-500",
  TIM: "bg-blue-500",
};

function colorFor(name: string) {
  const key = name.toUpperCase().trim();
  return PROVIDER_COLORS[key] ?? "bg-slate-400";
}

// Unifica variações de nomes de concorrentes (Claro/Net, Vivo Fibra, Ahton/TJ/Telecom, JSB→JSV, SP*→SPLink)
function normalizeProvider(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  const k = v.toUpperCase().replace(/\s+/g, " ");
  if (/^N[ÃA]O INFORMADO$/.test(k)) return null;
  if (k.startsWith("VIVO")) return "Vivo";
  if (k === "NET" || k.startsWith("CLARO")) return "Claro";
  if (k === "JSB" || k === "JSV") return "JSV";
  if (k.startsWith("AHTON") || k.startsWith("ATHON") || k === "TJ TELECOM" || k === "TELECOM" || k === "TELECOM NET") return "Athon Networks";
  if (k.startsWith("SP")) return "SPLink";
  return v;
}

function maskPhone(p: string) {
  const d = (p ?? "").replace(/\D/g, "");
  if (d.length < 8) return p ?? "";
  const last4 = d.slice(-4);
  const masked = "•".repeat(Math.max(0, d.length - 4)) + last4;
  return masked;
}

export function WinbackProviderBreakdownModal({ open, onClose, contacts }: Props) {
  const normalized = useMemo(
    () => contacts.map((c) => ({ ...c, current_provider: normalizeProvider(c.current_provider) })),
    [contacts],
  );
  const total = normalized.length;

  const grouped = useMemo(() => {
    const map = new Map<string, number>();
    normalized.forEach((c) => {
      const name = (c.current_provider ?? "").trim().toUpperCase();
      if (!name) return;
      map.set(name, (map.get(name) ?? 0) + 1);
    });
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count, pct: total > 0 ? (count / total) * 100 : 0 }))
      .sort((a, b) => b.count - a.count);
  }, [contacts, total]);

  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-2xl bg-slate-900 border-white/10 text-slate-100 overflow-y-auto"
      >
        <SheetHeader>
          <SheetTitle className="text-slate-100">Análise de concorrentes</SheetTitle>
          <SheetDescription className="text-slate-400">
            Clientes que informaram o provedor atual · {total} cliente{total === 1 ? "" : "s"}
          </SheetDescription>
        </SheetHeader>

        <section className="mt-6">
          <h4 className="text-sm font-semibold text-slate-200 mb-3">Principais provedores informados</h4>
          {grouped.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-6">
              Nenhum cliente informou o provedor atual ainda.
            </p>
          ) : (
            <div className="space-y-2 rounded-lg border border-white/10 bg-slate-950/60 p-4">
              {grouped.map((g) => (
                <div
                  key={g.name}
                  className="flex items-center gap-3"
                  title={`${g.name}: ${g.count} clientes (${g.pct.toFixed(0)}%)`}
                >
                  <div className="w-24 text-xs text-slate-300 font-medium truncate">{g.name}</div>
                  <div className="flex-1 h-5 rounded bg-slate-800/80 overflow-hidden">
                    <div
                      className={cn("h-full rounded transition-all", colorFor(g.name))}
                      style={{ width: `${Math.max(4, g.pct)}%` }}
                    />
                  </div>
                  <div className="w-20 text-right text-xs tabular-nums text-slate-300">
                    {g.count} ({g.pct.toFixed(0)}%)
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="mt-6">
          <h4 className="text-sm font-semibold text-slate-200 mb-3">Clientes que informaram</h4>
          <div className="rounded-lg border border-white/10 bg-slate-950/60 overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow className="border-white/10 hover:bg-transparent">
                  <TableHead className="text-slate-400 font-normal text-xs">Cliente</TableHead>
                  <TableHead className="text-slate-400 font-normal text-xs">Telefone</TableHead>
                  <TableHead className="text-slate-400 font-normal text-xs">Contrato IXC</TableHead>
                  <TableHead className="text-slate-400 font-normal text-xs">Provedor</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {normalized.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4} className="text-center text-sm text-slate-400 py-6">
                      Nenhum cliente informou o provedor atual ainda.
                    </TableCell>
                  </TableRow>
                )}
                {normalized.map((c) => (
                  <TableRow key={c.id} className="border-white/5 hover:bg-white/5">
                    <TableCell className="text-slate-100 text-sm">{c.client_name}</TableCell>
                    <TableCell className="font-mono text-xs text-slate-300">{maskPhone(c.phone)}</TableCell>
                    <TableCell className="font-mono text-xs text-slate-300">{c.ixc_contract_id ?? "—"}</TableCell>
                    <TableCell><ProviderBadge provider={c.current_provider} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      </SheetContent>
    </Sheet>
  );
}

export default WinbackProviderBreakdownModal;
