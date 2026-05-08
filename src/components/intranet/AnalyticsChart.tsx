import { useMemo, useState } from "react";
import {
  BarChart, Bar, LineChart, Line, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  Area, AreaChart, Legend,
} from "recharts";
import type { ChartConfig, DataPoint } from "@/hooks/useIaAnalytics";
import { tooltipStyle } from "@/lib/theme";

const PALETTE = [
  "#22d3ee", "#a78bfa", "#34d399", "#f472b6",
  "#fbbf24", "#60a5fa", "#fb7185", "#c084fc",
  "#4ade80", "#f59e0b", "#06b6d4", "#ec4899",
];

function fmt(v: number, currency: boolean) {
  if (currency) return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  return v.toLocaleString("pt-BR");
}

export default function AnalyticsChart({ config, data }: { config: ChartConfig; data: DataPoint[] }) {
  const currency = config.value_format === "currency";

  if (config.type === "number") {
    const v = data[0]?.value ?? 0;
    return (
      <div className="flex flex-col items-center justify-center py-12">
        <div className="text-6xl font-bold text-k2-cyan tracking-tight">{fmt(v, currency)}</div>
        <div className="mt-3 text-sm text-slate-400">{config.subtitle || config.title}</div>
      </div>
    );
  }

  if (config.type === "table") {
    return <DataTable data={data} currency={currency} />;
  }

  if (config.type === "pie") {
    return (
      <div className="h-[380px] w-full">
        <ResponsiveContainer>
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="label"
              outerRadius={130}
              label={(e: any) => `${e.label} (${((e.percent || 0) * 100).toFixed(0)}%)`}
              labelLine={{ stroke: "rgba(255,255,255,0.2)" }}
            >
              {data.map((_, i) => (
                <Cell key={i} fill={PALETTE[i % PALETTE.length]} stroke="rgba(15,23,42,0.6)" strokeWidth={2} />
              ))}
            </Pie>
            <Tooltip {...tooltipStyle} formatter={(v: any) => fmt(Number(v), currency)} />
            <Legend wrapperStyle={{ fontSize: 12, color: "#94a3b8" }} />
          </PieChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (config.type === "line") {
    return (
      <div className="h-[380px] w-full">
        <ResponsiveContainer>
          <AreaChart data={data} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
            <defs>
              <linearGradient id="lnFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#22d3ee" stopOpacity={0.25} />
                <stop offset="100%" stopColor="#22d3ee" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
            <XAxis dataKey="label" tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} />
            <Tooltip {...tooltipStyle} formatter={(v: any) => fmt(Number(v), currency)} />
            <Area type="monotone" dataKey="value" stroke="#22d3ee" strokeWidth={2.4}
              fill="url(#lnFill)" dot={{ r: 3, fill: "#22d3ee" }} activeDot={{ r: 5 }} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    );
  }

  // bar default
  return (
    <div className="h-[380px] w-full">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
          <defs>
            <linearGradient id="brFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#22d3ee" stopOpacity={1} />
              <stop offset="100%" stopColor="#0d9488" stopOpacity={0.85} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
          <XAxis dataKey="label" tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false}
            interval={0} angle={data.length > 6 ? -25 : 0} textAnchor={data.length > 6 ? "end" : "middle"} height={data.length > 6 ? 70 : 30} />
          <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} />
          <Tooltip {...tooltipStyle} formatter={(v: any) => fmt(Number(v), currency)} cursor={{ fill: "rgba(34,211,238,0.06)" }} />
          <Bar dataKey="value" fill="url(#brFill)" radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function DataTable({ data, currency }: { data: DataPoint[]; currency: boolean }) {
  const columns = useMemo(() => {
    const ignore = new Set(["label", "value"]);
    const extras = new Set<string>();
    for (const r of data.slice(0, 20)) {
      for (const k of Object.keys(r)) {
        if (!ignore.has(k) && typeof r[k] !== "object") extras.add(k);
      }
    }
    return ["label", ...Array.from(extras).slice(0, 5)];
  }, [data]);

  const [sortKey, setSortKey] = useState<string>("label");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const sorted = useMemo(() => {
    const arr = [...data];
    arr.sort((a, b) => {
      const av = a[sortKey]; const bv = b[sortKey];
      const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av ?? "").localeCompare(String(bv ?? ""));
      return sortDir === "asc" ? cmp : -cmp;
    });
    return arr;
  }, [data, sortKey, sortDir]);

  const toggle = (k: string) => {
    if (sortKey === k) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortKey(k); setSortDir("asc"); }
  };

  return (
    <div className="max-h-[460px] overflow-auto rounded-xl border border-white/10">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-slate-900/95 backdrop-blur z-10">
          <tr className="border-b border-white/10">
            {columns.map(c => (
              <th key={c} onClick={() => toggle(c)}
                className="px-3 py-2 text-left text-[11px] uppercase tracking-wider text-slate-400 font-medium cursor-pointer hover:text-k2-cyan">
                {c} {sortKey === c ? (sortDir === "asc" ? "↑" : "↓") : ""}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r, i) => (
            <tr key={i} className={`border-b border-white/5 ${i % 2 === 0 ? "bg-white/[0.01]" : ""}`}>
              {columns.map(c => (
                <td key={c} className="px-3 py-2 text-slate-300">
                  {typeof r[c] === "number" ? fmt(r[c], currency && c === "value") : String(r[c] ?? "—")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
