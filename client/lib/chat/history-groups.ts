export const HISTORY_GROUPS = ["Today", "Yesterday", "Previous 7 Days", "Previous 30 Days", "Older"] as const;

export type HistoryGroup = (typeof HISTORY_GROUPS)[number];

export function getHistoryGroup(updatedAt: number): HistoryGroup {
  const startOfToday = new Date().setHours(0, 0, 0, 0);
  const days = Math.floor((startOfToday - new Date(updatedAt).setHours(0, 0, 0, 0)) / (24 * 60 * 60 * 1000));
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days <= 7) return "Previous 7 Days";
  if (days <= 30) return "Previous 30 Days";
  return "Older";
}
