import { Bell, ChevronRight } from "lucide-react";

const announcements = [
  {
    id: 1,
    title: "Q2 All-Hands Meeting Scheduled",
    excerpt: "Join us on April 15th for the quarterly company update. CEO will present the roadmap for H2.",
    category: "Company",
    date: "2h ago",
    urgent: true,
  },
  {
    id: 2,
    title: "New Health Benefits Portal Launch",
    excerpt: "Our updated benefits portal is now live. Please review your selections by April 30th.",
    category: "HR",
    date: "5h ago",
    urgent: false,
  },
  {
    id: 3,
    title: "Office Renovation - Floor 3",
    excerpt: "Floor 3 will undergo renovations starting next week. Temporary seating has been arranged.",
    category: "Facilities",
    date: "1d ago",
    urgent: false,
  },
  {
    id: 4,
    title: "Security Training Reminder",
    excerpt: "Annual cybersecurity training is due by April 20th. Complete it via the learning portal.",
    category: "IT",
    date: "2d ago",
    urgent: false,
  },
];

const AnnouncementsWidget = () => {
  return (
    <div className="rounded-xl border border-border bg-card p-6 animate-fade-in" style={{ animationDelay: "0.1s" }}>
      <div className="mb-5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Bell className="h-5 w-5 text-accent" />
          <h2 className="font-heading text-lg font-semibold text-card-foreground">Announcements</h2>
        </div>
        <button className="text-sm font-medium text-accent hover:underline">View all</button>
      </div>
      <div className="space-y-4">
        {announcements.map((item) => (
          <div
            key={item.id}
            className="group flex cursor-pointer items-start gap-3 rounded-lg p-3 transition-colors hover:bg-muted"
          >
            {item.urgent && (
              <span className="mt-1 h-2 w-2 flex-shrink-0 rounded-full bg-destructive" />
            )}
            {!item.urgent && <span className="mt-1 h-2 w-2 flex-shrink-0" />}
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex items-center gap-2">
                <span className="rounded-md bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground">
                  {item.category}
                </span>
                <span className="text-xs text-muted-foreground">{item.date}</span>
              </div>
              <p className="text-sm font-medium text-card-foreground group-hover:text-accent transition-colors">
                {item.title}
              </p>
              <p className="mt-1 text-xs text-muted-foreground line-clamp-1">{item.excerpt}</p>
            </div>
            <ChevronRight className="mt-1 h-4 w-4 flex-shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
        ))}
      </div>
    </div>
  );
};

export default AnnouncementsWidget;
