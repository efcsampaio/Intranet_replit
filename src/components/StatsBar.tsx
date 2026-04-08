import { TrendingUp, Users, FileText, CheckCircle } from "lucide-react";

const stats = [
  { label: "Active Users", value: "1,247", change: "+12%", icon: Users, trend: "up" },
  { label: "Open Tickets", value: "23", change: "-5%", icon: CheckCircle, trend: "down" },
  { label: "Documents", value: "8,432", change: "+3%", icon: FileText, trend: "up" },
  { label: "Uptime", value: "99.9%", change: "", icon: TrendingUp, trend: "up" },
];

const StatsBar = () => {
  return (
    <div className="grid grid-cols-4 gap-4 animate-fade-in">
      {stats.map((stat) => {
        const Icon = stat.icon;
        return (
          <div key={stat.label} className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-muted-foreground">{stat.label}</span>
              <Icon className="h-4 w-4 text-muted-foreground" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-heading text-2xl font-bold text-card-foreground">{stat.value}</span>
              {stat.change && (
                <span className={`text-xs font-medium ${stat.trend === "up" ? "text-success" : "text-accent"}`}>
                  {stat.change}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default StatsBar;
