import { Input } from "@/components/ui/input";
import { Search, Loader2 } from "lucide-react";
import { useState } from "react";
import { useRadarProviders } from "@/modules/atlas";
import type { AddressDetail } from "@/modules/atlas/providers/types";

interface Props {
  onSelect: (addr: AddressDetail) => void;
}

export function RadarSearchBar({ onSelect }: Props) {
  const { address } = useRadarProviders();
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<AddressDetail[]>([]);
  const [open, setOpen] = useState(false);

  async function handleChange(value: string) {
    setQ(value);
    if (value.trim().length < 3) {
      setResults([]);
      setOpen(false);
      return;
    }
    setLoading(true);
    setOpen(true);
    try {
      const r = await address.search(value);
      setResults(r);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative w-full">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
        <Input
          value={q}
          onChange={(e) => handleChange(e.target.value)}
          placeholder="Buscar rua, CEP, cliente, lead ou NAP..."
          className="pl-9 pr-9 bg-slate-900/70 border-white/10 text-slate-100 placeholder:text-slate-500 focus-visible:ring-cyan-500/40"
          onFocus={() => q.length >= 3 && setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
        />
        {loading && <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 animate-spin" />}
      </div>
      {open && results.length > 0 && (
        <div className="absolute z-[500] top-full mt-1 w-full max-h-72 overflow-auto bg-slate-950/95 border border-white/10 rounded-lg backdrop-blur shadow-2xl">
          {results.map((r) => (
            <button
              key={r.id}
              onMouseDown={() => {
                onSelect(r);
                setOpen(false);
              }}
              className="w-full text-left px-3 py-2 hover:bg-white/5 border-b border-white/5 last:border-b-0"
            >
              <div className="text-sm text-slate-200 truncate">{r.logradouro || "Endereço"}</div>
              <div className="text-[11px] text-slate-500">
                {r.cliente_k2 ? "Cliente K2" : "Sem cliente"} · score {r.lead_score}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
