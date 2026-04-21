import { useEffect, useState } from "react";
import { Newspaper, ExternalLink, ChevronLeft, ChevronRight } from "lucide-react";
import { useTelesinteseNews } from "@/hooks/useTelesinteseNews";
import { glassCardClass, cardLabelClass, cardDescClass } from "@/lib/theme";

const ROTATION_MS = 30000;

function formatDate(pubDate: string): string {
  const d = new Date(pubDate);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default function NoticiasMercado() {
  const { data: news = [], isLoading } = useTelesinteseNews();
  const [startIdx, setStartIdx] = useState(0);

  const visible = news.slice(0, 9);
  const groups = Math.max(1, Math.ceil(visible.length / 3));

  useEffect(() => {
    if (visible.length <= 3) return;
    const t = setInterval(() => {
      setStartIdx((i) => (i + 3) % (groups * 3));
    }, ROTATION_MS);
    return () => clearInterval(t);
  }, [visible.length, groups]);

  const current = visible.slice(startIdx, startIdx + 3);
  while (current.length < 3 && visible.length >= 3) {
    current.push(visible[(startIdx + current.length) % visible.length]);
  }

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 md:p-5">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/10">
            <Newspaper className="h-4 w-4 text-sky-400" />
          </div>
          <h2 className="text-sm font-semibold text-slate-100">
            Últimas notícias do mercado de provedores
          </h2>
        </div>
        {visible.length > 3 && (
          <div className="flex items-center gap-1">
            <button
              onClick={() => setStartIdx((i) => (i - 3 + groups * 3) % (groups * 3))}
              className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]"
              aria-label="Anteriores"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => setStartIdx((i) => (i + 3) % (groups * 3))}
              className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]"
              aria-label="Próximas"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {isLoading &&
          [0, 1, 2].map((i) => (
            <div
              key={i}
              className={glassCardClass + " animate-pulse h-44"}
            />
          ))}

        {!isLoading && current.length === 0 && (
          <p className="text-sm text-slate-400 col-span-full">
            Não foi possível carregar as notícias agora.
          </p>
        )}

        {!isLoading &&
          current.map((item, idx) => (
            <a
              key={`${item.link}-${idx}`}
              href={item.link}
              target="_blank"
              rel="noopener noreferrer"
              className={
                glassCardClass +
                " group flex flex-col gap-3 hover:border-sky-400/30 transition-colors animate-fade-in"
              }
            >
              {item.image && (
                <div className="relative -mx-4 -mt-4 md:-mx-5 md:-mt-5 h-32 overflow-hidden rounded-t-2xl">
                  <img
                    src={item.image}
                    alt={item.title}
                    loading="lazy"
                    className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-500"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = "none";
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#050916]/80 via-transparent" />
                </div>
              )}

              <div className="flex flex-col gap-2">
                {item.category && (
                  <span className={cardLabelClass + " !text-sky-400"}>
                    {item.category}
                  </span>
                )}
                <h3 className="text-sm font-semibold text-slate-100 leading-snug line-clamp-3 group-hover:text-sky-300 transition-colors">
                  {item.title}
                </h3>
                <p className="text-xs text-slate-400 line-clamp-2">{item.description}</p>
                <div className="flex items-center justify-between mt-1">
                  <span className="text-[11px] text-slate-500">
                    {formatDate(item.pubDate)}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] text-sky-400 opacity-80 group-hover:opacity-100">
                    Ler matéria <ExternalLink className="h-3 w-3" />
                  </span>
                </div>
              </div>
            </a>
          ))}
      </div>

      <p className={cardDescClass + " mt-3"}>
        Fonte: telesintese.com.br · atualização automática
      </p>
    </div>
  );
}
