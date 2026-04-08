import { Calendar, Clock } from "lucide-react";

const events = [
  { title: "Sprint Planning", time: "10:00 AM", duration: "1h", type: "meeting", day: "Today" },
  { title: "1:1 with Sarah", time: "2:00 PM", duration: "30m", type: "meeting", day: "Today" },
  { title: "Design Review", time: "4:00 PM", duration: "45m", type: "review", day: "Today" },
  { title: "Team Lunch", time: "12:00 PM", duration: "1h", type: "social", day: "Tomorrow" },
  { title: "Product Demo", time: "3:00 PM", duration: "1h", type: "presentation", day: "Tomorrow" },
];

const typeColors: Record<string, string> = {
  meeting: "bg-accent/15 text-accent border-accent/30",
  review: "bg-warning/15 text-warning border-warning/30",
  social: "bg-success/15 text-success border-success/30",
  presentation: "bg-primary/15 text-primary border-primary/30",
};

const CalendarWidget = () => {
  return (
    <div className="rounded-xl border border-border bg-card p-6 animate-fade-in" style={{ animationDelay: "0.4s" }}>
      <div className="mb-5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Calendar className="h-5 w-5 text-accent" />
          <h2 className="font-heading text-lg font-semibold text-card-foreground">Upcoming Events</h2>
        </div>
        <button className="text-sm font-medium text-accent hover:underline">Full calendar</button>
      </div>
      <div className="space-y-4">
        {["Today", "Tomorrow"].map((day) => (
          <div key={day}>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{day}</p>
            <div className="space-y-2">
              {events
                .filter((e) => e.day === day)
                .map((event) => (
                  <div
                    key={event.title}
                    className={`flex items-center gap-3 rounded-lg border p-3 transition-colors hover:shadow-sm cursor-pointer ${typeColors[event.type]}`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{event.title}</p>
                    </div>
                    <div className="flex items-center gap-1 text-xs opacity-80">
                      <Clock className="h-3 w-3" />
                      <span>{event.time}</span>
                      <span className="text-xs opacity-60">({event.duration})</span>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default CalendarWidget;
