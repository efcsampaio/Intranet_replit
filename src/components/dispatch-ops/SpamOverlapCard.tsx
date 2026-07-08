import { useSpamOverlap } from "@/hooks/useDispatchOps";
import { AlertCircle } from "lucide-react";

export default function SpamOverlapCard() {
  const { data, isLoading } = useSpamOverlap();
  const rows = data ?? [];

  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-4">
      <div className="flex items-center gap-2 mb-3">
        <AlertCircle className="h-4 w-4 text-orange-400" />
        <h3 className="text-sm font-semibold text-white">
          Sobreposição — telefones com &gt;1 campanha nas últimas 24h
        </h3>
        <span className="ml-auto text-xs text-white/50">
          {isLoading ? "carregando…" : `${rows.length} telefone(s)`}
        </span>
      </div>
      {rows.length === 0 && !isLoading && (
        <div className="text-xs text-white/50 italic">
          ✓ Nenhuma sobreposição detectada nas últimas 24h.
        </div>
      )}
      {rows.length > 0 && (
        <div className="max-h-60 overflow-y-auto space-y-1">
          {rows.slice(0, 30).map((r) => (
            <div key={r.phone} className="flex items-center gap-2 text-xs">
              <span className="tabular-nums text-white/80 w-32">{r.phone}</span>
              <span className="text-white/50">{r.total} envio(s)</span>
              <span className="ml-auto flex flex-wrap gap-1">
                {r.campanhas.map((c) => (
                  <span key={c} className="rounded-full bg-orange-500/15 px-2 py-0.5 text-orange-200 text-[10px]">
                    {c}
                  </span>
                ))}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
