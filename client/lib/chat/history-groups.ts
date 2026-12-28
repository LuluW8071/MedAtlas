export const HISTORY_GROUPS = ["Today", "Yesterday", "Last 7 days", "Last 30 days", "Older"] as const;

export type HistoryGroup = (typeof HISTORY_GROUPS)[number];

export function getHistoryGroup(updatedAt: number): HistoryGroup {
  const startOfToday = new Date().setHours(0, 0, 0, 0);
  const days = Math.floor((startOfToday - new Date(updatedAt).setHours(0, 0, 0, 0)) / (24 * 60 * 60 * 1000));
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days <= 7) return "Last 7 days";
  if (days <= 30) return "Last 30 days";
  return "Older";
}

/** Clock time for the last two days, then the weekday, then the date. */
export function formatWhen(updatedAt: number): string {
  const group = getHistoryGroup(updatedAt);
  const options: Intl.DateTimeFormatOptions =
    group === "Today" || group === "Yesterday" ? { hour: "numeric", minute: "2-digit" } : group === "Last 7 days" ? { weekday: "short" } : { month: "short", day: "numeric" };
  return new Date(updatedAt).toLocaleString(undefined, options);
}
