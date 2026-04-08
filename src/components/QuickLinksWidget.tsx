import { ExternalLink, FileText, MessageSquare, BarChart3, Shield, Laptop, GraduationCap, Briefcase } from "lucide-react";

const links = [
  { label: "HR Portal", icon: Briefcase, color: "text-accent" },
  { label: "IT Support", icon: Laptop, color: "text-info" },
  { label: "Documents", icon: FileText, color: "text-primary" },
  { label: "Analytics", icon: BarChart3, color: "text-success" },
  { label: "Chat", icon: MessageSquare, color: "text-warning" },
  { label: "Security", icon: Shield, color: "text-destructive" },
  { label: "Learning", icon: GraduationCap, color: "text-accent" },
  { label: "Expenses", icon: ExternalLink, color: "text-primary" },
];

const QuickLinksWidget = () => {
  return (
    <div className="rounded-xl border border-border bg-card p-6 animate-fade-in" style={{ animationDelay: "0.2s" }}>
      <div className="mb-5 flex items-center justify-between">
        <h2 className="font-heading text-lg font-semibold text-card-foreground">Quick Links</h2>
      </div>
      <div className="grid grid-cols-4 gap-3">
        {links.map((link) => {
          const Icon = link.icon;
          return (
            <button
              key={link.label}
              className="flex flex-col items-center gap-2 rounded-xl p-3 transition-colors hover:bg-muted group"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-secondary transition-transform group-hover:scale-110">
                <Icon className={`h-5 w-5 ${link.color}`} />
              </div>
              <span className="text-xs font-medium text-muted-foreground group-hover:text-foreground transition-colors">
                {link.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default QuickLinksWidget;
