export const projects = {
  launch: "Work",
  engineering: "Projects",
  content: "Personal",
};
export const owners = {
  human: "Me",
  code: "Code agent",
  research: "Research agent",
  writing: "Writing agent",
  automation: "Automation",
};
export const dayKey = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
export const addDays = (day, n) => {
  const date = new Date(day + "T12:00:00");
  date.setDate(date.getDate() + n);
  return dayKey(date);
};
export const weekDays = (day) => {
  const date = new Date(day + "T12:00:00");
  return Array.from({ length: 7 }, (_, i) =>
    addDays(day, i - ((date.getDay() + 6) % 7)),
  );
};
export function taskRows(tasks, filter, today, query = "") {
  return tasks
    .filter(
      (t) =>
        !t.activity &&
        (filter === "completed"
          ? t.status === "done"
          : t.status !== "done" &&
            (filter === "today"
              ? t.date && t.date <= today
              : filter === "upcoming"
                ? t.date > today
                : filter === "agents"
                  ? t.owner !== "human" && t.status === "planned"
                  : !t.date)),
    )
    .filter((t) => t.title.toLowerCase().includes(query.trim().toLowerCase()))
    .sort(
      (a, b) =>
        (a.date || "9999").localeCompare(b.date || "9999") ||
        (a.time || "").localeCompare(b.time || ""),
    );
}
export function minutes(task) {
  try {
    if (task.activity?.completedAt) {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: task.activity.timeZone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(new Date(task.activity.completedAt));
      return (
        Number(parts.find((p) => p.type === "hour").value) * 60 +
        Number(parts.find((p) => p.type === "minute").value)
      );
    }
  } catch {
    return null;
  }
  if (!task.time) return null;
  const [h, m] = task.time.split(":").map(Number);
  return h * 60 + m;
}
export function timeLabel(task) {
  const n = minutes(task);
  return n === null
    ? "No time recorded"
    : `${task.activity ? "Finished " : ""}${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
}
