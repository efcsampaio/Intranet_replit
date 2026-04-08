import { Home, Users, Calendar, Bookmark, Bell, FileText, Settings, Search, MessageSquare, HelpCircle } from "lucide-react";

interface SidebarNavProps {
  activeItem: string;
  onItemClick: (item: string) => void;
}

const navItems = [
  { id: "home", label: "Home", icon: Home },
  { id: "announcements", label: "Announcements", icon: Bell },
  { id: "directory", label: "Directory", icon: Users },
  { id: "calendar", label: "Calendar", icon: Calendar },
  { id: "documents", label: "Documents", icon: FileText },
  { id: "bookmarks", label: "Bookmarks", icon: Bookmark },
  { id: "messages", label: "Messages", icon: MessageSquare },
];

const bottomItems = [
  { id: "help", label: "Help Center", icon: HelpCircle },
  { id: "settings", label: "Settings", icon: Settings },
];

const IntranetSidebar = ({ activeItem, onItemClick }: SidebarNavProps) => {
  return (
    <aside className="fixed left-0 top-0 z-30 flex h-screen w-64 flex-col bg-sidebar text-sidebar-foreground">
      {/* Logo */}
      <div className="flex h-16 items-center gap-3 px-6 border-b border-sidebar-border">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sidebar-primary font-heading text-sm font-bold text-sidebar-primary-foreground">
          K2
        </div>
        <div>
          <h1 className="font-heading text-sm font-bold text-sidebar-primary-foreground">K2 Network</h1>
          <p className="text-xs text-sidebar-foreground/60">Intranet Portal</p>
        </div>
      </div>

      {/* Search */}
      <div className="px-4 py-4">
        <div className="flex items-center gap-2 rounded-lg bg-sidebar-accent px-3 py-2 text-sm text-sidebar-foreground/60">
          <Search className="h-4 w-4" />
          <span>Search...</span>
        </div>
      </div>

      {/* Main Nav */}
      <nav className="flex-1 space-y-1 px-3">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeItem === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onItemClick(item.id)}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                isActive
                  ? "bg-sidebar-primary text-sidebar-primary-foreground"
                  : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              }`}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Bottom Nav */}
      <div className="border-t border-sidebar-border px-3 py-3 space-y-1">
        {bottomItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => onItemClick(item.id)}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors"
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* User */}
      <div className="border-t border-sidebar-border px-4 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-sidebar-primary text-xs font-bold text-sidebar-primary-foreground">
            JD
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-sidebar-primary-foreground">John Doe</p>
            <p className="truncate text-xs text-sidebar-foreground/60">Engineering</p>
          </div>
        </div>
      </div>
    </aside>
  );
};

export default IntranetSidebar;
