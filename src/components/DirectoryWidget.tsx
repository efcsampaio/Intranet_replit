import { Users, Search } from "lucide-react";

const people = [
  { name: "Sarah Chen", role: "Engineering Manager", dept: "Engineering", initials: "SC", online: true },
  { name: "Mike Johnson", role: "Product Designer", dept: "Design", initials: "MJ", online: true },
  { name: "Emily Davis", role: "HR Business Partner", dept: "Human Resources", initials: "ED", online: false },
  { name: "Alex Rivera", role: "DevOps Engineer", dept: "Infrastructure", initials: "AR", online: true },
  { name: "Lisa Park", role: "Marketing Lead", dept: "Marketing", initials: "LP", online: false },
];

const DirectoryWidget = () => {
  return (
    <div className="rounded-xl border border-border bg-card p-6 animate-fade-in" style={{ animationDelay: "0.3s" }}>
      <div className="mb-5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-accent" />
          <h2 className="font-heading text-lg font-semibold text-card-foreground">Team Directory</h2>
        </div>
        <button className="text-sm font-medium text-accent hover:underline">View all</button>
      </div>

      <div className="mb-4 flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2">
        <Search className="h-4 w-4 text-muted-foreground" />
        <input
          type="text"
          placeholder="Search people..."
          className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
      </div>

      <div className="space-y-3">
        {people.map((person) => (
          <div
            key={person.name}
            className="flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-muted cursor-pointer group"
          >
            <div className="relative">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                {person.initials}
              </div>
              {person.online && (
                <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-card bg-success" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-card-foreground group-hover:text-accent transition-colors">
                {person.name}
              </p>
              <p className="text-xs text-muted-foreground">
                {person.role} · {person.dept}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default DirectoryWidget;
