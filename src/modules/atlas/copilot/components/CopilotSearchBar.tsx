import { useState } from "react";
import { Search, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useNavigate } from "react-router-dom";
import { useCopilot } from "../providers/CopilotProvidersContext";
import type { SearchResult } from "../providers/types";

export function CopilotSearchBar() {
  const { search } = useCopilot();
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<SearchResult[] | null>(null);

  const run = async () => {
    setLoading(true);
    try { setResults(await search.search(q)); } finally { setLoading(false); }
  };

  return (
    <div className="rounded-2xl border border-white/10 bg-[#0a1836]/60 p-4">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/40" />
          <Input value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="Ex.: Quais NAPs têm maior potencial? Campanhas performando mal?"
            onKeyDown={(e) => e.key === "Enter" && run()}
            className="pl-9 bg-transparent border-white/15 text-white placeholder:text-white/40" />
        </div>
        <Button onClick={run} disabled={loading} className="bg-k2-cyan text-black hover:bg-k2-cyan/80">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Buscar"}
        </Button>
      </div>
      {results && (
        <ul className="mt-3 divide-y divide-white/10">
          {results.length === 0 && <li className="py-3 text-sm text-white/60">Nada encontrado.</li>}
          {results.map((r) => (
            <li key={`${r.kind}:${r.id}`}
              className="flex items-center justify-between gap-3 py-2 text-sm">
              <div className="min-w-0">
                <div className="text-white">{r.titulo}</div>
                {r.descricao && <div className="text-xs text-white/60">{r.descricao}</div>}
              </div>
              {r.target_url && (
                <Button size="sm" variant="outline"
                  className="border-white/15 bg-transparent text-white hover:bg-white/10"
                  onClick={() => nav(r.target_url!)}>Abrir</Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
